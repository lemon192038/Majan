/**
 * 管理者システム（D-055）。
 * - 権限はサーバーの accounts.role / admin_perms で管理し、名前やクライアントの値では判定しない。
 * - 管理APIは毎回 DB から最新の権限を読み直して検証する（セッションキャッシュに依存しない）。
 * - 重要操作は「確認文字列＋本人パスワード再入力」の二重確認をサーバー側で要求する。
 * - すべての変更は audit_log に操作者・日時・変更前/後・理由を記録する。
 */
import type { DB } from './db/index.js';
import { tx } from './db/index.js';
import * as acc from './accounts.js';
import * as eco from './economy.js';
import type { MatchManager } from './match/manager.js';
import { CHARACTERS, COSMETICS, COSTUMES, RARITIES } from './config/catalog.js';
import { CURRENT_SEASON, TIERS } from './config/progression.js';
import {
  GameSettings, RuntimeBanner, RuntimeFx, banners, fxItems, recipeFxItems, poolOf, mergeSettings, saveKey, settings, validateBanners, validateFx, validateSettings,
} from './config/runtime.js';
import { ApiError, MSG, RateLimiter, err, verifyPassword } from './util.js';
import type { CharStatus, Content } from './content.js';
import { LARGE_VIDEO_MAX, PART_SIZE } from './content.js';
import type { AnimStatus, Animations } from './animations.js';

export type Role = 'super_admin' | 'admin' | 'moderator' | 'user';
export const ROLES: Role[] = ['super_admin', 'admin', 'moderator', 'user'];
export const PERMS = ['dashboard', 'players.view', 'players.suspend', 'players.delete', 'economy', 'gacha', 'actionfx', 'ranking', 'matches', 'settings', 'news', 'events', 'reports', 'backup', 'content'] as const;
export type Perm = typeof PERMS[number] | 'roles';
const MODERATOR_PERMS: Perm[] = ['dashboard', 'players.view', 'players.suspend', 'reports', 'matches'];
export const DEFAULT_ADMIN_PERMS: Perm[] = ['dashboard', 'players.view', 'players.suspend', 'economy', 'news', 'events', 'reports', 'matches'];

export function permsOf(role: string, adminPerms: string): Perm[] {
  if (role === 'super_admin') return [...PERMS, 'roles'];
  if (role === 'moderator') return [...MODERATOR_PERMS];
  if (role === 'admin') {
    let list: string[] = [];
    try { list = JSON.parse(adminPerms || '[]'); } catch { list = []; }
    const ok = list.filter((p): p is Perm => (PERMS as readonly string[]).includes(p));
    return ok.length ? ok : [...DEFAULT_ADMIN_PERMS];
  }
  return [];
}
export const isStaff = (role: string) => role === 'super_admin' || role === 'admin' || role === 'moderator';

type Ctx = { body: Record<string, unknown>; query: URLSearchParams; params: string[]; token: string | null; me: acc.Account | null; bin?: Uint8Array };
type Route = (method: string, path: string, auth: boolean, h: (c: Ctx) => unknown) => void;
export interface ErrorEntry { at: number; path: string; message: string }

const ROLE_JA: Record<Role, string> = { super_admin: 'SUPER_ADMIN', admin: 'ADMIN', moderator: 'MODERATOR', user: 'USER' };

export function registerAdmin(route: Route, db: DB, mm: MatchManager, errors: ErrorEntry[], startedAt: number, content: Content, anims: Animations) {
  const str = (v: unknown, name: string, max = 2000) => { if (typeof v !== 'string' || !v.trim() || v.length > max) throw err(400, 'invalid', `${name}を入力してください。`); return v.trim(); };
  const reasonOf = (c: Ctx) => str(c.body.reason, '変更理由', 300);
  const int = (v: unknown, name: string, min = -1e9, max = 1e9) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) throw err(400, 'invalid', `${name}が不正です。`); return n; };

  /** 最新の権限を DB から読み直して検証（クライアント・キャッシュの値は信用しない） */
  async function staff(c: Ctx, perm: Perm) {
    if (!c.me) throw err(401, 'auth', MSG.auth);
    const row = await db.prepare('SELECT id, role, status, admin_perms, display_name, public_id FROM accounts WHERE id = ?').get(c.me.id) as { id: number; role: string; status: string; admin_perms: string; display_name: string; public_id: string } | undefined;
    if (!row || row.status !== 'active') throw err(401, 'auth', MSG.auth);
    const perms = permsOf(row.role, row.admin_perms);
    if (!perms.includes(perm)) {
      // 不正アクセスの記録（権限のない利用者による管理API呼び出し）
      if (!isStaff(row.role)) await audit(Number(row.id), 'denied', null, { perm }, null, null, null);
      throw err(403, 'forbidden', '管理者権限がありません。');
    }
    return { id: Number(row.id), role: row.role as Role, perms, name: row.display_name, publicId: row.public_id };
  }

  async function audit(actor: number | null, action: string, target: number | null, detail: unknown, before: unknown, after: unknown, reason: string | null) {
    await db.prepare('INSERT INTO audit_log (actor_id, action, target_id, detail, created_at, before_value, after_value, reason) VALUES (?,?,?,?,?,?,?,?)')
      .run(actor, action, target, JSON.stringify(detail ?? {}), Date.now(), before === null || before === undefined ? null : JSON.stringify(before), after === null || after === undefined ? null : JSON.stringify(after), reason);
  }

  /** 二重確認: 確認文字列の一致＋操作者本人のパスワード再入力 */
  async function critical(c: Ctx, actorId: number, phrase: string) {
    if (c.body.confirm !== phrase) throw err(400, 'confirm', `確認のため「${phrase}」と入力してください。`);
    const r = await db.prepare('SELECT password_hash FROM accounts WHERE id = ?').get(actorId) as { password_hash: string } | undefined;
    if (!r || typeof c.body.password !== 'string' || !verifyPassword(c.body.password, r.password_hash)) throw err(403, 'reauth', 'パスワードが正しくありません。');
  }

  async function target(c: Ctx) {
    const t = await db.prepare('SELECT id, public_id, display_name, role, status, admin_perms, created_at, last_login_at FROM accounts WHERE public_id = ?').get(c.params[0]) as
      { id: number; public_id: string; display_name: string; role: string; status: string; admin_perms: string; created_at: number; last_login_at: number | null } | undefined;
    if (!t) throw err(404, 'not_found', 'プレイヤーが見つかりません。');
    return { ...t, id: Number(t.id) };
  }
  const n = async (sql: string, ...a: unknown[]) => Number(((await db.prepare(sql).get(...a)) as { n: number | null } | undefined)?.n ?? 0);
  const jstMidnight = () => { const d = new Date(Date.now() + 9 * 3600_000); d.setUTCHours(0, 0, 0, 0); return d.getTime() - 9 * 3600_000; };

  // ---------------- 自分の権限 ----------------
  route('GET', '/api/admin/me', true, async (c) => {
    const s = await staff(c, 'dashboard');
    return { role: s.role, roleName: ROLE_JA[s.role], perms: s.perms, name: s.name, publicId: s.publicId };
  });

  // ---------------- ダッシュボード ----------------
  route('GET', '/api/admin/dashboard', true, async (c) => {
    await staff(c, 'dashboard');
    const t0 = Date.now();
    const since = jstMidnight();
    const [users, active, suspended, matches, today, live, pullsTotal, pullsToday, ccGacha, fxOwned, openReports] = await Promise.all([
      n("SELECT COUNT(*) AS n FROM accounts WHERE status <> 'deleted'"),
      n('SELECT COUNT(*) AS n FROM accounts WHERE last_login_at >= ?', since),
      n("SELECT COUNT(*) AS n FROM accounts WHERE status = 'suspended'"),
      n('SELECT COUNT(*) AS n FROM matches'),
      n('SELECT COUNT(*) AS n FROM matches WHERE started_at >= ?', since),
      n("SELECT COUNT(*) AS n FROM matches WHERE status = 'playing'"),
      n("SELECT COALESCE(SUM(pull_count),0) AS n FROM gacha_history WHERE banner_id NOT LIKE 'free_gacha:%'"),
      n("SELECT COALESCE(SUM(pull_count),0) AS n FROM gacha_history WHERE banner_id NOT LIKE 'free_gacha:%' AND created_at >= ?", since),
      n("SELECT COALESCE(-SUM(amount),0) AS n FROM currency_ledger WHERE currency = 'CC' AND transaction_type = 'gacha'"),
      n("SELECT COUNT(*) AS n FROM inventory WHERE item_type = 'actionfx'"),
      n("SELECT COUNT(*) AS n FROM reports WHERE status <> 'resolved'"),
    ]);
    const dbMs = Date.now() - t0;
    const byBanner = await db.prepare("SELECT banner_id, COALESCE(SUM(pull_count),0) AS pulls FROM gacha_history WHERE banner_id NOT LIKE 'free_gacha:%' GROUP BY banner_id").all() as { banner_id: string; pulls: number }[];
    const recent = await db.prepare('SELECT l.id, l.action, l.created_at, l.reason, a.display_name AS actor, t.display_name AS target FROM audit_log l LEFT JOIN accounts a ON a.id = l.actor_id LEFT JOIN accounts t ON t.id = l.target_id ORDER BY l.id DESC LIMIT 15').all();
    const fx = fxItems();
    return {
      users, loggedInToday: active, suspended, online: mm.sockets.size, matches, matchesToday: today, playingNow: live, activeRooms: mm.activeMatchCount(),
      gacha: { pullsTotal, pullsToday, ccSpent: ccGacha, byBanner: byBanner.map((b) => ({ id: b.banner_id, pulls: Number(b.pulls) })) },
      actionFx: { total: fx.length, gacha: fx.filter((f) => f.acquisition === 'gacha').length, published: fx.filter((f) => f.published !== false).length, owned: fxOwned },
      system: { uptimeSec: Math.round((Date.now() - startedAt) / 1000), dbMs, maintenance: settings().maintenance.on, banners: banners().length },
      reports: openReports, recent, errors: errors.slice(-30).reverse(),
    };
  });

  route('GET', '/api/admin/audit', true, async (c) => {
    await staff(c, 'dashboard');
    const limit = Math.min(500, Math.max(1, Number(c.query.get('limit')) || 100));
    const action = c.query.get('action');
    return await db.prepare(`SELECT l.*, a.display_name AS actor, a.public_id AS actor_public_id, t.display_name AS target, t.public_id AS target_public_id FROM audit_log l LEFT JOIN accounts a ON a.id = l.actor_id LEFT JOIN accounts t ON t.id = l.target_id ${action ? 'WHERE l.action = ?' : ''} ORDER BY l.id DESC LIMIT ?`).all(...(action ? [action, limit] : [limit]));
  });

  // ---------------- プレイヤー ----------------
  route('GET', '/api/admin/players', true, async (c) => {
    await staff(c, 'players.view');
    const q = (c.query.get('q') ?? '').trim().slice(0, 40);
    const page = Math.max(0, Number(c.query.get('page')) || 0);
    const status = c.query.get('status');
    const where: string[] = []; const args: unknown[] = [];
    if (q) { where.push("(a.display_name ILIKE ? ESCAPE '\\' OR a.public_id = ? OR a.friend_code = ?)"); args.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`, q, q.toUpperCase()); }
    if (status && ['active', 'suspended', 'deleted'].includes(status)) { where.push('a.status = ?'); args.push(status); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await n(`SELECT COUNT(*) AS n FROM accounts a ${w}`, ...args);
    const rows = await db.prepare(`SELECT a.id, a.public_id, a.display_name, a.role, a.status, a.created_at, a.last_login_at,
      (SELECT balance_after FROM currency_ledger l WHERE l.account_id = a.id AND l.currency = 'CC' ORDER BY l.id DESC LIMIT 1) AS cc
      FROM accounts a ${w} ORDER BY a.id DESC LIMIT 50 OFFSET ?`).all(...args, page * 50) as Record<string, unknown>[];
    return { total, page, rows: rows.map(({ id, ...r }) => ({ ...r, cc: Number(r.cc ?? 0), online: mm.sockets.has(Number(id)) })) };
  });

  route('GET', '/api/admin/players/:id', true, async (c) => {
    await staff(c, 'players.view');
    const t = await target(c);
    const [bal, items, ranks, matches, ledger, logs, reports] = await Promise.all([
      eco.balances(db, t.id),
      eco.inventory(db, t.id),
      db.prepare('SELECT players, season_id, tier, points, peak_tier, games FROM rank_profiles WHERE account_id = ? ORDER BY season_id DESC, players DESC').all(t.id),
      db.prepare('SELECT m.id, m.mode, m.players, m.length, m.status, m.started_at, m.ended_at, p.rank, p.final_points, p.seat FROM match_players p JOIN matches m ON m.id = p.match_id WHERE p.account_id = ? ORDER BY m.started_at DESC LIMIT 30').all(t.id),
      db.prepare('SELECT currency, amount, balance_after, transaction_type, reference_id, created_at FROM currency_ledger WHERE account_id = ? ORDER BY id DESC LIMIT 40').all(t.id),
      db.prepare('SELECT l.action, l.created_at, l.reason, l.before_value, l.after_value, a.display_name AS actor FROM audit_log l LEFT JOIN accounts a ON a.id = l.actor_id WHERE l.target_id = ? ORDER BY l.id DESC LIMIT 30').all(t.id),
      db.prepare('SELECT id, reason, status, created_at FROM reports WHERE target_id = ? ORDER BY id DESC LIMIT 20').all(t.id),
    ]);
    const { admin_perms, ...acct } = t;
    return {
      account: { ...acct, adminPerms: t.role === 'admin' ? permsOf('admin', admin_perms) : [], online: mm.sockets.has(t.id), activeMatch: mm.activeMatchOf(t.id) },
      balances: bal, items, ranks: (ranks as { tier: number }[]).map((r) => ({ ...r, tierName: TIERS[Number(r.tier)]?.name })), matches, ledger, logs, reports,
    };
  });

  route('POST', '/api/admin/players/:id/status', true, async (c) => {
    const s = await staff(c, 'players.suspend');
    const t = await target(c);
    const status = c.body.status === 'active' ? 'active' : c.body.status === 'suspended' ? 'suspended' : null;
    if (!status) throw err(400, 'invalid', MSG.invalid);
    if (t.id === s.id) throw err(400, 'self', '自分自身のアカウントは停止できません。');
    if (t.status === 'deleted') throw err(400, 'deleted', '削除済みのアカウントです。');
    if (isStaff(t.role) && s.role !== 'super_admin') throw err(403, 'forbidden', '管理者アカウントの停止は SUPER_ADMIN のみ可能です。');
    if (t.role === 'super_admin') throw err(400, 'protected', 'SUPER_ADMIN は停止できません。先に権限を変更してください。');
    const reason = reasonOf(c);
    await db.prepare('UPDATE accounts SET status = ? WHERE id = ?').run(status, t.id);
    if (status === 'suspended') await db.prepare('DELETE FROM sessions WHERE account_id = ?').run(t.id);
    acc.invalidateAccount(t.id);
    await audit(s.id, status === 'active' ? 'restore' : 'suspend', t.id, {}, t.status, status, reason);
    return { ok: true, status };
  });

  route('POST', '/api/admin/players/:id/delete', true, async (c) => {
    const s = await staff(c, 'players.delete');
    const t = await target(c);
    if (t.id === s.id) throw err(400, 'self', '自分自身のアカウントは削除できません。');
    if (isStaff(t.role)) throw err(400, 'protected', '管理者アカウントは削除できません。先に権限を USER に変更してください。');
    if (t.status === 'deleted') throw err(400, 'deleted', 'すでに削除済みです。');
    const reason = reasonOf(c);
    await critical(c, s.id, `${t.display_name}を削除`);
    // 論理削除: 台帳・牌譜の整合性を保つため行は残し、ログイン不可・名前を匿名化・交流関係を解除
    const newName = `deleted_${t.id}`;
    await tx(db, async () => {
      await db.prepare("UPDATE accounts SET status = 'deleted', display_name = ? WHERE id = ?").run(newName, t.id);
      await db.prepare('DELETE FROM sessions WHERE account_id = ?').run(t.id);
      await db.prepare('DELETE FROM friendships WHERE account_id = ? OR friend_account_id = ?').run(t.id, t.id);
      await db.prepare('DELETE FROM friend_requests WHERE sender_id = ? OR receiver_id = ?').run(t.id, t.id);
    });
    acc.invalidateAccount(t.id);
    await audit(s.id, 'delete', t.id, { publicId: t.public_id }, { name: t.display_name, status: t.status }, { name: newName, status: 'deleted' }, reason);
    return { ok: true };
  });

  route('POST', '/api/admin/players/:id/currency', true, async (c) => {
    const s = await staff(c, 'economy');
    const t = await target(c);
    const currency = String(c.body.currency) as eco.Currency;
    if (!eco.CURRENCIES.includes(currency)) throw err(400, 'invalid', '通貨が不正です。');
    const amount = int(c.body.amount, '数量', -10_000_000, 10_000_000);
    if (amount === 0) throw err(400, 'invalid', '数量を入力してください。');
    const reason = reasonOf(c);
    const before = await eco.balance(db, t.id, currency);
    await eco.post(db, t.id, currency, amount, amount > 0 ? 'admin_grant' : 'admin_deduct', reason.slice(0, 100), null);
    const after = await eco.balance(db, t.id, currency);
    await audit(s.id, 'currency', t.id, { currency, amount }, before, after, reason);
    return { ok: true, before, after };
  });

  const ITEM_TYPES = new Set(['character', 'costume', 'actionfx', ...COSMETICS.map((x) => x.type)]);
  const itemExists = (type: string, id: string) => type === 'character' ? CHARACTERS.some((x) => x.id === id)
    : type === 'costume' ? COSTUMES.some((x) => x.id === id) : type === 'actionfx' ? fxItems().some((f) => f.id === id && f.acquisition === 'gacha') : COSMETICS.some((x) => x.type === type && x.id === id);
  function item(c: Ctx) {
    const type = str(c.body.type, '種類', 40); const id = str(c.body.itemId, 'アイテム', 80);
    if (!ITEM_TYPES.has(type) || !itemExists(type, id)) throw err(400, 'invalid', '存在しないアイテムです。');
    return { type, id };
  }

  route('POST', '/api/admin/players/:id/items', true, async (c) => {
    const s = await staff(c, 'economy');
    const t = await target(c);
    const it = item(c); const reason = reasonOf(c);
    if (c.body.action === 'revoke') {
      const r = await db.prepare('DELETE FROM inventory WHERE account_id = ? AND item_type = ? AND item_id = ?').run(t.id, it.type, it.id);
      if (!Number(r.changes)) throw err(400, 'not_owned', '所持していません。');
      await audit(s.id, 'item_revoke', t.id, it, 'owned', null, reason);
      return { ok: true };
    }
    const ok = await eco.grantItem(db, t.id, it.type, it.id, 'admin');
    if (!ok) throw err(409, 'owned', 'すでに所持しています。');
    await audit(s.id, 'item_grant', t.id, it, null, 'owned', reason);
    return { ok: true };
  });

  route('POST', '/api/admin/players/:id/rank', true, async (c) => {
    const s = await staff(c, 'ranking');
    const t = await target(c);
    const players = c.body.players === 3 ? 3 : 4;
    const tier = int(c.body.tier, '段位', 0, TIERS.length - 1);
    const points = int(c.body.points, '段位ポイント', 0, 100000);
    const reason = reasonOf(c);
    const cur = await db.prepare('SELECT tier, points, peak_tier, games FROM rank_profiles WHERE account_id = ? AND players = ? AND season_id = ?').get(t.id, players, CURRENT_SEASON) as { tier: number; points: number; peak_tier: number; games: number } | undefined;
    await db.prepare('INSERT INTO rank_profiles (account_id, players, season_id, tier, points, peak_tier, games) VALUES (?,?,?,?,?,?,?) ON CONFLICT(account_id, players, season_id) DO UPDATE SET tier=excluded.tier, points=excluded.points, peak_tier=excluded.peak_tier')
      .run(t.id, players, CURRENT_SEASON, tier, points, Math.max(Number(cur?.peak_tier ?? 0), tier), Number(cur?.games ?? 0));
    await audit(s.id, 'rank', t.id, { players, season: CURRENT_SEASON }, cur ? { tier: Number(cur.tier), points: Number(cur.points) } : null, { tier, points }, reason);
    return { ok: true };
  });

  route('POST', '/api/admin/players/:id/role', true, async (c) => {
    const s = await staff(c, 'roles');
    const t = await target(c);
    const role = String(c.body.role) as Role;
    if (!ROLES.includes(role)) throw err(400, 'invalid', '権限が不正です。');
    if (t.id === s.id) throw err(400, 'self', '自分自身の権限は変更できません（誤操作による権限喪失を防止）。');
    if (t.status !== 'active') throw err(400, 'inactive', '有効なアカウントにのみ付与できます。');
    const perms = role === 'admin' ? (Array.isArray(c.body.perms) ? c.body.perms.filter((p): p is string => typeof p === 'string' && (PERMS as readonly string[]).includes(p)) : DEFAULT_ADMIN_PERMS) : [];
    if (t.role === 'super_admin' && role !== 'super_admin') {
      const supers = await n("SELECT COUNT(*) AS n FROM accounts WHERE role = 'super_admin' AND status = 'active'");
      if (supers <= 1) throw err(400, 'last_super', '最後の SUPER_ADMIN は変更できません。');
    }
    const reason = reasonOf(c);
    await critical(c, s.id, `${t.display_name}を${ROLE_JA[role]}に変更`);
    await db.prepare('UPDATE accounts SET role = ?, admin_perms = ? WHERE id = ?').run(role, JSON.stringify(perms), t.id);
    acc.invalidateAccount(t.id);
    await audit(s.id, 'role', t.id, {}, { role: t.role, perms: permsOf(t.role, t.admin_perms) }, { role, perms: permsOf(role, JSON.stringify(perms)) }, reason);
    return { ok: true };
  });

  route('POST', '/api/admin/grant-all', true, async (c) => {
    const s = await staff(c, 'economy');
    const reason = reasonOf(c);
    await critical(c, s.id, '全員に配布');
    const ids = (await db.prepare("SELECT id FROM accounts WHERE status = 'active'").all() as { id: number }[]).map((r) => Number(r.id));
    const batch = `admin_all:${Date.now()}`;
    let done = 0;
    if (c.body.kind === 'currency') {
      const currency = String(c.body.currency) as eco.Currency;
      if (!eco.CURRENCIES.includes(currency)) throw err(400, 'invalid', '通貨が不正です。');
      const amount = int(c.body.amount, '数量', 1, 10_000_000);
      for (const id of ids) if (await eco.post(db, id, currency, amount, 'admin_grant', reason.slice(0, 100), `${batch}:${id}`)) done++;
      await audit(s.id, 'grant_all_currency', null, { currency, amount, accounts: done, batch }, null, null, reason);
    } else {
      const it = item(c);
      for (const id of ids) if (await eco.grantItem(db, id, it.type, it.id, 'admin_all')) done++;
      await audit(s.id, 'grant_all_item', null, { ...it, accounts: done, batch }, null, null, reason);
    }
    return { ok: true, accounts: ids.length, granted: done };
  });

  // ---------------- ガチャ・演出・ゲーム設定 ----------------
  const configError = (e: unknown) => { if (e instanceof ApiError) return e; return err(400, 'invalid', (e as Error).message); };

  /** 「自動」設定時の排出対象（個別比率の編集画面用） */
  const autoPools = () => Object.fromEntries(banners().map((b) => [b.id, RARITIES.flatMap((r) => poolOf({ ...b, items: undefined, weights: undefined }, r))]));
  route('GET', '/api/admin/banners', true, async (c) => { await staff(c, 'gacha'); return { banners: banners(), autoPools: autoPools() }; });
  // テスト抽選（D-067）: 保存前の設定でも本番と同じ抽選関数で試せる。CC・所持品・天井・履歴は変更しない
  const testLimiter = new RateLimiter(20, 0.2);
  route('POST', '/api/admin/gacha/test', true, async (c) => {
    const s = await staff(c, 'gacha');
    if (!testLimiter.take(`t:${s.id}`, c.body.sims ? 5 : 1)) throw err(429, 'rate', 'テスト抽選の実行が多すぎます。少し待ってから再度お試しください。');
    const b = (c.body.banner ?? banners().find((x) => x.id === c.body.bannerId)) as RuntimeBanner | undefined;
    if (!b || typeof b !== 'object') throw err(404, 'not_found', 'ガチャが見つかりません。');
    try { validateBanners([b]); } catch (e) { throw configError(e); }
    const count = c.body.count === 10 ? 10 : 1;
    const sims = Math.max(0, Math.min(Math.floor(Number(c.body.sims) || 0), count === 10 ? 10000 : 100000));
    const r = eco.testDraw(b, count, sims);
    await audit(s.id, 'gacha_test', null, { banner: b.id, count, sims }, null, null, null);
    return { ...r, bannerId: b.id };
  });
  route('PUT', '/api/admin/banners', true, async (c) => {
    const s = await staff(c, 'gacha');
    const reason = reasonOf(c);
    const list = c.body.banners as RuntimeBanner[];
    try { validateBanners(list); } catch (e) { throw configError(e); }
    for (const b of list) if (b.anims) anims.assertGacha([b.anims.start, b.anims.result, ...Object.values(b.anims.byRarity ?? {})], `ガチャ「${b.name}」の演出`);
    const before = banners();
    await saveKey(db, 'banners', list, s.id);
    await audit(s.id, 'banners', null, { count: list.length }, before, list, reason);
    return { ok: true, banners: banners(), autoPools: autoPools() };
  });

  // ---------------- ノーコード コンテンツ制作（D-060） ----------------
  // 素材
  route('GET', '/api/admin/assets', true, async (c) => { await staff(c, 'content'); return { items: await content.listAssets(c.query.get('q') ?? '', c.query.get('kind') ?? ''), storage: content.blobs.kind, largeUpload: content.blobs.multipart ? { max: LARGE_VIDEO_MAX, partSize: PART_SIZE } : null }; });
  route('POST', '/api/admin/assets', true, async (c) => {
    const s = await staff(c, 'content');
    const a = await content.upload(s.id, c.body);
    await audit(s.id, 'asset_upload', null, { id: a.id, kind: a.kind, size: a.size }, null, a.name, null);
    return a;
  });
  // 大容量動画の分割アップロード（D-074）: 開始 → 分割送信（バイナリ, 25MB 単位）→ 完了／中止
  route('POST', '/api/admin/assets/uploads', true, async (c) => { const s = await staff(c, 'content'); return await content.startUpload(s.id, c.body); });
  route('PUT', '/api/admin/assets/uploads/:id/parts/:n', true, async (c) => { await staff(c, 'content'); return await content.uploadPart(c.params[0], Number(c.params[1]), c.bin ?? new Uint8Array()); });
  route('POST', '/api/admin/assets/uploads/:id/complete', true, async (c) => {
    const s = await staff(c, 'content');
    const a = await content.completeUpload(s.id, c.params[0], c.body);
    await audit(s.id, 'asset_upload', null, { id: a.id, kind: a.kind, size: a.size, multipart: true }, null, a.name, null);
    return a;
  });
  route('DELETE', '/api/admin/assets/uploads/:id', true, async (c) => { await staff(c, 'content'); await content.abortUpload(c.params[0]); return { ok: true }; });
  route('PUT', '/api/admin/assets/:id', true, async (c) => { const s = await staff(c, 'content'); const a = await content.updateAsset(c.params[0], c.body); await audit(s.id, 'asset_update', null, { id: a.id }, null, a.name, null); return a; });
  route('GET', '/api/admin/assets/:id/usage', true, async (c) => { await staff(c, 'content'); return { usage: await content.usage(c.params[0]) }; });
  route('DELETE', '/api/admin/assets/:id', true, async (c) => { const s = await staff(c, 'content'); await content.deleteAsset(c.params[0]); await audit(s.id, 'asset_delete', null, { id: c.params[0] }, null, null, null); return { ok: true }; });
  // レアリティ
  route('GET', '/api/admin/rarities', true, async (c) => { await staff(c, 'content'); return { items: content.rarities() }; });
  route('PUT', '/api/admin/rarities', true, async (c) => {
    const s = await staff(c, 'content');
    if (Array.isArray(c.body.items)) anims.assertGacha(c.body.items.map((x: any) => x?.introAnim), 'レアリティの登場アニメーション');
    const r = await content.saveRarities(s.id, c.body.items);
    await audit(s.id, 'rarities', null, null, r.before, r.after, typeof c.body.reason === 'string' ? c.body.reason.slice(0, 300) : null);
    return { items: r.after };
  });
  // キャラクター
  const withOwned = async (x: { id: string }) => ({ ...x, owned: await content.ownedCount(x.id), banners: banners().filter((b) => b.kind === 'character' && b.items?.includes(x.id)).map((b) => b.id) });
  route('GET', '/api/admin/characters', true, async (c) => { await staff(c, 'content'); return { items: await Promise.all(content.chars().map(withOwned)), rarities: content.rarities() }; });
  const charAnimOk = (b: any) => anims.assertGacha([b?.fx?.introAnim], '専用登場アニメーション');
  route('POST', '/api/admin/characters', true, async (c) => { const s = await staff(c, 'content'); charAnimOk(c.body); const ch = await content.createChar(s.id, c.body); await audit(s.id, 'char_create', null, { id: ch.id }, null, ch.name, null); return withOwned(ch); });
  route('PUT', '/api/admin/characters/:id', true, async (c) => {
    const s = await staff(c, 'content');
    charAnimOk(c.body);
    const r = await content.updateChar(s.id, c.params[0], c.body);
    await audit(s.id, 'char_update', null, { id: r.after.id }, r.before, r.after, null);
    return withOwned(r.after);
  });
  route('POST', '/api/admin/characters/:id/duplicate', true, async (c) => { const s = await staff(c, 'content'); const ch = await content.duplicateChar(s.id, c.params[0]); await audit(s.id, 'char_create', null, { id: ch.id, from: c.params[0] }, null, ch.name, null); return withOwned(ch); });
  route('POST', '/api/admin/characters/:id/status', true, async (c) => {
    const s = await staff(c, 'content');
    const r = await content.setStatus(s.id, c.params[0], c.body.status as CharStatus);
    await audit(s.id, 'char_status', null, { id: c.params[0] }, r.before, r.after, null);
    return withOwned(r.char);
  });
  route('DELETE', '/api/admin/characters/:id', true, async (c) => {
    const s = await staff(c, 'content');
    const ch = await content.deleteChar(s.id, c.params[0]);
    // 削除したキャラはガチャの排出対象からも外す
    const list = banners().map((b) => (b.items?.includes(ch.id) ? { ...b, items: b.items.filter((x) => x !== ch.id) } : b));
    if (list.some((b, i) => b !== banners()[i])) await saveKey(db, 'banners', list, s.id);
    await audit(s.id, 'char_delete', null, { id: ch.id }, ch, null, null);
    return { ok: true };
  });
  /** ガチャへの登録: 恒常ガチャ（排出対象リストなし）は inStandard、リスト指定のガチャは items に追加/削除 */
  route('POST', '/api/admin/characters/:id/gacha', true, async (c) => {
    const s = await staff(c, 'gacha');
    await staff(c, 'content');
    const ch = content.charOf(c.params[0]);
    const on = c.body.on === true;
    const b = banners().find((x) => x.id === c.body.bannerId && x.kind === 'character');
    if (!b) throw err(400, 'invalid', 'キャラクターガチャを選択してください。');
    if (on && ch.status !== 'published') throw err(400, 'invalid', '公開中のキャラクターのみガチャに登録できます。');
    if (!b.items?.length) {
      await content.updateChar(s.id, ch.id, { ...ch, inStandard: on, version: ch.version });
    } else {
      const items = on ? [...new Set([...b.items, ch.id])] : b.items.filter((x) => x !== ch.id);
      const list = banners().map((x) => (x.id === b.id ? { ...x, items } : x));
      validateBanners(list);
      await saveKey(db, 'banners', list, s.id);
    }
    await audit(s.id, 'char_gacha', null, { id: ch.id, banner: b.id }, null, on, null);
    return withOwned(content.charOf(ch.id));
  });

  // アニメーション制作（D-061）
  const animOut = (a: { id: string }) => ({ ...a, usedBy: anims.usedBy(a.id) });
  route('GET', '/api/admin/animations', true, async (c) => { await staff(c, 'content'); return { items: anims.list().map(animOut) }; });
  route('POST', '/api/admin/animations', true, async (c) => { const s = await staff(c, 'content'); const a = await anims.create(s.id, c.body); await audit(s.id, 'anim_create', null, { id: a.id }, null, a.name, null); return animOut(a); });
  route('PUT', '/api/admin/animations/:id', true, async (c) => {
    const s = await staff(c, 'content');
    const r = await anims.update(s.id, c.params[0], c.body);
    await audit(s.id, 'anim_update', null, { id: r.after.id }, { name: r.before.name, version: r.before.version }, { name: r.after.name, version: r.after.version }, null);
    return animOut(r.after);
  });
  route('POST', '/api/admin/animations/:id/duplicate', true, async (c) => { const s = await staff(c, 'content'); const a = await anims.duplicate(s.id, c.params[0]); await audit(s.id, 'anim_create', null, { id: a.id, from: c.params[0] }, null, a.name, null); return animOut(a); });
  route('POST', '/api/admin/animations/:id/status', true, async (c) => {
    const s = await staff(c, 'content');
    const r = await anims.setStatus(s.id, c.params[0], c.body.status as AnimStatus);
    await audit(s.id, 'anim_status', null, { id: c.params[0] }, r.before, r.after, null);
    return animOut(r.anim);
  });
  route('DELETE', '/api/admin/animations/:id', true, async (c) => { const s = await staff(c, 'content'); const a = await anims.remove(s.id, c.params[0]); await audit(s.id, 'anim_delete', null, { id: a.id }, a.name, null, null); return { ok: true }; });

  route('GET', '/api/admin/actionfx', true, async (c) => { await staff(c, 'actionfx'); return { items: fxItems() }; });
  route('PUT', '/api/admin/actionfx', true, async (c) => {
    const s = await staff(c, 'actionfx');
    const reason = reasonOf(c);
    // 麻雀演出（アニメーション由来, D-070）はアニメーション制作側で管理するため保存対象外
    const list = Array.isArray(c.body.items) ? (c.body.items as RuntimeFx[]).filter((f) => !f?.anim) : c.body.items as RuntimeFx[];
    try { validateFx(list); } catch (e) { throw configError(e); }
    const before = recipeFxItems();
    // 差分だけ記録（全件は admin_backups に退避済み）
    const changed = list.filter((f) => JSON.stringify(f) !== JSON.stringify(before.find((x) => x.id === f.id))).map((f) => f.id);
    const removed = before.filter((f) => !list.some((x) => x.id === f.id)).map((f) => f.id);
    await saveKey(db, 'actionfx', list, s.id);
    await audit(s.id, 'actionfx', null, { changed, removed }, before.filter((f) => changed.includes(f.id) || removed.includes(f.id)), list.filter((f) => changed.includes(f.id)), reason);
    return { ok: true, items: fxItems() };
  });

  route('GET', '/api/admin/settings', true, async (c) => { await staff(c, 'settings'); return { settings: settings(), rarities: RARITIES, tiers: TIERS.map((t) => t.name) }; });
  route('PUT', '/api/admin/settings', true, async (c) => {
    const s = await staff(c, 'settings');
    const reason = reasonOf(c);
    const next = mergeSettings(c.body.settings as Partial<GameSettings>);
    try { validateSettings(next); } catch (e) { throw configError(e); }
    for (const it of next.initial.items) if (!itemExists(it.type, it.id)) throw err(400, 'invalid', `初期配布アイテムが存在しません: ${it.type}/${it.id}`);
    const before = settings();
    await saveKey(db, 'settings', next, s.id);
    await audit(s.id, 'settings', null, {}, before, next, reason);
    return { ok: true, settings: settings() };
  });

  // ---------------- 対局 ----------------
  route('GET', '/api/admin/matches', true, async (c) => {
    await staff(c, 'matches');
    const where: string[] = []; const args: unknown[] = [];
    const mode = c.query.get('mode'); const status = c.query.get('status'); const pid = c.query.get('player');
    if (mode) { where.push('m.mode = ?'); args.push(mode); }
    if (status) { where.push('m.status = ?'); args.push(status); }
    if (pid) { where.push('EXISTS (SELECT 1 FROM match_players p JOIN accounts a ON a.id = p.account_id WHERE p.match_id = m.id AND a.public_id = ?)'); args.push(pid); }
    return await db.prepare(`SELECT m.id, m.mode, m.players, m.length, m.status, m.started_at, m.ended_at, m.admin_note,
      (SELECT string_agg(p.display_name || ':' || COALESCE(p.rank::text, '-'), ' / ' ORDER BY p.seat) FROM match_players p WHERE p.match_id = m.id) AS seats
      FROM matches m ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY m.started_at DESC LIMIT 100`).all(...args);
  });
  route('GET', '/api/admin/matches/:id', true, async (c) => {
    await staff(c, 'matches');
    const m = await db.prepare('SELECT * FROM matches WHERE id = ?').get(c.params[0]);
    if (!m) throw err(404, 'not_found', MSG.notFound);
    const seats = await db.prepare('SELECT p.seat, p.display_name, p.account_id, a.public_id, p.cpu_config, p.starting_points, p.final_points, p.rank, p.stats FROM match_players p LEFT JOIN accounts a ON a.id = p.account_id WHERE p.match_id = ? ORDER BY p.seat').all(c.params[0]) as Record<string, unknown>[];
    const rep = await db.prepare('SELECT verified, replay_version, length(event_data) AS size FROM replays WHERE match_id = ?').get(c.params[0]);
    // 不正調査の目安: 同じ相手との連続対局・極端な得点移動
    const flags: string[] = [];
    const humans = seats.filter((x) => x.account_id !== null);
    const pts = seats.map((x) => Number(x.final_points ?? 0));
    if (pts.length && Math.max(...pts) - Math.min(...pts) > 100000) flags.push('得点差が極端（10万点超）');
    if (rep && !Number((rep as { verified: number }).verified)) flags.push('牌譜の再生検証に失敗');
    if (humans.length >= 2) {
      const ids = humans.map((x) => Number(x.account_id));
      const together = await n(`SELECT COUNT(*) AS n FROM (SELECT p.match_id FROM match_players p WHERE p.account_id IN (${ids.map(() => '?').join(',')}) GROUP BY p.match_id HAVING COUNT(*) = ?) t`, ...ids, ids.length);
      if (together >= 10) flags.push(`同じ人間同士の対局が${together}回`);
    }
    return { match: m, seats: seats.map((x) => ({ ...x, account_id: undefined })), replay: rep ?? null, flags };
  });
  route('POST', '/api/admin/matches/:id/void', true, async (c) => {
    const s = await staff(c, 'matches');
    const m = await db.prepare('SELECT id, status, admin_note FROM matches WHERE id = ?').get(c.params[0]) as { id: string; status: string; admin_note: string | null } | undefined;
    if (!m) throw err(404, 'not_found', MSG.notFound);
    if (m.status === 'playing') throw err(400, 'playing', '進行中の対局は無効化できません。');
    const reason = reasonOf(c);
    const status = c.body.restore === true ? 'finished' : 'void';
    await db.prepare('UPDATE matches SET status = ?, admin_note = ? WHERE id = ?').run(status, reason, m.id);
    await audit(s.id, status === 'void' ? 'match_void' : 'match_restore', null, { matchId: m.id }, m.status, status, reason);
    return { ok: true, status };
  });

  // ---------------- お知らせ ----------------
  route('GET', '/api/admin/announcements', true, async (c) => { await staff(c, 'news'); return await db.prepare('SELECT * FROM announcements ORDER BY id DESC LIMIT 200').all(); });
  route('POST', '/api/admin/announcements', true, async (c) => {
    const s = await staff(c, 'news');
    const kind = c.body.kind === 'maintenance' ? 'maintenance' : 'normal';
    const v = { title: str(c.body.title, 'タイトル', 100), body: str(c.body.body, '本文', 5000), kind };
    const r = await db.prepare('INSERT INTO announcements (title, body, kind, created_at) VALUES (?,?,?,?) RETURNING id').run(v.title, v.body, v.kind, Date.now());
    await audit(s.id, 'announcement_create', null, { id: Number(r.lastInsertRowid) }, null, v, typeof c.body.reason === 'string' ? c.body.reason : null);
    return { ok: true, id: Number(r.lastInsertRowid) };
  });
  route('PUT', '/api/admin/announcements/:id', true, async (c) => {
    const s = await staff(c, 'news');
    const id = int(c.params[0], 'ID', 1);
    const before = await db.prepare('SELECT title, body, kind FROM announcements WHERE id = ?').get(id);
    if (!before) throw err(404, 'not_found', MSG.notFound);
    const v = { title: str(c.body.title, 'タイトル', 100), body: str(c.body.body, '本文', 5000), kind: c.body.kind === 'maintenance' ? 'maintenance' : 'normal' };
    await db.prepare('UPDATE announcements SET title = ?, body = ?, kind = ?, updated_at = ? WHERE id = ?').run(v.title, v.body, v.kind, Date.now(), id);
    await audit(s.id, 'announcement_edit', null, { id }, before, v, null);
    return { ok: true };
  });
  route('POST', '/api/admin/announcements/:id/delete', true, async (c) => {
    const s = await staff(c, 'news');
    const id = int(c.params[0], 'ID', 1);
    const restore = c.body.restore === true;
    await db.prepare('UPDATE announcements SET deleted = ?, updated_at = ? WHERE id = ?').run(restore ? 0 : 1, Date.now(), id);
    await audit(s.id, restore ? 'announcement_restore' : 'announcement_delete', null, { id }, null, null, typeof c.body.reason === 'string' ? c.body.reason : null);
    return { ok: true };
  });

  // ---------------- イベント ----------------
  function eventBody(c: Ctx) {
    const start = Date.parse(str(c.body.startAt, '開始日時', 40)); const end = Date.parse(str(c.body.endAt, '終了日時', 40));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw err(400, 'invalid', '開催期間が不正です。');
    const rewardItem = typeof c.body.rewardItem === 'string' && c.body.rewardItem ? c.body.rewardItem : null;
    if (rewardItem) { const [type, ...rest] = rewardItem.split(':'); if (!itemExists(type, rest.join(':'))) throw err(400, 'invalid', '報酬アイテムが存在しません（種類:ID）。'); }
    return {
      title: str(c.body.title, 'タイトル', 100), body: str(c.body.body, '内容', 5000), start, end,
      rewardCc: int(c.body.rewardCc ?? 0, '報酬CC', 0, 1_000_000), rewardEvt: int(c.body.rewardEvt ?? 0, '報酬イベントP', 0, 1_000_000), rewardItem,
      status: c.body.status === 'hidden' ? 'hidden' : 'open',
    };
  }
  route('GET', '/api/admin/events', true, async (c) => { await staff(c, 'events'); return await db.prepare("SELECT * FROM game_events WHERE status <> 'deleted' ORDER BY start_at DESC").all(); });
  route('POST', '/api/admin/events', true, async (c) => {
    const s = await staff(c, 'events');
    const v = eventBody(c);
    const r = await db.prepare('INSERT INTO game_events (title, body, start_at, end_at, reward_cc, reward_evt, reward_item, status, created_at) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id')
      .run(v.title, v.body, v.start, v.end, v.rewardCc, v.rewardEvt, v.rewardItem, v.status, Date.now());
    await audit(s.id, 'event_create', null, { id: Number(r.lastInsertRowid) }, null, v, null);
    return { ok: true, id: Number(r.lastInsertRowid) };
  });
  route('PUT', '/api/admin/events/:id', true, async (c) => {
    const s = await staff(c, 'events');
    const id = int(c.params[0], 'ID', 1);
    const before = await db.prepare('SELECT * FROM game_events WHERE id = ?').get(id);
    if (!before) throw err(404, 'not_found', MSG.notFound);
    const v = eventBody(c);
    await db.prepare('UPDATE game_events SET title=?, body=?, start_at=?, end_at=?, reward_cc=?, reward_evt=?, reward_item=?, status=?, updated_at=? WHERE id = ?')
      .run(v.title, v.body, v.start, v.end, v.rewardCc, v.rewardEvt, v.rewardItem, v.status, Date.now(), id);
    await audit(s.id, 'event_edit', null, { id }, before, v, null);
    return { ok: true };
  });
  route('POST', '/api/admin/events/:id/delete', true, async (c) => {
    const s = await staff(c, 'events');
    const id = int(c.params[0], 'ID', 1);
    await db.prepare("UPDATE game_events SET status = 'deleted', updated_at = ? WHERE id = ?").run(Date.now(), id);
    await audit(s.id, 'event_delete', null, { id }, null, null, typeof c.body.reason === 'string' ? c.body.reason : null);
    return { ok: true };
  });

  // ---------------- 通報 ----------------
  route('GET', '/api/admin/reports', true, async (c) => { await staff(c, 'reports'); return await db.prepare('SELECT r.*, a.display_name AS target_name, a.public_id AS target_public_id, b.display_name AS reporter_name FROM reports r JOIN accounts a ON a.id = r.target_id LEFT JOIN accounts b ON b.id = r.reporter_id ORDER BY r.id DESC LIMIT 200').all(); });
  route('POST', '/api/admin/reports/:id/resolve', true, async (c) => {
    const s = await staff(c, 'reports');
    await db.prepare("UPDATE reports SET status = 'resolved' WHERE id = ?").run(Number(c.params[0]));
    await audit(s.id, 'report_resolve', null, { id: c.params[0] }, 'open', 'resolved', typeof c.body.reason === 'string' ? c.body.reason : null);
    return { ok: true };
  });
  route('GET', '/api/admin/economy', true, async (c) => { await staff(c, 'dashboard'); return await eco.economyStats(db); });

  // ---------------- バックアップ ----------------
  const EXPORT_TABLES: [string, string][] = [
    ['accounts', 'SELECT id, public_id, friend_code, display_name, role, status, admin_perms, created_at, last_login_at FROM accounts ORDER BY id'],
    ['profiles', 'SELECT * FROM profiles'], ['currency_ledger', 'SELECT * FROM currency_ledger ORDER BY id'], ['inventory', 'SELECT * FROM inventory'],
    ['rank_profiles', 'SELECT * FROM rank_profiles'], ['gacha_state', 'SELECT * FROM gacha_state'], ['actionfx_equip', 'SELECT * FROM actionfx_equip'],
    ['game_config', 'SELECT * FROM game_config'], ['game_events', 'SELECT * FROM game_events'], ['announcements', 'SELECT * FROM announcements'],
  ];
  route('GET', '/api/admin/backups', true, async (c) => { await staff(c, 'backup'); return await db.prepare('SELECT b.id, b.kind, b.label, b.created_at, length(b.data) AS size, a.display_name AS by FROM admin_backups b LEFT JOIN accounts a ON a.id = b.created_by ORDER BY b.id DESC LIMIT 100').all(); });
  route('POST', '/api/admin/backups', true, async (c) => {
    const s = await staff(c, 'backup');
    const label = typeof c.body.label === 'string' && c.body.label ? c.body.label.slice(0, 60) : 'manual';
    const data: Record<string, unknown> = { at: Date.now() };
    for (const [name, sql] of EXPORT_TABLES) data[name] = await db.prepare(sql).all();
    const json = JSON.stringify(data);
    if (json.length > 20 * 1024 * 1024) throw err(413, 'too_large', 'データが大きすぎるため保存できません。');
    const r = await db.prepare('INSERT INTO admin_backups (kind, label, data, created_by, created_at) VALUES (?,?,?,?,?) RETURNING id').run('snapshot', label, json, s.id, Date.now());
    await audit(s.id, 'backup', null, { id: Number(r.lastInsertRowid), size: json.length }, null, null, null);
    return { ok: true, id: Number(r.lastInsertRowid), size: json.length };
  });
  route('GET', '/api/admin/backups/:id', true, async (c) => {
    await staff(c, 'backup');
    const r = await db.prepare('SELECT id, kind, label, data, created_at FROM admin_backups WHERE id = ?').get(int(c.params[0], 'ID', 1)) as { data: string } | undefined;
    if (!r) throw err(404, 'not_found', MSG.notFound);
    return { ...r, data: JSON.parse(r.data) };
  });
}

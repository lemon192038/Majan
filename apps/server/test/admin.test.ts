import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AddressInfo } from 'node:net';
import { openPglite } from '../src/db/pglite.js';
import { createApp } from '../src/app.js';
import { PG_MIGRATIONS } from '../src/db/pg-migrations.js';
import { balance, verifyLedger } from '../src/economy.js';

let base = '';
let app: ReturnType<typeof createApp>;
beforeAll(async () => {
  app = createApp({ db: await openPglite() });
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
afterAll(async () => { app.server.close(); for (const r of app.mm.rooms.values()) r.dispose(); await app.db.close(); });

async function api(path: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await fetch(base + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return { status: res.status, data: await res.json() };
}
async function user(name: string) {
  const r = await api('/api/auth/register', { body: { name, password: 'password123' } });
  expect(r.status).toBe(200);
  return r.data as { token: string; account: { id: number; public_id: string; role: string } };
}
const setRole = (id: number, role: string) => app.db.prepare('UPDATE accounts SET role = ? WHERE id = ?').run(role, id);

describe('SUPER ADMIN 付与マイグレーション', () => {
  const m6 = PG_MIGRATIONS.find((m) => m.id === 6)!.sql;
  it('ID・公開ID・名前が一致する既存 admin のみに付与。不一致なら誰にも付与しない', async () => {
    const db = await openPglite();
    const ins = (id: number, pub: string, name: string) => db.prepare("INSERT INTO accounts (id, public_id, friend_code, display_name, password_hash, created_at) VALUES (?,?,?,?, 'x', 0)").run(id, pub, `FC${id}`, name);
    // 名前 admin だが公開IDが違う → 付与しない
    await ins(1, '111111111', 'admin'); await ins(3, '999999999', 'someone');
    await db.exec(m6);
    expect((await db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE role <> ?').get('user') as { n: number }).n).toBe(0);
    await db.close();
    const db2 = await openPglite();
    await db2.prepare("INSERT INTO accounts (id, public_id, friend_code, display_name, password_hash, created_at) VALUES (3, '562816109', 'FC3', 'admin', 'x', 0)").run();
    await db2.prepare("INSERT INTO accounts (id, public_id, friend_code, display_name, password_hash, created_at) VALUES (4, '222', 'FC4', 'admin2', 'x', 0)").run();
    await db2.exec(m6);
    const rows = await db2.prepare('SELECT id, role FROM accounts ORDER BY id').all() as { id: number; role: string }[];
    expect(rows.map((r) => [Number(r.id), r.role])).toEqual([[3, 'super_admin'], [4, 'user']]);
    const log = await db2.prepare("SELECT before_value, after_value FROM audit_log WHERE action = 'role_grant'").all();
    expect(log).toHaveLength(1);
    await db2.close();
  });
  it('名前が admin でも新規登録では権限が付かない', async () => {
    const a = await user('admin');
    expect(a.account.role).toBe('user');
    expect((await api('/api/admin/me', { token: a.token })).status).toBe(403);
  });
});

describe('管理API', () => {
  let sup: Awaited<ReturnType<typeof user>>, u: Awaited<ReturnType<typeof user>>;
  beforeAll(async () => {
    sup = await user('boss'); await setRole(sup.account.id, 'super_admin');
    u = await user('player_a');
  });

  it('一般ユーザーは全管理APIで拒否・改ざん不可', async () => {
    const paths = ['/api/admin/me', '/api/admin/dashboard', '/api/admin/players', '/api/admin/settings', '/api/admin/banners', '/api/admin/actionfx', '/api/admin/audit', '/api/admin/backups', '/api/admin/matches', '/api/admin/events', '/api/admin/announcements', '/api/admin/reports'];
    for (const p of paths) {
      expect((await api(p, { token: u.token })).status).toBe(403);
      expect((await api(p)).status).toBe(401);
    }
    // 本文で role を送っても無視される
    expect((await api(`/api/admin/players/${u.account.public_id}/currency`, { token: u.token, body: { currency: 'CC', amount: 999, reason: 'x', role: 'super_admin' } })).status).toBe(403);
    expect((await api('/api/me/profile', { token: u.token, method: 'PATCH', body: { role: 'super_admin' } })).status).toBeLessThan(500);
    expect((await api('/api/admin/me', { token: u.token })).status).toBe(403);
    // 拒否は記録される
    const audit = await api('/api/admin/audit?action=denied', { token: sup.token });
    expect(audit.data.length).toBeGreaterThan(0);
  });

  it('ダッシュボード・プレイヤー検索/詳細', async () => {
    const d = await api('/api/admin/dashboard', { token: sup.token });
    expect(d.status).toBe(200);
    expect(d.data.users).toBeGreaterThanOrEqual(2);
    expect(d.data.actionFx.total).toBe(317);
    const s = await api('/api/admin/players?q=player_a', { token: sup.token });
    expect(s.data.rows[0].public_id).toBe(u.account.public_id);
    const det = await api(`/api/admin/players/${u.account.public_id}`, { token: sup.token });
    expect(det.data.balances.cc).toBe(3000);
    expect(det.data.account.password_hash).toBeUndefined();
  });

  it('通貨増減・アイテム配布/回収・段位変更は履歴に変更前後と理由を記録', async () => {
    const P = `/api/admin/players/${u.account.public_id}`;
    expect((await api(`${P}/currency`, { token: sup.token, body: { currency: 'CC', amount: 500 } })).status).toBe(400); // 理由必須
    const r = await api(`${P}/currency`, { token: sup.token, body: { currency: 'CC', amount: 500, reason: 'お詫び' } });
    expect(r.data).toMatchObject({ before: 3000, after: 3500 });
    expect((await api(`${P}/currency`, { token: sup.token, body: { currency: 'FP', amount: -1, reason: 'x' } })).status).toBe(400); // 残高不足
    expect((await api(`${P}/currency`, { token: sup.token, body: { currency: 'EVT', amount: 50, reason: 'イベント' } })).data.after).toBe(50);
    expect((await api(`${P}/items`, { token: sup.token, body: { type: 'actionfx', itemId: 'fx_ron_worldend', reason: '補填' } })).status).toBe(200);
    expect((await api(`${P}/items`, { token: sup.token, body: { type: 'actionfx', itemId: 'fx_nope', reason: 'x' } })).status).toBe(400);
    expect((await api(`${P}/items`, { token: sup.token, body: { action: 'revoke', type: 'actionfx', itemId: 'fx_ron_worldend', reason: '誤配布' } })).status).toBe(200);
    expect((await api(`${P}/rank`, { token: sup.token, body: { players: 4, tier: 9, points: 100, reason: '補正' } })).status).toBe(200);
    expect((await api('/api/me', { token: u.token })).data.ranks['4'].tier).toBe(9);
    expect(await verifyLedger(app.db, u.account.id)).toBe(true);
    const log = (await api('/api/admin/audit', { token: sup.token })).data as { action: string; actor: string; before_value: string; after_value: string; reason: string; created_at: number }[];
    const c = log.find((x) => x.action === 'currency' && x.reason === 'お詫び')!;
    expect(c).toMatchObject({ actor: 'boss', before_value: '3000', after_value: '3500', reason: 'お詫び' });
    expect(c.created_at).toBeGreaterThan(0);
    expect(log.some((x) => x.action === 'rank')).toBe(true);
  });

  it('停止→即ログイン不可→復旧／削除は二重確認（確認文字列＋パスワード）', async () => {
    const v = await user('victim');
    const P = `/api/admin/players/${v.account.public_id}`;
    expect((await api(`${P}/status`, { token: sup.token, body: { status: 'suspended', reason: '違反' } })).status).toBe(200);
    expect((await api('/api/me', { token: v.token })).status).toBe(401);
    expect((await api('/api/auth/login', { body: { name: 'victim', password: 'password123' } })).status).not.toBe(200);
    expect((await api(`${P}/status`, { token: sup.token, body: { status: 'active', reason: '解除' } })).status).toBe(200);
    expect((await api('/api/auth/login', { body: { name: 'victim', password: 'password123' } })).status).toBe(200);
    expect((await api(`${P}/delete`, { token: sup.token, body: { reason: '退会' } })).status).toBe(400);
    expect((await api(`${P}/delete`, { token: sup.token, body: { reason: '退会', confirm: 'victimを削除', password: 'wrong' } })).status).toBe(403);
    expect((await api(`${P}/delete`, { token: sup.token, body: { reason: '退会', confirm: 'victimを削除', password: 'password123' } })).status).toBe(200);
    expect((await api('/api/auth/login', { body: { name: 'victim', password: 'password123' } })).status).not.toBe(200);
  });

  it('権限管理: 自分の権限は変更不可・最後のSUPERは保護・MODERATOR/ADMINの範囲', async () => {
    const me = `/api/admin/players/${(await api('/api/admin/me', { token: sup.token })).data.publicId}`;
    expect((await api(`${me}/role`, { token: sup.token, body: { role: 'user', reason: 'x', confirm: 'bossをUSERに変更', password: 'password123' } })).status).toBe(400);
    expect((await api(`${me}/status`, { token: sup.token, body: { status: 'suspended', reason: 'x' } })).status).toBe(400);
    const m = await user('mod1');
    const M = `/api/admin/players/${m.account.public_id}`;
    expect((await api(`${M}/role`, { token: sup.token, body: { role: 'moderator', reason: '任命' } })).status).toBe(400); // 二重確認なし
    expect((await api(`${M}/role`, { token: sup.token, body: { role: 'moderator', reason: '任命', confirm: 'mod1をMODERATORに変更', password: 'password123' } })).status).toBe(200);
    expect((await api('/api/admin/me', { token: m.token })).data.role).toBe('moderator');
    expect((await api('/api/admin/players', { token: m.token })).status).toBe(200);
    expect((await api(`/api/admin/players/${u.account.public_id}/currency`, { token: m.token, body: { currency: 'CC', amount: 1, reason: 'x' } })).status).toBe(403);
    expect((await api('/api/admin/settings', { token: m.token })).status).toBe(403);
    // ADMIN: 許可した機能だけ
    const a = await user('adm1');
    expect((await api(`/api/admin/players/${a.account.public_id}/role`, { token: sup.token, body: { role: 'admin', perms: ['dashboard', 'gacha'], reason: '任命', confirm: 'adm1をADMINに変更', password: 'password123' } })).status).toBe(200);
    expect((await api('/api/admin/banners', { token: a.token })).status).toBe(200);
    expect((await api('/api/admin/players', { token: a.token })).status).toBe(403);
    expect((await api(`${M}/role`, { token: a.token, body: { role: 'user', reason: 'x', confirm: 'mod1をUSERに変更', password: 'password123' } })).status).toBe(403);
    // 権限剥奪は即時（キャッシュに残らない）
    expect((await api(`${M}/role`, { token: sup.token, body: { role: 'user', reason: '解任', confirm: 'mod1をUSERに変更', password: 'password123' } })).status).toBe(200);
    expect((await api('/api/admin/players', { token: m.token })).status).toBe(403);
  });

  it('ガチャ設定: 合計100%検証・非公開/期間外は引けない・即時反映', async () => {
    const list = (await api('/api/admin/banners', { token: sup.token })).data.banners;
    const fx = list.find((b: { id: string }) => b.id === 'actionfx');
    const bad = list.map((b: any) => (b.id === 'actionfx' ? { ...b, rates: { ...b.rates, N: 31 } } : b));
    const r1 = await api('/api/admin/banners', { method: 'PUT', token: sup.token, body: { banners: bad, reason: 'x' } });
    expect(r1.status).toBe(400);
    expect(r1.data.error.message).toContain('100%');
    const hidden = list.map((b: any) => (b.id === 'actionfx' ? { ...b, visible: false, costSingle: 10 } : b));
    expect((await api('/api/admin/banners', { method: 'PUT', token: sup.token, body: { banners: hidden, reason: '一時停止' } })).status).toBe(200);
    expect((await api('/api/catalog')).data.banners.some((b: { id: string }) => b.id === 'actionfx')).toBe(false);
    expect((await api('/api/gacha/pull', { token: u.token, body: { bannerId: 'actionfx', count: 1 } })).status).toBe(400);
    // 新規ガチャ追加（排出対象を明示）
    const added = [...list, { ...fx, id: 'fx_pickup', name: 'ピックアップ', pool: 'fx_pickup', items: ['fx_pon_dragon', 'fx_pon_flame', 'fx_pon_thunder', 'fx_pon_clock', 'fx_pon_cosmos', 'fx_pon_mystic'], visible: true, startAt: '2026-01-01', endAt: null }];
    expect((await api('/api/admin/banners', { method: 'PUT', token: sup.token, body: { banners: added, reason: '追加' } })).status).toBe(200);
    const p = await api('/api/gacha/pull', { token: u.token, body: { bannerId: 'fx_pickup', count: 10 } });
    expect(p.status).toBe(200);
    for (const x of p.data.results) expect(['fx_pon_dragon', 'fx_pon_flame', 'fx_pon_thunder', 'fx_pon_clock', 'fx_pon_cosmos', 'fx_pon_mystic']).toContain(x.itemId);
    // 元に戻す（削除）
    expect((await api('/api/admin/banners', { method: 'PUT', token: sup.token, body: { banners: list, reason: '戻す' } })).status).toBe(200);
    expect((await api('/api/admin/backups', { token: sup.token })).data.some((b: { label: string }) => b.label === 'before:banners')).toBe(true);
  });

  it('リーチ演出・供託棒スキン: 検証（スキン不正・色違い拒否）と旧保存データへの新カテゴリ補完', async () => {
    const items = (await api('/api/admin/actionfx', { token: sup.token })).data.items as any[];
    expect(items.filter((f) => f.category === 'riichi')).toHaveLength(31);
    expect(items.filter((f) => f.category === 'stick')).toHaveLength(131);
    const gold = items.find((f) => f.id === 'fx_stick_gold');
    const bad = { ...gold, id: 'fx_stick_bad', stick: { ...gold.stick, pat: 'unknown' } };
    let r = await api('/api/admin/actionfx', { method: 'PUT', token: sup.token, body: { items: [...items, bad], reason: 'x' } });
    expect(r.status).toBe(400); expect(r.data.error.message).toContain('供託棒');
    const recolor = { ...gold, id: 'fx_stick_gold2', stick: { ...gold.stick, body: ['#ff0000', '#00ff00'] } };
    r = await api('/api/admin/actionfx', { method: 'PUT', token: sup.token, body: { items: [...items, recolor], reason: 'x' } });
    expect(r.status).toBe(400); expect(r.data.error.message).toContain('色違い');
    const ponWithSkin = items.map((f) => (f.id === 'fx_pon_flame' ? { ...f, stick: gold.stick } : f));
    expect((await api('/api/admin/actionfx', { method: 'PUT', token: sup.token, body: { items: ponWithSkin, reason: 'x' } })).status).toBe(400);
    // 旧バージョン（リーチ・供託棒なし）で保存された一覧でも、読み込み時にカタログから補われる
    const { withNewCategories, validateFx } = await import('../src/config/runtime.js');
    const old = items.filter((f) => f.category !== 'riichi' && f.category !== 'stick');
    const merged = withNewCategories(old);
    expect(merged.filter((f) => f.category === 'stick')).toHaveLength(131);
    expect(() => validateFx(merged)).not.toThrow();
    // 期間限定プールが無い旧保存データにも、限定演出が補われる（恒常分は重複追加しない）
    // 旧データ（pool 未指定）の供託棒は「供託棒ガチャ」のプールへ移る
    const legacy = items.map((f) => (f.category === 'stick' && f.pool === 'stick' && !f.id.includes('_sg_') ? (({ pool: _p, ...rest }) => rest)(f) : f));
    expect(withNewCategories(legacy).find((f) => f.id === 'fx_stick_gold')?.pool).toBe('stick');
    const noLimited = items.filter((f) => !f.pool || f.pool === 'stick');
    const m2 = withNewCategories(noLimited);
    expect(m2).toHaveLength(items.length);
    expect(m2.filter((f) => f.pool === 'shingeki')).toHaveLength(70);
    // 保存済みのガチャ一覧に新しい期間限定ガチャが補われる（既存ガチャは再追加しない）
    const { withNewBanners } = await import('../src/config/runtime.js');
    const { BANNERS } = await import('../src/config/catalog.js');
    const nb = withNewBanners(BANNERS.filter((b) => b.id !== 'shingeki' && b.id !== 'costume') as any);
    expect(nb.map((b) => b.id)).toContain('shingeki');
    expect(nb.map((b) => b.id)).not.toContain('costume');
    // 標準供託棒は削除できない
    expect((await api('/api/admin/actionfx', { method: 'PUT', token: sup.token, body: { items: items.filter((f) => f.id !== 'fx_stick_std'), reason: 'x' } })).status).toBe(400);
  });

  it('演出管理: 追加・編集・非公開・標準は削除不可・色違い拒否', async () => {
    const items = (await api('/api/admin/actionfx', { token: sup.token })).data.items as any[];
    const noStd = items.filter((f) => f.id !== 'fx_pon_std');
    expect((await api('/api/admin/actionfx', { method: 'PUT', token: sup.token, body: { items: noStd, reason: 'x' } })).status).toBe(400);
    const flame = items.find((f) => f.id === 'fx_pon_flame');
    const recolor = { ...flame, id: 'fx_pon_flame2', name: '青い炎', color: '#3366ff' };
    const r = await api('/api/admin/actionfx', { method: 'PUT', token: sup.token, body: { items: [...items, recolor], reason: 'x' } });
    expect(r.status).toBe(400); expect(r.data.error.message).toContain('色違い');
    const fresh = { ...flame, id: 'fx_pon_aurora', name: 'オーロラ', rarity: 'SSR', recipe: { ...flame.recipe, parts: [{ p: 'waves', c: '#7affc8' }, { p: 'mirror', c: '#c0ffee', at: 200 }], word: { ...flame.recipe.word, m: 'rise' } }, until: '2099-12-31' };
    const next = [...items.map((f) => (f.id === 'fx_pon_dragon' ? { ...f, published: false } : f.id === 'fx_pon_flame' ? { ...f, rarity: 'R' } : f)), fresh];
    expect((await api('/api/admin/actionfx', { method: 'PUT', token: sup.token, body: { items: next, reason: '新演出' } })).status).toBe(200);
    const cat = (await api('/api/catalog')).data;
    expect(cat.actionFx.items.find((f: { id: string }) => f.id === 'fx_pon_aurora')).toBeTruthy();
    const pool = cat.banners.find((b: { id: string }) => b.id === 'actionfx').items.map((x: { itemId: string }) => x.itemId);
    expect(pool).toContain('fx_pon_aurora'); expect(pool).not.toContain('fx_pon_dragon');
    // 全員へ配布（二重確認）
    expect((await api('/api/admin/grant-all', { token: sup.token, body: { kind: 'item', type: 'actionfx', itemId: 'fx_pon_aurora', reason: '記念' } })).status).toBe(400);
    const g = await api('/api/admin/grant-all', { token: sup.token, body: { kind: 'item', type: 'actionfx', itemId: 'fx_pon_aurora', reason: '記念', confirm: '全員に配布', password: 'password123' } });
    expect(g.status).toBe(200); expect(g.data.granted).toBeGreaterThan(1);
    expect((await api('/api/actionfx/equip', { token: u.token, body: { category: 'pon', itemId: 'fx_pon_aurora' } })).status).toBe(200);
    expect((await api('/api/admin/actionfx', { method: 'PUT', token: sup.token, body: { items, reason: '戻す' } })).status).toBe(200);
  });

  it('ゲーム設定: 検証・即時反映（初期CC・報酬・CPU範囲・メンテナンス）', async () => {
    const s = (await api('/api/admin/settings', { token: sup.token })).data.settings;
    expect((await api('/api/admin/settings', { method: 'PUT', token: sup.token, body: { settings: { ...s, cpu: { ...s.cpu, minLevel: 30 } }, reason: 'x' } })).status).toBe(400);
    const next = { ...s, initial: { cc: 5000, items: [{ type: 'actionfx', id: 'fx_pon_flame' }] }, rules: { ...s.rules, aka: false }, maintenance: { on: true, message: '点検中' } };
    expect((await api('/api/admin/settings', { method: 'PUT', token: sup.token, body: { settings: next, reason: '調整' } })).status).toBe(200);
    const n = await user('newbie');
    expect((await api('/api/me', { token: n.token })).data.cc).toBe(5000);
    expect((await api('/api/actionfx', { token: n.token })).data.owned).toContain('fx_pon_flame');
    const blocked = await api('/api/matches/cpu', { token: n.token, body: { players: 4 } });
    expect(blocked.status).toBe(503); expect(blocked.data.error.message).toBe('点検中');
    expect((await api('/api/catalog')).data.config.maintenance.on).toBe(true);
    expect((await api('/api/admin/settings', { method: 'PUT', token: sup.token, body: { settings: s, reason: '戻す' } })).status).toBe(200);
    const m = await api('/api/matches/cpu', { token: n.token, body: { players: 4 } });
    expect(m.status).toBe(200);
  });

  it('お知らせ・イベント（報酬は1回だけ）・バックアップ', async () => {
    const a = await api('/api/admin/announcements', { token: sup.token, body: { title: 'メンテ', body: '明日10時', kind: 'maintenance' } });
    expect((await api('/api/announcements')).data[0]).toMatchObject({ title: 'メンテ', kind: 'maintenance' });
    expect((await api(`/api/admin/announcements/${a.data.id}`, { method: 'PUT', token: sup.token, body: { title: 'メンテ延期', body: '明後日', kind: 'maintenance' } })).status).toBe(200);
    await api(`/api/admin/announcements/${a.data.id}/delete`, { token: sup.token, body: {} });
    expect((await api('/api/announcements')).data.some((x: { id: number }) => x.id === a.data.id)).toBe(false);
    const now = Date.now();
    const e = await api('/api/admin/events', { token: sup.token, body: { title: '冬祭り', body: '参加賞', startAt: new Date(now - 1000).toISOString(), endAt: new Date(now + 86400000).toISOString(), rewardCc: 100, rewardEvt: 20, rewardItem: 'actionfx:fx_chi_snow' } });
    expect(e.status).toBe(200);
    const before = await balance(app.db, u.account.id, 'CC');
    expect((await api(`/api/events/${e.data.id}/claim`, { token: u.token, body: {} })).status).toBe(200);
    expect((await api(`/api/events/${e.data.id}/claim`, { token: u.token, body: {} })).status).toBe(409);
    expect(await balance(app.db, u.account.id, 'CC')).toBe(before + 100);
    expect((await api('/api/events', { token: u.token })).data.events[0].claimed).toBe(true);
    const b = await api('/api/admin/backups', { token: sup.token, body: { label: 'test' } });
    expect(b.status).toBe(200);
    const snap = await api(`/api/admin/backups/${b.data.id}`, { token: sup.token });
    expect(snap.data.data.accounts.length).toBeGreaterThan(2);
    expect(JSON.stringify(snap.data.data)).not.toContain('password_hash');
  });
});

import { DB, tx } from './db/index.js';
import { CHARACTERS, COSMETICS, INITIAL_CHARACTERS } from './config/catalog.js';
import { CURRENT_SEASON, TIERS } from './config/progression.js';
import { settings } from './config/runtime.js';
import { MSG, err, hashPassword, newToken, randCode, randDigits, sha256, verifyPassword } from './util.js';
import { grantCC, grantItem, ownsItem } from './economy.js';

export interface Account { id: number; public_id: string; friend_code: string; display_name: string; role: string; status: string; created_at: number }

const SESSION_TTL = 30 * 24 * 3600_000;

export const DEFAULT_VISIBILITY = { stats: true, lastLogin: false, characters: true, costumes: true, history: false, bio: true, online: false };

function validateName(name: unknown): string {
  if (typeof name !== 'string') throw err(400, 'invalid_name', '名前を入力してください。');
  const n = name.trim();
  if (n.length < 1 || n.length > 16) throw err(400, 'invalid_name', '名前は1〜16文字で入力してください。');
  if (/[\u0000-\u001f<>]/.test(n)) throw err(400, 'invalid_name', '使用できない文字が含まれています。');
  return n;
}

export async function register(db: DB, nameIn: unknown, password: unknown): Promise<{ token: string; account: Account }> {
  const name = validateName(nameIn);
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) throw err(400, 'invalid_password', 'パスワードは8文字以上で入力してください。');
  return tx(db, async () => {
    const exists = await db.prepare('SELECT 1 FROM accounts WHERE display_name = ?').get(name);
    if (exists) throw err(409, 'name_taken', 'その名前は既に使われています。');
    const now = Date.now();
    let publicId = randDigits(9);
    while (await db.prepare('SELECT 1 FROM accounts WHERE public_id = ?').get(publicId)) publicId = randDigits(9);
    let code = randCode(8);
    while (await db.prepare('SELECT 1 FROM accounts WHERE friend_code = ?').get(code)) code = randCode(8);
    const r = await db.prepare('INSERT INTO accounts (public_id, friend_code, display_name, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
      .run(publicId, code, name, hashPassword(password), now, now);
    const id = Number(r.lastInsertRowid);
    await db.prepare('INSERT INTO profiles (account_id, main_character_id, main_costume_id, favorite_ids, title_id, frame_id, background_id, tile_skin_id, table_id, visibility, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, INITIAL_CHARACTERS[0], `${INITIAL_CHARACTERS[0]}_default`, JSON.stringify([INITIAL_CHARACTERS[0]]), 'title_newbie', 'frame_basic', 'bg_night', 'tile_classic', 'table_blue', JSON.stringify(DEFAULT_VISIBILITY), now);
    for (const c of INITIAL_CHARACTERS) await grantItem(db, id, 'character', c, 'initial');
    for (const c of COSMETICS.filter((x) => x.initial)) await grantItem(db, id, c.type, c.id, 'initial');
    const init = settings().initial;
    for (const it of init.items) await grantItem(db, id, it.type, it.id, 'initial');
    await grantCC(db, id, init.cc, 'initial_grant', 'initial', `initial:${id}`);
    const { password_hash: _ph, ...account } = await db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as unknown as Account & { password_hash?: string };
    return { token: await createSession(db, id), account: account as Account };
  });
}

export async function login(db: DB, nameIn: unknown, password: unknown) {
  const name = validateName(nameIn);
  const row = await db.prepare('SELECT * FROM accounts WHERE display_name = ?').get(name) as (Account & { password_hash: string }) | undefined;
  if (!row || typeof password !== 'string' || !verifyPassword(password, row.password_hash)) throw err(401, 'bad_credentials', '名前またはパスワードが違います。');
  if (row.status !== 'active') throw err(403, 'suspended', 'このアカウントは利用が制限されています。');
  await db.prepare('UPDATE accounts SET last_login_at = ? WHERE id = ?').run(Date.now(), row.id);
  const { password_hash: _ph, ...account } = row;
  return { token: await createSession(db, row.id), account };
}

async function createSession(db: DB, accountId: number): Promise<string> {
  const token = newToken();
  const now = Date.now();
  await db.prepare('INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(sha256(token), accountId, now, now + SESSION_TTL);
  return token;
}

export async function logout(db: DB, token: string) {
  sessionCache.delete(sha256(token));
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

/**
 * セッション照合のメモリキャッシュ（サーバーは単一インスタンス: Node 1プロセス / Durable Object 1個）。
 * DB 往復を省くため 60 秒保持。ログアウト・名前/権限/状態変更時は invalidateAccount で即時破棄する。
 */
const SESSION_CACHE_MS = 60_000;
const sessionCache = new Map<string, { account: Account; until: number; expires: number }>();
export function invalidateAccount(accountId: number) { for (const [k, v] of sessionCache) if (v.account.id === accountId) sessionCache.delete(k); }

export async function accountByToken(db: DB, token: string | undefined | null): Promise<Account | null> {
  if (!token) return null;
  const key = sha256(token);
  const now = Date.now();
  const hit = sessionCache.get(key);
  if (hit && hit.until > now && hit.expires > now) return { ...hit.account };
  sessionCache.delete(key);
  const row = await db.prepare('SELECT a.*, s.expires_at AS session_expires FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND s.expires_at > ?').get(key, now) as (Account & { password_hash?: string; session_expires?: number }) | undefined;
  if (!row || row.status !== 'active') return null;
  const expires = Number(row.session_expires);
  delete row.password_hash; delete row.session_expires;
  if (sessionCache.size > 5000) sessionCache.clear();
  sessionCache.set(key, { account: { ...row }, until: now + SESSION_CACHE_MS, expires });
  return row;
}

export async function accountByPublicId(db: DB, publicId: string): Promise<Account | null> {
  return (await db.prepare('SELECT id, public_id, friend_code, display_name, role, status, created_at FROM accounts WHERE public_id = ?').get(publicId) as unknown as Account) ?? null;
}

export interface Profile {
  main_character_id: string; main_costume_id: string; favorite_ids: string[]; support_ids: string[];
  title_id: string; frame_id: string; background_id: string; tile_skin_id: string; table_id: string;
  bio: string; visibility: typeof DEFAULT_VISIBILITY; dm_policy: 'friends' | 'all' | 'none'; settings: Record<string, unknown>;
}

export async function getProfile(db: DB, accountId: number): Promise<Profile> {
  const r = await db.prepare('SELECT * FROM profiles WHERE account_id = ?').get(accountId) as Record<string, string>;
  return {
    ...(r as unknown as Profile),
    favorite_ids: JSON.parse(r.favorite_ids), support_ids: JSON.parse(r.support_ids),
    visibility: { ...DEFAULT_VISIBILITY, ...JSON.parse(r.visibility) }, settings: JSON.parse(r.settings),
  };
}

/** プロフィール更新（所持していない装飾は設定不可） */
export async function updateProfile(db: DB, accountId: number, body: Record<string, unknown>) {
  const p = await getProfile(db, accountId);
  const own = async (type: string, id: unknown) => typeof id === 'string' && (await ownsItem(db, accountId, type, id));
  if (body.main_character_id !== undefined) {
    if (!await own('character', body.main_character_id)) throw err(400, 'not_owned', '所持していないキャラクターです。');
    p.main_character_id = body.main_character_id as string;
    p.main_costume_id = `${p.main_character_id}_default`;
  }
  if (body.main_costume_id !== undefined) {
    const id = body.main_costume_id as string;
    const isDefault = id === `${p.main_character_id}_default`;
    if (!isDefault && !await own('costume', id)) throw err(400, 'not_owned', '所持していない衣装です。');
    if (!id.startsWith(p.main_character_id + '_')) throw err(400, 'invalid', '衣装がキャラクターと一致しません。');
    p.main_costume_id = id;
  }
  for (const [key, max] of [['favorite_ids', 3], ['support_ids', 2]] as const) {
    const v = body[key];
    if (v === undefined) continue;
    if (!Array.isArray(v) || v.length > max || !(await Promise.all(v.map((x) => own('character', x)))).every(Boolean)) throw err(400, 'invalid', `${key === 'favorite_ids' ? 'お気に入り' : 'サポート'}は所持キャラクターから最大${max}人です。`);
    p[key] = [...new Set(v as string[])];
  }
  const cos: [keyof Profile, string][] = [['title_id', 'title'], ['frame_id', 'frame'], ['background_id', 'background'], ['tile_skin_id', 'tileSkin'], ['table_id', 'table']];
  for (const [key, type] of cos) {
    if (body[key] === undefined) continue;
    if (!await own(type, body[key])) throw err(400, 'not_owned', '所持していないアイテムです。');
    (p as unknown as Record<string, unknown>)[key] = body[key];
  }
  if (body.bio !== undefined) {
    if (typeof body.bio !== 'string' || body.bio.length > 200) throw err(400, 'invalid', '自己紹介は200文字以内です。');
    p.bio = body.bio;
  }
  if (body.visibility !== undefined && typeof body.visibility === 'object') {
    for (const k of Object.keys(DEFAULT_VISIBILITY) as (keyof typeof DEFAULT_VISIBILITY)[]) {
      const v = (body.visibility as Record<string, unknown>)[k];
      if (typeof v === 'boolean') p.visibility[k] = v;
    }
  }
  if (body.dm_policy !== undefined) {
    if (!['friends', 'all', 'none'].includes(body.dm_policy as string)) throw err(400, 'invalid', MSG.invalid);
    p.dm_policy = body.dm_policy as Profile['dm_policy'];
  }
  if (body.settings !== undefined && typeof body.settings === 'object' && JSON.stringify(body.settings).length < 2000) p.settings = body.settings as Record<string, unknown>;
  if (body.display_name !== undefined) {
    const name = validateName(body.display_name);
    const ex = await db.prepare('SELECT id FROM accounts WHERE display_name = ? AND id != ?').get(name, accountId);
    if (ex) throw err(409, 'name_taken', 'その名前は既に使われています。');
    await db.prepare('UPDATE accounts SET display_name = ? WHERE id = ?').run(name, accountId);
    invalidateAccount(accountId);
  }
  await db.prepare(`UPDATE profiles SET main_character_id=?, main_costume_id=?, favorite_ids=?, support_ids=?, title_id=?, frame_id=?, background_id=?, tile_skin_id=?, table_id=?, bio=?, visibility=?, dm_policy=?, settings=?, updated_at=? WHERE account_id=?`)
    .run(p.main_character_id, p.main_costume_id, JSON.stringify(p.favorite_ids), JSON.stringify(p.support_ids), p.title_id, p.frame_id, p.background_id, p.tile_skin_id, p.table_id, p.bio, JSON.stringify(p.visibility), p.dm_policy, JSON.stringify(p.settings), Date.now(), accountId);
  return await getProfile(db, accountId);
}

export async function rankInfo(db: DB, accountId: number) {
  const out: Record<string, { tier: number; tierName: string; points: number; promoteAt: number | null; peak: string; games: number }> = {};
  const rows = await db.prepare('SELECT * FROM rank_profiles WHERE account_id = ? AND season_id = ? AND players IN (3, 4)').all(accountId, CURRENT_SEASON) as { players: number; tier: number; points: number; peak_tier: number; games: number }[];
  for (const players of [4, 3]) {
    const r = rows.find((x) => Number(x.players) === players);
    const tier = r?.tier ?? 0;
    out[players] = { tier, tierName: TIERS[tier].name, points: r?.points ?? 0, promoteAt: Number.isFinite(TIERS[tier].promoteAt) ? TIERS[tier].promoteAt : null, peak: TIERS[r?.peak_tier ?? 0].name, games: r?.games ?? 0 };
  }
  return out;
}

/** 他プレイヤー向け公開プロフィール（公開設定を反映） */
export async function publicProfile(db: DB, target: Account, viewerId: number | null) {
  const p = await getProfile(db, target.id);
  const v = p.visibility;
  const isSelf = viewerId === target.id;
  const res: Record<string, unknown> = {
    publicId: target.public_id, name: target.display_name, mainCharacterId: p.main_character_id, mainCostumeId: p.main_costume_id,
    favoriteIds: p.favorite_ids, supportIds: p.support_ids, titleId: p.title_id, frameId: p.frame_id, backgroundId: p.background_id,
    ranks: await rankInfo(db, target.id), createdAt: target.created_at,
  };
  if (v.bio || isSelf) res.bio = p.bio;
  if (v.stats || isSelf) {
    res.stats = await db.prepare('SELECT COUNT(*) AS games, AVG(rank) AS "avgRank" FROM match_players WHERE account_id = ? AND rank IS NOT NULL').get(target.id);
  }
  if (v.characters || isSelf) res.characters = (await db.prepare("SELECT item_id FROM inventory WHERE account_id = ? AND item_type = 'character'").all(target.id) as { item_id: string }[]).map((x) => x.item_id);
  if (v.lastLogin || isSelf) res.lastLoginAt = (await db.prepare('SELECT last_login_at FROM accounts WHERE id = ?').get(target.id) as { last_login_at: number }).last_login_at;
  return res;
}

export function characterExists(id: string) { return CHARACTERS.some((c) => c.id === id); }

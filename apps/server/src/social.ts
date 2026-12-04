import { DB, tx } from './db/index.js';
import { STAMPS, PHRASES } from './config/catalog.js';
import { FRIEND_LIMIT } from './config/progression.js';
import { Account, accountByPublicId, getProfile } from './accounts.js';
import { MSG, RateLimiter, err, moderateText } from './util.js';
import { ownsItem } from './economy.js';

export type Notifier = (accountId: number, payload: unknown) => void;
let notifier: Notifier = () => {};
export function setNotifier(n: Notifier) { notifier = n; }

export async function notify(db: DB, accountId: number, type: string, payload: Record<string, unknown>) {
  const r = await db.prepare('INSERT INTO notifications (account_id, type, payload, created_at) VALUES (?,?,?,?) RETURNING id').run(accountId, type, JSON.stringify(payload), Date.now());
  notifier(accountId, { t: 'notification', id: Number(r.lastInsertRowid), type, payload });
}

export async function notifications(db: DB, accountId: number) {
  return (await db.prepare('SELECT id, type, payload, read_at, created_at FROM notifications WHERE account_id = ? ORDER BY id DESC LIMIT 100').all(accountId) as { payload: string }[])
    .map((n) => ({ ...n, payload: JSON.parse(n.payload) }));
}
export async function unreadCount(db: DB, accountId: number) {
  return (await db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE account_id = ? AND read_at IS NULL').get(accountId) as { c: number }).c;
}
export async function markRead(db: DB, accountId: number, ids?: number[]) {
  if (ids?.length) for (const id of ids) await db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND account_id = ?').run(Date.now(), id, accountId);
  else await db.prepare('UPDATE notifications SET read_at = ? WHERE account_id = ? AND read_at IS NULL').run(Date.now(), accountId);
}

export const isBlocked = async (db: DB, a: number, b: number) =>
  !!await db.prepare('SELECT 1 FROM blocks WHERE (account_id = ? AND blocked_account_id = ?) OR (account_id = ? AND blocked_account_id = ?)').get(a, b, b, a);
export const areFriends = async (db: DB, a: number, b: number) => !!await db.prepare('SELECT 1 FROM friendships WHERE account_id = ? AND friend_account_id = ?').get(a, b);

async function findTarget(db: DB, body: { publicId?: string; friendCode?: string }): Promise<Account> {
  let t: Account | null = null;
  if (body.publicId) t = await accountByPublicId(db, String(body.publicId));
  else if (body.friendCode) t = (await db.prepare('SELECT id, public_id, friend_code, display_name, role, status, created_at FROM accounts WHERE friend_code = ?').get(String(body.friendCode).toUpperCase()) as unknown as Account) ?? null;
  if (!t) throw err(404, 'not_found', 'プレイヤーが見つかりません。');
  return t;
}

export async function searchPlayers(db: DB, me: number, q: string) {
  const s = String(q ?? '').trim();
  if (!s) return [];
  const rows = await db.prepare("SELECT id, public_id, display_name FROM accounts WHERE status = 'active' AND (public_id = ? OR friend_code = ? OR display_name ILIKE ?) LIMIT 20")
    .all(s, s.toUpperCase(), `%${s.replace(/[%_]/g, '')}%`) as { id: number; public_id: string; display_name: string }[];
  const out = [];
  for (const r of rows) {
    if (r.id === me || (await isBlocked(db, me, r.id))) continue;
    out.push({ publicId: r.public_id, name: r.display_name, mainCharacterId: (await getProfile(db, r.id)).main_character_id });
  }
  return out;
}

const friendCount = async (db: DB, id: number) => (await db.prepare('SELECT COUNT(*) AS c FROM friendships WHERE account_id = ?').get(id) as { c: number }).c;

export async function sendFriendRequest(db: DB, me: Account, body: { publicId?: string; friendCode?: string }) {
  const t = await findTarget(db, body);
  if (t.id === me.id) throw err(400, 'self', '自分自身には申請できません。');
  if (await isBlocked(db, me.id, t.id)) throw err(404, 'not_found', 'プレイヤーが見つかりません。');
  if (await areFriends(db, me.id, t.id)) throw err(409, 'already', 'すでにフレンドです。');
  if ((await friendCount(db, me.id)) >= FRIEND_LIMIT || (await friendCount(db, t.id)) >= FRIEND_LIMIT) throw err(400, 'limit', `フレンドは最大${FRIEND_LIMIT}人です。`);
  return tx(db, async () => {
    // 相手から申請が来ていれば承認扱い
    const reverse = await db.prepare("SELECT id FROM friend_requests WHERE sender_id = ? AND receiver_id = ? AND status = 'pending'").get(t.id, me.id) as { id: number } | undefined;
    if (reverse) { await acceptFriendRequest(db, me.id, reverse.id); return { status: 'accepted' }; }
    if (await db.prepare("SELECT 1 FROM friend_requests WHERE sender_id = ? AND receiver_id = ? AND status = 'pending'").get(me.id, t.id)) throw err(409, 'duplicate', '申請済みです。');
    const r = await db.prepare('INSERT INTO friend_requests (sender_id, receiver_id, created_at) VALUES (?,?,?) RETURNING id').run(me.id, t.id, Date.now());
    await notify(db, t.id, 'friend_request', { requestId: Number(r.lastInsertRowid), from: me.public_id, name: me.display_name });
    return { status: 'pending' };
  });
}

export async function acceptFriendRequest(db: DB, me: number, requestId: number) {
  return tx(db, async () => {
    const r = await db.prepare("SELECT * FROM friend_requests WHERE id = ? AND receiver_id = ? AND status = 'pending'").get(requestId, me) as { sender_id: number } | undefined;
    if (!r) throw err(404, 'not_found', MSG.notFound);
    if ((await friendCount(db, me)) >= FRIEND_LIMIT) throw err(400, 'limit', `フレンドは最大${FRIEND_LIMIT}人です。`);
    await db.prepare("UPDATE friend_requests SET status = 'accepted' WHERE id = ?").run(requestId);
    const now = Date.now();
    await db.prepare('INSERT OR IGNORE INTO friendships VALUES (?,?,?)').run(me, r.sender_id, now);
    await db.prepare('INSERT OR IGNORE INTO friendships VALUES (?,?,?)').run(r.sender_id, me, now);
    const meAcc = await db.prepare('SELECT public_id, display_name FROM accounts WHERE id = ?').get(me) as { public_id: string; display_name: string };
    await notify(db, r.sender_id, 'friend_accepted', { from: meAcc.public_id, name: meAcc.display_name });
  });
}

export async function rejectFriendRequest(db: DB, me: number, requestId: number) {
  const r = await db.prepare("UPDATE friend_requests SET status = 'rejected' WHERE id = ? AND receiver_id = ? AND status = 'pending'").run(requestId, me);
  if (!Number(r.changes)) throw err(404, 'not_found', MSG.notFound);
}

export async function removeFriend(db: DB, me: number, publicId: string) {
  const t = await accountByPublicId(db, publicId);
  if (!t) throw err(404, 'not_found', MSG.notFound);
  await db.prepare('DELETE FROM friendships WHERE (account_id = ? AND friend_account_id = ?) OR (account_id = ? AND friend_account_id = ?)').run(me, t.id, t.id, me);
}

export async function friendList(db: DB, me: number, online: (id: number) => string) {
  const rows = (await db.prepare('SELECT a.id, a.public_id, a.display_name FROM friendships f JOIN accounts a ON a.id = f.friend_account_id WHERE f.account_id = ? ORDER BY a.display_name').all(me)) as { id: number; public_id: string; display_name: string }[];
  const friends = [];
  for (const f of rows) {
    const p = await getProfile(db, f.id);
    friends.push({ publicId: f.public_id, name: f.display_name, mainCharacterId: p.main_character_id, status: p.visibility.online ? online(f.id) : '非公開' });
  }
  const incoming = await db.prepare("SELECT r.id, a.public_id, a.display_name AS name, r.created_at FROM friend_requests r JOIN accounts a ON a.id = r.sender_id WHERE r.receiver_id = ? AND r.status = 'pending'").all(me);
  const outgoing = await db.prepare("SELECT r.id, a.public_id, a.display_name AS name, r.created_at FROM friend_requests r JOIN accounts a ON a.id = r.receiver_id WHERE r.sender_id = ? AND r.status = 'pending'").all(me);
  return { friends, incoming, outgoing, limit: FRIEND_LIMIT };
}

export async function block(db: DB, me: number, publicId: string) {
  const t = await accountByPublicId(db, publicId);
  if (!t || t.id === me) throw err(404, 'not_found', MSG.notFound);
  await tx(db, async () => {
    await db.prepare('INSERT OR IGNORE INTO blocks VALUES (?,?,?)').run(me, t.id, Date.now());
    await removeFriend(db, me, publicId);
    await db.prepare("UPDATE friend_requests SET status = 'rejected' WHERE ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)) AND status = 'pending'").run(me, t.id, t.id, me);
  });
}
export async function unblock(db: DB, me: number, publicId: string) {
  const t = await accountByPublicId(db, publicId);
  if (t) await db.prepare('DELETE FROM blocks WHERE account_id = ? AND blocked_account_id = ?').run(me, t.id);
}
export async function blockList(db: DB, me: number) {
  return await db.prepare('SELECT a.public_id AS "publicId", a.display_name AS name FROM blocks b JOIN accounts a ON a.id = b.blocked_account_id WHERE b.account_id = ?').all(me);
}

export async function report(db: DB, me: number, publicId: string, reason: string, evidence?: string) {
  const t = await accountByPublicId(db, publicId);
  if (!t) throw err(404, 'not_found', MSG.notFound);
  if (!reason || String(reason).length > 500) throw err(400, 'invalid', '通報理由を入力してください（500文字以内）。');
  await db.prepare('INSERT INTO reports (reporter_id, target_id, reason, evidence_reference, created_at) VALUES (?,?,?,?,?)').run(me, t.id, String(reason), evidence ? String(evidence).slice(0, 200) : null, Date.now());
}

const chatLimiter = new RateLimiter(5, 0.5);
export const convId = (a: number, b: number) => `dm:${Math.min(a, b)}:${Math.max(a, b)}`;

/** 個別チャット送信（DM受信設定・ブロック・連投制限・NG対策） */
export async function sendMessage(db: DB, me: Account, publicId: string, body: { text?: string; stampId?: string; phraseId?: string }) {
  const t = await accountByPublicId(db, publicId);
  if (!t || t.id === me.id || await isBlocked(db, me.id, t.id)) throw err(404, 'not_found', 'プレイヤーが見つかりません。');
  const policy = (await getProfile(db, t.id)).dm_policy;
  const friends = await areFriends(db, me.id, t.id);
  if (policy === 'none' || (policy === 'friends' && !friends)) throw err(403, 'dm_closed', 'このプレイヤーはメッセージを受け付けていません。');
  if (!chatLimiter.take(`dm:${me.id}`)) throw err(429, 'rate', MSG.rate);
  const msg = await buildChatContent(db, me.id, body);
  const r = await db.prepare('INSERT INTO messages (conversation_id, sender_id, message_type, content, created_at, moderation_status) VALUES (?,?,?,?,?,?) RETURNING id')
    .run(convId(me.id, t.id), me.id, msg.type, msg.content, Date.now(), msg.flagged ? 'masked' : 'ok');
  await notify(db, t.id, 'message', { from: me.public_id, name: me.display_name, messageId: Number(r.lastInsertRowid) });
  return { id: Number(r.lastInsertRowid), personalInfoWarning: msg.personalInfo };
}

export async function buildChatContent(db: DB, accountId: number, body: { text?: string; stampId?: string; phraseId?: string }) {
  if (body.stampId) {
    const s = STAMPS.find((x) => x.id === body.stampId);
    if (!s || !await ownsItem(db, accountId, 'stampSet', s.setId)) throw err(400, 'invalid', '所持していないスタンプです。');
    return { type: 'stamp', content: s.id, flagged: false, personalInfo: false };
  }
  if (body.phraseId) {
    const p = PHRASES.find((x) => x.id === body.phraseId);
    if (!p) throw err(400, 'invalid', MSG.invalid);
    return { type: 'phrase', content: p.id, flagged: false, personalInfo: false };
  }
  const text = String(body.text ?? '').trim();
  if (!text) throw err(400, 'invalid', 'メッセージを入力してください。');
  const m = moderateText(text);
  return { type: 'text', content: m.text, flagged: m.flagged, personalInfo: m.personalInfo };
}

export async function conversation(db: DB, me: number, publicId: string) {
  const t = await accountByPublicId(db, publicId);
  if (!t) throw err(404, 'not_found', MSG.notFound);
  if (await isBlocked(db, me, t.id)) return [];
  const cid = convId(me, t.id);
  await db.prepare('UPDATE messages SET read_at = ? WHERE conversation_id = ? AND sender_id = ? AND read_at IS NULL').run(Date.now(), cid, t.id);
  return (await db.prepare('SELECT id, sender_id, message_type, content, created_at FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 100').all(cid) as { sender_id: number }[])
    .reverse().map((m) => ({ ...m, mine: m.sender_id === me, sender_id: undefined }));
}

export async function conversations(db: DB, me: number) {
  const rows = await db.prepare("SELECT conversation_id, MAX(id) AS last_id FROM messages WHERE conversation_id LIKE ? OR conversation_id LIKE ? GROUP BY conversation_id ORDER BY last_id DESC")
    .all(`dm:${me}:%`, `dm:%:${me}`) as { conversation_id: string; last_id: number }[];
  const out = [];
  for (const r of rows) {
    const [, a, b] = r.conversation_id.split(':').map(Number);
    const other = a === me ? b : a;
    if (other !== me && (await isBlocked(db, me, other))) continue;
    const acc = await db.prepare('SELECT public_id, display_name FROM accounts WHERE id = ?').get(other) as { public_id: string; display_name: string };
    const last = await db.prepare('SELECT message_type, content, created_at FROM messages WHERE id = ?').get(r.last_id);
    const unread = (await db.prepare('SELECT COUNT(*) AS c FROM messages WHERE conversation_id = ? AND sender_id = ? AND read_at IS NULL').get(r.conversation_id, other) as { c: number }).c;
    out.push({ publicId: acc.public_id, name: acc.display_name, last, unread });
  }
  return out;
}

import { IncomingMessage, ServerResponse, createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { LEVEL_NAMES, PERSONALITIES, analyzeRecord } from '@mc/ai';
import { DB } from './db/index.js';
import * as acc from './accounts.js';
import * as eco from './economy.js';
import * as social from './social.js';
import { BANNERS, CHARACTERS, COSMETICS, COSTUMES, PHRASES, STAMPS, CHARACTER_PRICE, COSTUME_PRICE, EXCHANGE_COST, validateCatalog } from './config/catalog.js';
import { CURRENT_SEASON, MISSIONS, TIERS } from './config/progression.js';
import { LESSON_IDS } from './config/learn.js';
import { MatchManager } from './match/manager.js';
import { ApiError, MSG, RateLimiter, err } from './util.js';

type Ctx = { req: IncomingMessage; body: Record<string, unknown>; query: URLSearchParams; params: string[]; token: string | null; me: acc.Account | null };
type Handler = (c: Ctx) => unknown;

export interface AppOptions { db: DB; staticDir?: string; adminNames?: string[] }

export function createApp(opts: AppOptions) {
  validateCatalog();
  const { db } = opts;
  const mm = new MatchManager(db);
  social.setNotifier((id, payload) => mm.push(id, payload));
  const routes: { method: string; re: RegExp; auth: boolean; h: Handler }[] = [];
  const route = (method: string, path: string, auth: boolean, h: Handler) =>
    routes.push({ method, re: new RegExp('^' + path.replace(/:[a-zA-Z]+/g, '([^/]+)') + '$'), auth, h });
  const need = (c: Ctx) => c.me!;
  const str = (v: unknown, name = '値') => { if (typeof v !== 'string' || !v) throw err(400, 'invalid', `${name}が不正です。`); return v; };
  const adminOnly = (c: Ctx) => { if (c.me?.role !== 'admin') throw err(403, 'forbidden', MSG.invalid); return c.me; };
  const audit = (actor: number, action: string, target: number | null, detail: unknown) =>
    db.prepare('INSERT INTO audit_log (actor_id, action, target_id, detail, created_at) VALUES (?,?,?,?,?)').run(actor, action, target, JSON.stringify(detail), Date.now());

  // ---- 認証 ----
  route('POST', '/api/auth/register', false, (c) => {
    const r = acc.register(db, c.body.name, c.body.password);
    if (opts.adminNames?.includes(r.account.display_name)) { db.prepare("UPDATE accounts SET role = 'admin' WHERE id = ?").run(r.account.id); r.account.role = 'admin'; }
    return r;
  });
  route('POST', '/api/auth/login', false, (c) => acc.login(db, c.body.name, c.body.password));
  route('POST', '/api/auth/logout', true, (c) => { acc.logout(db, c.token!); return { ok: true }; });

  // ---- 自分 ----
  route('GET', '/api/me', true, (c) => {
    const me = need(c);
    return {
      account: me, profile: acc.getProfile(db, me.id), cc: eco.balance(db, me.id), ep: eco.balance(db, me.id, 'EP'),
      ranks: acc.rankInfo(db, me.id), unread: social.unreadCount(db, me.id), loginBonus: eco.loginBonusStatus(db, me.id),
      activeMatch: mm.activeMatchOf(me.id),
    };
  });
  route('PATCH', '/api/me/profile', true, (c) => acc.updateProfile(db, need(c).id, c.body));
  route('GET', '/api/inventory', true, (c) => ({ items: eco.inventory(db, need(c).id), cc: eco.balance(db, need(c).id), ep: eco.balance(db, need(c).id, 'EP') }));
  route('GET', '/api/wallet/history', true, (c) => eco.history(db, need(c).id));

  // ---- カタログ ----
  route('GET', '/api/catalog', false, () => ({
    characters: CHARACTERS, costumes: COSTUMES, cosmetics: COSMETICS, stamps: STAMPS, phrases: PHRASES,
    prices: { character: CHARACTER_PRICE, costume: COSTUME_PRICE, exchange: EXCHANGE_COST },
    banners: BANNERS.map((b) => ({ ...b, items: eco.bannerRates(b) })), missions: MISSIONS,
    tiers: TIERS.map((t) => ({ name: t.name, promoteAt: Number.isFinite(t.promoteAt) ? t.promoteAt : null })), season: CURRENT_SEASON,
    cpu: { levels: LEVEL_NAMES, personalities: Object.values(PERSONALITIES).map((p) => ({ id: p.id, name: p.name, description: p.description })) },
    lessons: LESSON_IDS,
  }));

  // ---- 経済 ----
  route('POST', '/api/gacha/pull', true, (c) => {
    const r = eco.gachaPull(db, need(c).id, str(c.body.bannerId, 'バナー'), c.body.count === 10 ? 10 : 1, { free: c.body.free === true, key: typeof c.body.idempotencyKey === 'string' ? c.body.idempotencyKey : undefined });
    return { ...r, cc: eco.balance(db, need(c).id), ep: eco.balance(db, need(c).id, 'EP') };
  });
  route('GET', '/api/gacha/state', true, (c) => eco.gachaState(db, need(c).id));
  route('POST', '/api/shop/buy', true, (c) => eco.shopBuy(db, need(c).id, str(c.body.itemType), str(c.body.itemId), typeof c.body.idempotencyKey === 'string' ? c.body.idempotencyKey : undefined));
  route('POST', '/api/exchange', true, (c) => eco.exchangeCharacter(db, need(c).id, str(c.body.characterId)));
  route('POST', '/api/login-bonus/claim', true, (c) => eco.claimLoginBonus(db, need(c).id));
  route('GET', '/api/missions', true, (c) => eco.missionList(db, need(c).id));
  route('POST', '/api/missions/:id/claim', true, (c) => eco.claimMission(db, need(c).id, c.params[0]));

  // ---- プレイヤー・交流 ----
  route('GET', '/api/players/search', true, (c) => social.searchPlayers(db, need(c).id, c.query.get('q') ?? ''));
  route('GET', '/api/players/:id', true, (c) => {
    const t = acc.accountByPublicId(db, c.params[0]);
    if (!t || social.isBlocked(db, need(c).id, t.id)) throw err(404, 'not_found', 'プレイヤーが見つかりません。');
    const p = acc.publicProfile(db, t, need(c).id);
    const prof = acc.getProfile(db, t.id);
    return { ...p, isFriend: social.areFriends(db, need(c).id, t.id), status: prof.visibility.online ? mm.onlineStatus(t.id) : '非公開', acceptsDm: prof.dm_policy === 'all' || (prof.dm_policy === 'friends' && social.areFriends(db, need(c).id, t.id)) };
  });
  route('GET', '/api/friends', true, (c) => social.friendList(db, need(c).id, (id) => mm.onlineStatus(id)));
  route('POST', '/api/friends/request', true, (c) => social.sendFriendRequest(db, need(c), c.body as { publicId?: string; friendCode?: string }));
  route('POST', '/api/friends/requests/:id/accept', true, (c) => { social.acceptFriendRequest(db, need(c).id, Number(c.params[0])); return { ok: true }; });
  route('POST', '/api/friends/requests/:id/reject', true, (c) => { social.rejectFriendRequest(db, need(c).id, Number(c.params[0])); return { ok: true }; });
  route('DELETE', '/api/friends/:id', true, (c) => { social.removeFriend(db, need(c).id, c.params[0]); return { ok: true }; });
  route('GET', '/api/blocks', true, (c) => social.blockList(db, need(c).id));
  route('POST', '/api/blocks', true, (c) => { social.block(db, need(c).id, str(c.body.publicId)); return { ok: true }; });
  route('DELETE', '/api/blocks/:id', true, (c) => { social.unblock(db, need(c).id, c.params[0]); return { ok: true }; });
  route('POST', '/api/reports', true, (c) => { social.report(db, need(c).id, str(c.body.publicId), String(c.body.reason ?? ''), c.body.evidence as string); return { ok: true }; });
  route('GET', '/api/conversations', true, (c) => social.conversations(db, need(c).id));
  route('GET', '/api/messages/:id', true, (c) => social.conversation(db, need(c).id, c.params[0]));
  route('POST', '/api/messages/:id', true, (c) => social.sendMessage(db, need(c), c.params[0], c.body as Record<string, string>));
  route('GET', '/api/notifications', true, (c) => social.notifications(db, need(c).id));
  route('POST', '/api/notifications/read', true, (c) => { social.markRead(db, need(c).id, Array.isArray(c.body.ids) ? (c.body.ids as number[]) : undefined); return { ok: true }; });
  route('GET', '/api/announcements', false, () => db.prepare('SELECT * FROM announcements ORDER BY id DESC LIMIT 20').all());

  // ---- 対局 ----
  route('POST', '/api/matches/cpu', true, (c) => ({ matchId: mm.createCpuMatch(need(c), c.body).id }));
  route('POST', '/api/queue/join', true, (c) => mm.joinQueue(need(c), c.body.players === 3 ? 3 : 4, c.body.length === 'tonpuu' ? 'tonpuu' : 'hanchan'));
  route('POST', '/api/queue/leave', true, (c) => { mm.leaveQueue(need(c).id); return { ok: true }; });
  route('POST', '/api/rooms', true, (c) => mm.createFriendRoom(need(c), c.body));
  route('POST', '/api/rooms/:code/join', true, (c) => mm.joinFriendRoom(need(c), c.params[0], c.body.password as string | undefined));
  route('POST', '/api/rooms/:code/leave', true, (c) => { mm.leaveFriendRoom(need(c), c.params[0]); return { ok: true }; });
  route('POST', '/api/rooms/:code/cpu', true, (c) => mm.setRoomCpu(need(c), c.params[0], Number(c.body.seat), c.body.cpu === null ? null : c.body.cpu));
  route('POST', '/api/rooms/:code/start', true, (c) => mm.startFriendRoom(need(c), c.params[0], c.body.fillCpu !== false));
  route('POST', '/api/rooms/:code/chat', true, (c) => { mm.roomChat(need(c), c.params[0], social.buildChatContent(db, need(c).id, c.body as Record<string, string>)); return { ok: true }; });
  route('POST', '/api/rooms/:code/invite', true, (c) => {
    const t = acc.accountByPublicId(db, str(c.body.publicId));
    if (!t || !social.areFriends(db, need(c).id, t.id)) throw err(400, 'invalid', 'フレンドのみ招待できます。');
    mm.invite(need(c), c.params[0], t.id); return { ok: true };
  });
  route('GET', '/api/rooms', true, () => [...mm.friendRooms.values()].filter((r) => !r.matchId && !r.password).slice(0, 50).map((r) => mm.roomPublic(r)));
  route('GET', '/api/rooms/:code', true, (c) => { const r = mm.friendRooms.get(c.params[0].toUpperCase()); if (!r) throw err(404, 'room_not_found', MSG.room); return mm.roomPublic(r); });

  route('GET', '/api/matches', true, (c) => {
    const rows = db.prepare(`SELECT m.id, m.mode, m.players, m.length, m.started_at, m.ended_at, mp.seat, mp.rank, mp.final_points, mp.final_score FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.account_id = ? AND m.status = 'finished' ORDER BY m.started_at DESC LIMIT 50`).all(need(c).id) as { id: string }[];
    return rows.map((r) => ({ ...r, players: db.prepare('SELECT seat, display_name, character_id, rank, final_points, final_score, cpu_config FROM match_players WHERE match_id = ? ORDER BY seat').all(r.id) }));
  });
  const participantReplay = (c: Ctx) => {
    const me = need(c);
    const seatRow = db.prepare('SELECT seat FROM match_players WHERE match_id = ? AND account_id = ?').get(c.params[0], me.id) as { seat: number } | undefined;
    if (!seatRow && me.role !== 'admin') throw err(404, 'not_found', MSG.notFound);
    const r = db.prepare('SELECT event_data, verified FROM replays WHERE match_id = ?').get(c.params[0]) as { event_data: string; verified: number } | undefined;
    if (!r) throw err(404, 'not_found', MSG.notFound);
    return { rec: JSON.parse(r.event_data), verified: !!r.verified, seat: seatRow?.seat ?? 0 };
  };
  route('GET', '/api/replays/:id', true, (c) => {
    const { rec, verified, seat } = participantReplay(c);
    const m = db.prepare('SELECT mode FROM matches WHERE id = ?').get(c.params[0]) as { mode: string };
    const players = db.prepare('SELECT seat, display_name, character_id, rank, final_points, final_score, cpu_config FROM match_players WHERE match_id = ? ORDER BY seat').all(c.params[0]);
    // CPU思考の説明は CPU 戦のみ公開
    if (m.mode !== 'cpu') delete rec.cpuReasons;
    return { record: rec, verified, mySeat: seat, players, mode: m.mode };
  });
  route('GET', '/api/replays/:id/analysis', true, (c) => {
    const { rec, seat } = participantReplay(c);
    return analyzeRecord(rec, seat);
  });
  route('GET', '/api/stats', true, (c) => {
    const players = Number(c.query.get('players') ?? 4);
    const mode = c.query.get('mode');
    const length = c.query.get('length');
    const rows = db.prepare(`SELECT mp.rank, mp.final_points, mp.final_score, mp.stats, m.mode, m.length FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.account_id = ? AND m.players = ? AND m.status='finished' ${mode ? 'AND m.mode = ?' : ''} ${length ? 'AND m.length = ?' : ''} ORDER BY m.started_at DESC LIMIT 1000`)
      .all(...([need(c).id, players, ...(mode ? [mode] : []), ...(length ? [length] : [])] as (string | number)[])) as { rank: number; final_points: number; stats: string }[];
    return aggregateStats(rows, players);
  });
  route('GET', '/api/rankings', true, (c) => {
    const players = Number(c.query.get('players') ?? 4);
    return (db.prepare('SELECT a.public_id, a.display_name, r.tier, r.points, r.games FROM rank_profiles r JOIN accounts a ON a.id = r.account_id WHERE r.players = ? AND r.season_id = ? AND r.games > 0 ORDER BY r.tier DESC, r.points DESC LIMIT 100').all(players, CURRENT_SEASON) as { tier: number }[])
      .map((r, i) => ({ ...r, position: i + 1, tierName: TIERS[r.tier].name }));
  });
  route('GET', '/api/learn/progress', true, (c) => db.prepare('SELECT lesson_id, completed_at FROM learn_progress WHERE account_id = ?').all(need(c).id));
  route('POST', '/api/learn/progress', true, (c) => {
    const id = str(c.body.lessonId);
    if (!LESSON_IDS.includes(id)) throw err(404, 'not_found', MSG.notFound);
    db.prepare('INSERT OR IGNORE INTO learn_progress VALUES (?,?,?)').run(need(c).id, id, Date.now());
    return { ok: true };
  });

  // ---- 管理 ----
  route('GET', '/api/admin/economy', true, (c) => { adminOnly(c); return eco.economyStats(db); });
  route('GET', '/api/admin/reports', true, (c) => { adminOnly(c); return db.prepare('SELECT r.*, a.display_name AS target_name, a.public_id AS target_public_id FROM reports r JOIN accounts a ON a.id = r.target_id ORDER BY r.id DESC LIMIT 200').all(); });
  route('POST', '/api/admin/reports/:id/resolve', true, (c) => { const a = adminOnly(c)!; db.prepare("UPDATE reports SET status = 'resolved' WHERE id = ?").run(Number(c.params[0])); audit(a.id, 'report_resolve', null, { id: c.params[0] }); return { ok: true }; });
  route('POST', '/api/admin/announcements', true, (c) => {
    const a = adminOnly(c)!;
    const r = db.prepare('INSERT INTO announcements (title, body, created_at) VALUES (?,?,?)').run(str(c.body.title, 'タイトル'), str(c.body.body, '本文'), Date.now());
    audit(a.id, 'announcement', null, { id: Number(r.lastInsertRowid) });
    return { ok: true };
  });
  route('POST', '/api/admin/grant', true, (c) => {
    const a = adminOnly(c)!;
    const t = acc.accountByPublicId(db, str(c.body.publicId));
    const amount = Number(c.body.amount);
    const reason = str(c.body.reason, '理由');
    if (!t || !Number.isInteger(amount) || amount <= 0 || amount > 100000) throw err(400, 'invalid', MSG.invalid);
    eco.grantCC(db, t.id, amount, 'admin_grant', reason, null);
    audit(a.id, 'grant_cc', t.id, { amount, reason });
    return { ok: true };
  });
  route('POST', '/api/admin/suspend', true, (c) => {
    const a = adminOnly(c)!;
    const t = acc.accountByPublicId(db, str(c.body.publicId));
    if (!t) throw err(404, 'not_found', MSG.notFound);
    const status = c.body.suspend === false ? 'active' : 'suspended';
    db.prepare('UPDATE accounts SET status = ? WHERE id = ?').run(status, t.id);
    if (status === 'suspended') db.prepare('DELETE FROM sessions WHERE account_id = ?').run(t.id);
    audit(a.id, 'suspend', t.id, { status, reason: c.body.reason });
    return { ok: true };
  });
  route('GET', '/api/admin/matches', true, (c) => { adminOnly(c); return db.prepare('SELECT * FROM matches ORDER BY started_at DESC LIMIT 100').all(); });
  route('GET', '/api/health', false, () => ({ ok: true, activeMatches: mm.activeMatchCount() }));

  const ipLimiter = new RateLimiter(240, 4);

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!url.pathname.startsWith('/api/')) return serveStatic(url.pathname, res);
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      const ip = (req.socket.remoteAddress ?? '') as string;
      if (!ipLimiter.take(ip)) throw err(429, 'rate', MSG.rate);
      const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
      if (!r) throw err(404, 'not_found', MSG.notFound);
      const params = url.pathname.match(r.re)!.slice(1).map(decodeURIComponent);
      const auth = req.headers.authorization;
      const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null;
      const me = acc.accountByToken(db, token);
      if (r.auth && !me) throw err(401, 'auth', MSG.auth);
      let body: Record<string, unknown> = {};
      if (req.method !== 'GET') {
        const raw = await readBody(req);
        if (raw) { try { body = JSON.parse(raw); } catch { throw err(400, 'bad_json', MSG.invalid); } }
        if (typeof body !== 'object' || body === null || Array.isArray(body)) body = {};
      }
      const out = await r.h({ req, body, query: url.searchParams, params, token, me });
      send(200, out ?? { ok: true });
    } catch (e) {
      if (e instanceof ApiError) send(e.status, { error: { code: e.code, message: e.message } });
      else { console.error(e); send(500, { error: { code: 'internal', message: 'サーバーで問題が発生しました。時間をおいて再試行してください。' } }); }
    }
  }

  async function serveStatic(path: string, res: ServerResponse) {
    if (!opts.staticDir) { res.writeHead(404); res.end(); return; }
    const safe = normalize(path).replace(/^(\.\.[/\\])+/, '');
    let file = join(opts.staticDir, safe);
    if (!file.startsWith(opts.staticDir)) { res.writeHead(403); res.end(); return; }
    try { if ((await stat(file)).isDirectory()) file = join(file, 'index.html'); } catch { file = join(opts.staticDir, 'index.html'); }
    try {
      const data = await readFile(file);
      const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': file.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
      res.end(data);
    } catch { res.writeHead(404); res.end(); }
  }

  const server = createServer((req, res) => { void handle(req, res); });
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
  const wsLimiter = new RateLimiter(20, 10);
  const chatLimiter = new RateLimiter(4, 0.4);

  wss.on('connection', (ws: WebSocket, req) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const me = acc.accountByToken(db, url.searchParams.get('token'));
    if (!me) { ws.send(JSON.stringify({ t: 'error', code: 'auth', message: MSG.auth })); ws.close(); return; }
    const send = (m: unknown) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
    const set = mm.sockets.get(me.id) ?? new Set();
    set.add(send);
    mm.sockets.set(me.id, set);
    const blocked = new Set((db.prepare('SELECT blocked_account_id AS b FROM blocks WHERE account_id = ?').all(me.id) as { b: number }[]).map((x) => x.b));
    const listeners = new Map<string, { accountId: number; send: typeof send; blocked: Set<number> }>();
    send({ t: 'hello', activeMatch: mm.activeMatchOf(me.id) });

    ws.on('message', (raw) => {
      if (!wsLimiter.take(String(me.id))) return send({ t: 'error', code: 'rate', message: MSG.rate });
      let m: Record<string, unknown>;
      try { m = JSON.parse(String(raw)); } catch { return; }
      const room = typeof m.matchId === 'string' ? mm.rooms.get(m.matchId) : undefined;
      switch (m.t) {
        case 'ping': return send({ t: 'pong', at: Date.now() });
        case 'watch': {
          if (!room) return send({ t: 'error', code: 'not_found', message: '対局が見つかりません。' });
          const seat = room.seatOf(me.id);
          if (seat === null && !room.opts.allowSpectate) return send({ t: 'error', code: 'forbidden', message: 'この対局は観戦できません。' });
          let l = listeners.get(room.id);
          if (!l) { l = { accountId: me.id, send, blocked }; listeners.set(room.id, l); room.listeners.add(seat === null ? { ...l, accountId: null as unknown as number } : l); }
          if (seat !== null) room.setConnected(me.id, true);
          send(room.stateFor(seat === null ? null : me.id));
          for (const c of room.chatLog.slice(-30)) if (c.accountId === null || !blocked.has(c.accountId)) send({ t: 'chat', matchId: room.id, ...c, accountId: undefined });
          return;
        }
        case 'act': {
          if (!room) return send({ t: 'error', code: 'not_found', message: '対局が見つかりません。' });
          const r = room.submit(me.id, Number(m.decisionId), m.action as never);
          if (!r.ok) send({ t: 'error', code: r.code, message: r.message, matchId: room.id });
          return;
        }
        case 'chat': {
          if (!room || room.seatOf(me.id) === null) return;
          if (!chatLimiter.take(String(me.id))) return send({ t: 'error', code: 'rate', message: MSG.rate });
          try {
            const content = social.buildChatContent(db, me.id, m as Record<string, string>);
            room.addChat({ seat: room.seatOf(me.id), name: me.display_name, accountId: me.id, type: content.type, content: content.content, at: Date.now() });
          } catch (e) { if (e instanceof ApiError) send({ t: 'error', code: e.code, message: e.message }); }
          return;
        }
      }
    });
    ws.on('close', () => {
      set.delete(send);
      for (const [id, l] of listeners) {
        const room = mm.rooms.get(id);
        if (!room) continue;
        for (const x of room.listeners) if (x.send === l.send) room.listeners.delete(x);
        if (!set.size) room.setConnected(me.id, false);
      }
      if (!set.size) mm.leaveQueue(me.id);
    });
  });

  return { server, mm, db };
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => { size += c.length; if (size > 64 * 1024) { reject(err(413, 'too_large', MSG.invalid)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function aggregateStats(rows: { rank: number; final_points: number; stats: string }[], players: number) {
  const n = rows.length;
  const s = { rounds: 0, wins: 0, tsumo: 0, ron: 0, dealIns: 0, riichi: 0, callRounds: 0, maxWin: 0, winTotal: 0, dealInTotal: 0, drawTenpai: 0, drawNoten: 0, exhaustive: 0, dealerRounds: 0, dealerWins: 0, yakuman: 0, winJunmeTotal: 0 };
  const yaku: Record<string, number> = {};
  const rankCounts = new Array(players).fill(0);
  let pts = 0;
  for (const r of rows) {
    rankCounts[r.rank - 1]++;
    pts += r.final_points;
    const st = r.stats ? JSON.parse(r.stats) : null;
    if (!st) continue;
    for (const k of Object.keys(s) as (keyof typeof s)[]) s[k] = k === 'maxWin' ? Math.max(s[k], st[k] ?? 0) : s[k] + (st[k] ?? 0);
    for (const [k, v] of Object.entries(st.yaku ?? {})) yaku[k] = (yaku[k] ?? 0) + (v as number);
  }
  const rate = (a: number, b: number) => (b ? a / b : null);
  return {
    games: n, rounds: s.rounds,
    rankRates: rankCounts.map((c) => rate(c, n)),
    avgRank: n ? rankCounts.reduce((a, c, i) => a + c * (i + 1), 0) / n : null,
    avgPoints: n ? pts / n : null,
    winRate: rate(s.wins, s.rounds), dealInRate: rate(s.dealIns, s.rounds), callRate: rate(s.callRounds, s.rounds), riichiRate: rate(s.riichi, s.rounds),
    tsumoRate: rate(s.tsumo, s.wins), ronRate: rate(s.ron, s.wins),
    avgWin: rate(s.winTotal, s.wins), maxWin: s.maxWin, avgDealIn: rate(s.dealInTotal, s.dealIns),
    drawTenpaiRate: rate(s.drawTenpai, s.exhaustive), drawNotenRate: rate(s.drawNoten, s.exhaustive),
    dealerWinRate: rate(s.dealerWins, s.dealerRounds), avgWinJunme: rate(s.winJunmeTotal, s.wins), yakuman: s.yakuman, yaku,
    raw: s,
  };
}

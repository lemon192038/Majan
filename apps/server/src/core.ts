import { LEVEL_NAMES, PERSONALITIES, analyzeRecord } from '@mc/ai';
import { DB, tx } from './db/index.js';
import * as acc from './accounts.js';
import * as eco from './economy.js';
import * as social from './social.js';
import { FX_DUP_POINTS, FX_EXCHANGE_COST } from './config/actionfx.js';
import { bannerOpen, banners, ensureLoaded, fxItems, settings } from './config/runtime.js';
import { ErrorEntry, isStaff, registerAdmin } from './admin.js';
import { createAnimations } from './animations.js';
import { createContent, dbBlobStore, PART_SIZE, type BlobStore } from './content.js';
import { CHARACTERS, COSMETICS, COSTUMES, PHRASES, STAMPS, CHARACTER_PRICE, COSTUME_PRICE, EXCHANGE_COST, validateCatalog } from './config/catalog.js';
import { CURRENT_SEASON, MISSIONS, TIERS } from './config/progression.js';
import { LEARN_REWARD_CC, LESSONS, LESSON_IDS, PARTS, publicLessons, validateLessons } from './config/learn.js';
import { MatchManager } from './match/manager.js';
import { ApiError, MSG, RateLimiter, err } from './util.js';

/** バイナリ本体を受け取る API（大容量動画の分割アップロード, D-074） */
export const BIN_PATH = /^\/api\/admin\/assets\/uploads\/[^/]+\/parts\/\d+$/;
type Ctx = { body: Record<string, unknown>; query: URLSearchParams; params: string[]; token: string | null; me: acc.Account | null; range?: string | null; bin?: Uint8Array };
type Handler = (c: Ctx) => unknown;

export interface CoreOptions {
  /** 素材ファイルの保存先（未指定はDB） */
  blobs?: BlobStore; db: DB }

/** WebSocket の抽象（Node の ws / Cloudflare の WebSocketPair の両方に対応） */
export interface SocketLike {
  send(data: string): void;
  close(): void;
  isOpen(): boolean;
  onMessage(cb: (data: string) => void): void;
  onClose(cb: () => void): void;
}

/** メッセージを onMessage 登録までバッファするソケット */
export function bufferedSocket(impl: { send(d: string): void; close(): void; isOpen(): boolean }) {
  let handler: ((d: string) => void) | null = null;
  let closeCb: (() => void) | null = null;
  let closed = false;
  const queue: string[] = [];
  const sock: SocketLike = {
    ...impl,
    onMessage(cb) { handler = cb; for (const d of queue.splice(0)) cb(d); },
    onClose(cb) { closeCb = cb; if (closed) cb(); },
  };
  return {
    sock,
    message(d: string) { if (handler) handler(d); else if (queue.length < 50) queue.push(d); },
    closed() { if (closed) return; closed = true; closeCb?.(); },
  };
}

/** 通信方式に依存しないアプリ本体（HTTP API・WebSocket・対局管理） */
export function createCore(opts: CoreOptions) {
  validateCatalog();
  validateLessons();
  const { db } = opts;
  /** ノーコード コンテンツ（素材・レアリティ・管理者作成キャラ） D-060 */
  const content = createContent(db, opts.blobs ?? dbBlobStore(db));
  const anims = createAnimations(db, content);
  const mm = new MatchManager(db);
  social.setNotifier((id, payload) => mm.push(id, payload));
  const routes: { method: string; re: RegExp; auth: boolean; h: Handler }[] = [];
  const route = (method: string, path: string, auth: boolean, h: Handler) =>
    routes.push({ method, re: new RegExp('^' + path.replace(/:[a-zA-Z]+/g, '([^/]+)') + '$'), auth, h });
  const need = (c: Ctx) => c.me!;
  const str = (v: unknown, name = '値') => { if (typeof v !== 'string' || !v) throw err(400, 'invalid', `${name}が不正です。`); return v; };
  const errors: ErrorEntry[] = [];
  const startedAt = Date.now();
  /** メンテナンス中は管理者以外の対局開始を止める */
  const notMaintenance = (c: Ctx) => { const m = settings().maintenance; if (m.on && !isStaff(c.me?.role ?? '')) throw err(503, 'maintenance', m.message || 'メンテナンス中です。'); };

  // ---- 認証 ----
  route('POST', '/api/auth/register', false, async (c) => {
    // 管理者権限は名前では付与しない（D-055: 権限はサーバー側の accounts.role のみ）
    return await acc.register(db, c.body.name, c.body.password);
  });
  // 総当たり対策（D-068）: アカウント名ごとに 10回＋1分に1回まで（成功・失敗とも消費）
  const loginLimiter = new RateLimiter(10, 1 / 60);
  route('POST', '/api/auth/login', false, async (c) => {
    if (typeof c.body.name === 'string' && !loginLimiter.take(`n:${c.body.name.trim().toLowerCase()}`)) throw err(429, 'rate', 'ログインの試行回数が多すぎます。しばらく待ってから再度お試しください。');
    return await acc.login(db, c.body.name, c.body.password);
  });
  route('POST', '/api/auth/logout', true, async (c) => { await acc.logout(db, c.token!); return { ok: true }; });

  // ---- 自分 ----
  route('GET', '/api/me', true, async (c) => {
    const me = need(c);
    // 独立したクエリは並行実行（DB往復を1回分に）
    const [profile, { cc, ep, fp, evt }, ranks, unread, loginBonus] = await Promise.all([
      acc.getProfile(db, me.id), eco.balances(db, me.id), acc.rankInfo(db, me.id), social.unreadCount(db, me.id), eco.loginBonusStatus(db, me.id),
    ]);
    const { admin_perms: _ap, ...account } = me as acc.Account & { admin_perms?: string };
    return { account, staff: isStaff(me.role), profile, cc, ep, fp, evt, bp: await eco.bannerPoints(db, me.id), ranks, unread, loginBonus, activeMatch: mm.activeMatchOf(me.id) };
  });
  route('PATCH', '/api/me/profile', true, async (c) => await acc.updateProfile(db, need(c).id, c.body));
  route('GET', '/api/inventory', true, async (c) => {
    const [items, { cc, ep, fp }, bp] = await Promise.all([eco.inventory(db, need(c).id), eco.balances(db, need(c).id), eco.bannerPoints(db, need(c).id)]);
    return { items, cc, ep, fp, bp };
  });
  route('GET', '/api/wallet/history', true, async (c) => await eco.history(db, need(c).id));

  // ---- カタログ ----
  // 管理者が登録した素材の配信（画像・音声など）
  route('GET', '/api/assets/:id', false, async (c) => await content.serve(c.params[0], c.range));

  route('GET', '/api/catalog', false, async () => ({
    characters: CHARACTERS, costumes: COSTUMES, cosmetics: COSMETICS, stamps: STAMPS, phrases: PHRASES,
    prices: { character: CHARACTER_PRICE, costume: COSTUME_PRICE, exchange: EXCHANGE_COST },
    banners: banners().filter(bannerOpen).map((b) => ({ ...b, items: eco.bannerRates(b) })), missions: MISSIONS,
    // D-085: ガチャ専用交換所（開催終了後も公開中のガチャなら交換できる）
    bannerExchanges: banners().filter((b) => b.exchange && b.visible !== false).map((b) => ({ bannerId: b.id, bannerName: b.name, name: b.exchange!.name, outsiderMult: b.exchange!.outsiderMult, items: eco.bannerExchangeItems(b) })),
    tiers: TIERS.map((t) => ({ name: t.name, promoteAt: Number.isFinite(t.promoteAt) ? t.promoteAt : null })), season: CURRENT_SEASON,
    cpu: { levels: LEVEL_NAMES, personalities: Object.values(PERSONALITIES).map((p) => ({ id: p.id, name: p.name, description: p.description })) },
    lessons: LESSON_IDS,
    actionFx: { items: fxItems(), dupPoints: FX_DUP_POINTS, exchange: FX_EXCHANGE_COST },
    rarities: content.rarities(),
    animations: anims.published(),
    config: { fx: settings().fx, maintenance: settings().maintenance, rules: settings().rules, cpu: { minLevel: settings().cpu.minLevel, maxLevel: settings().cpu.maxLevel, personalities: settings().cpu.personalities } },
  }));

  // ---- 経済 ----
  route('POST', '/api/gacha/pull', true, async (c) => {
    const r = await eco.gachaPull(db, need(c).id, str(c.body.bannerId, 'バナー'), c.body.count === 10 ? 10 : 1, { free: c.body.free === true, key: typeof c.body.idempotencyKey === 'string' && c.body.idempotencyKey.length <= 100 ? c.body.idempotencyKey : undefined });
    return { ...r, ...(await eco.balances(db, need(c).id)), bp: await eco.bannerPoints(db, need(c).id) };
  });
  route('POST', '/api/gacha/exchange', true, async (c) => await eco.exchangeBannerCharacter(db, need(c).id, str(c.body.bannerId), str(c.body.characterId)));
  route('GET', '/api/gacha/state', true, async (c) => await eco.gachaState(db, need(c).id));
  route('POST', '/api/shop/buy', true, async (c) => await eco.shopBuy(db, need(c).id, str(c.body.itemType), str(c.body.itemId), typeof c.body.idempotencyKey === 'string' ? c.body.idempotencyKey : undefined));
  route('GET', '/api/actionfx', true, async (c) => await eco.fxState(db, need(c).id));
  route('GET', '/api/actionfx/history', true, async (c) => await eco.fxGachaHistory(db, need(c).id));
  route('POST', '/api/actionfx/equip', true, async (c) => ({ loadout: await eco.equipFx(db, need(c).id, str(c.body.category), str(c.body.itemId)) }));
  route('POST', '/api/actionfx/exchange', true, async (c) => await eco.exchangeFx(db, need(c).id, str(c.body.itemId)));
  route('POST', '/api/exchange', true, async (c) => await eco.exchangeCharacter(db, need(c).id, str(c.body.characterId)));
  route('POST', '/api/login-bonus/claim', true, async (c) => await eco.claimLoginBonus(db, need(c).id));
  route('GET', '/api/missions', true, async (c) => await eco.missionList(db, need(c).id));
  route('POST', '/api/missions/:id/claim', true, async (c) => await eco.claimMission(db, need(c).id, c.params[0]));

  // ---- プレイヤー・交流 ----
  route('GET', '/api/players/search', true, async (c) => await social.searchPlayers(db, need(c).id, c.query.get('q') ?? ''));
  route('GET', '/api/players/:id', true, async (c) => {
    const t = await acc.accountByPublicId(db, c.params[0]);
    if (!t || await social.isBlocked(db, need(c).id, t.id)) throw err(404, 'not_found', 'プレイヤーが見つかりません。');
    const p = await acc.publicProfile(db, t, need(c).id);
    const prof = await acc.getProfile(db, t.id);
    return { ...p, isFriend: await social.areFriends(db, need(c).id, t.id), status: prof.visibility.online ? mm.onlineStatus(t.id) : '非公開', acceptsDm: prof.dm_policy === 'all' || (prof.dm_policy === 'friends' && await social.areFriends(db, need(c).id, t.id)) };
  });
  route('GET', '/api/friends', true, async (c) => await social.friendList(db, need(c).id, (id) => mm.onlineStatus(id)));
  route('POST', '/api/friends/request', true, async (c) => await social.sendFriendRequest(db, need(c), c.body as { publicId?: string; friendCode?: string }));
  route('POST', '/api/friends/requests/:id/accept', true, async (c) => { await social.acceptFriendRequest(db, need(c).id, Number(c.params[0])); return { ok: true }; });
  route('POST', '/api/friends/requests/:id/reject', true, async (c) => { await social.rejectFriendRequest(db, need(c).id, Number(c.params[0])); return { ok: true }; });
  route('DELETE', '/api/friends/:id', true, async (c) => { await social.removeFriend(db, need(c).id, c.params[0]); return { ok: true }; });
  route('GET', '/api/blocks', true, async (c) => await social.blockList(db, need(c).id));
  route('POST', '/api/blocks', true, async (c) => { await social.block(db, need(c).id, str(c.body.publicId)); return { ok: true }; });
  route('DELETE', '/api/blocks/:id', true, async (c) => { await social.unblock(db, need(c).id, c.params[0]); return { ok: true }; });
  route('POST', '/api/reports', true, async (c) => { await social.report(db, need(c).id, str(c.body.publicId), String(c.body.reason ?? ''), c.body.evidence as string); return { ok: true }; });
  route('GET', '/api/conversations', true, async (c) => await social.conversations(db, need(c).id));
  route('GET', '/api/messages/:id', true, async (c) => await social.conversation(db, need(c).id, c.params[0]));
  route('POST', '/api/messages/:id', true, async (c) => await social.sendMessage(db, need(c), c.params[0], c.body as Record<string, string>));
  route('GET', '/api/notifications', true, async (c) => await social.notifications(db, need(c).id));
  route('POST', '/api/notifications/read', true, async (c) => { await social.markRead(db, need(c).id, Array.isArray(c.body.ids) ? (c.body.ids as number[]) : undefined); return { ok: true }; });
  route('GET', '/api/announcements', false, async () => await db.prepare('SELECT id, title, body, kind, created_at, updated_at FROM announcements WHERE deleted = 0 ORDER BY id DESC LIMIT 20').all());
  // ---- イベント（期間中に1回だけ報酬を受け取れる。台帳の冪等キー event:<id>） ----
  route('GET', '/api/events', true, async (c) => {
    const now = Date.now();
    const list = await db.prepare("SELECT id, title, body, start_at, end_at, reward_cc, reward_evt, reward_item FROM game_events WHERE status = 'open' AND end_at >= ? ORDER BY start_at").all(now) as { id: number; start_at: number; end_at: number }[];
    const claimed = new Set(((await db.prepare("SELECT idempotency_key AS k FROM currency_ledger WHERE account_id = ? AND idempotency_key LIKE 'event:%'").all(need(c).id)) as { k: string }[]).map((r) => r.k));
    const { evt } = await eco.balances(db, need(c).id);
    return { evt, events: list.map((e) => ({ ...e, active: e.start_at <= now, claimed: claimed.has(`event:${e.id}`) })) };
  });
  route('POST', '/api/events/:id/claim', true, async (c) => {
    const me = need(c);
    const e = await db.prepare("SELECT * FROM game_events WHERE id = ? AND status = 'open'").get(Number(c.params[0])) as { id: number; start_at: number; end_at: number; reward_cc: number; reward_evt: number; reward_item: string | null } | undefined;
    const now = Date.now();
    if (!e || Number(e.start_at) > now || Number(e.end_at) < now) throw err(400, 'closed', 'このイベントは開催期間外です。');
    return await tx(db, async () => {
      if (!await eco.post(db, me.id, 'EVT', Number(e.reward_evt), 'event', String(e.id), `event:${e.id}`)) throw err(409, 'claimed', MSG.claimed);
      if (Number(e.reward_cc) > 0) await eco.grantCC(db, me.id, Number(e.reward_cc), 'event', String(e.id), `event_cc:${e.id}`);
      if (e.reward_item) { const [type, ...rest] = e.reward_item.split(':'); await eco.grantItem(db, me.id, type, rest.join(':'), `event:${e.id}`); }
      return { ok: true, cc: Number(e.reward_cc), evt: Number(e.reward_evt), item: e.reward_item };
    });
  });

  // ---- 対局 ----
  route('POST', '/api/matches/cpu', true, async (c) => notMaintenance(c) ?? ({ matchId: (await mm.createCpuMatch(need(c), c.body)).id }));
  route('POST', '/api/queue/join', true, async (c) => notMaintenance(c) ?? mm.joinQueue(need(c), c.body.players === 3 ? 3 : 4, c.body.length === 'tonpuu' ? 'tonpuu' : 'hanchan'));
  route('POST', '/api/queue/leave', true, async (c) => { mm.leaveQueue(need(c).id); return { ok: true }; });
  route('POST', '/api/rooms', true, async (c) => notMaintenance(c) ?? mm.createFriendRoom(need(c), c.body));
  route('POST', '/api/rooms/:code/join', true, async (c) => mm.joinFriendRoom(need(c), c.params[0], c.body.password as string | undefined));
  route('POST', '/api/rooms/:code/leave', true, async (c) => { mm.leaveFriendRoom(need(c), c.params[0]); return { ok: true }; });
  route('POST', '/api/rooms/:code/cpu', true, async (c) => mm.setRoomCpu(need(c), c.params[0], Number(c.body.seat), c.body.cpu === null ? null : c.body.cpu));
  route('POST', '/api/rooms/:code/start', true, async (c) => mm.startFriendRoom(need(c), c.params[0], c.body.fillCpu !== false, c.body.cpu));
  route('POST', '/api/rooms/:code/chat', true, async (c) => { mm.roomChat(need(c), c.params[0], await social.buildChatContent(db, need(c).id, c.body as Record<string, string>)); return { ok: true }; });
  route('POST', '/api/rooms/:code/invite', true, async (c) => {
    const t = await acc.accountByPublicId(db, str(c.body.publicId));
    if (!t || !await social.areFriends(db, need(c).id, t.id)) throw err(400, 'invalid', 'フレンドのみ招待できます。');
    await mm.invite(need(c), c.params[0], t.id); return { ok: true };
  });
  route('GET', '/api/rooms', true, async () => [...mm.friendRooms.values()].filter((r) => !r.matchId && !r.password).slice(0, 50).map((r) => mm.roomPublic(r)));
  route('GET', '/api/rooms/:code', true, async (c) => { const r = mm.friendRooms.get(c.params[0].toUpperCase()); if (!r) throw err(404, 'room_not_found', MSG.room); return mm.roomPublic(r); });

  route('GET', '/api/matches', true, async (c) => {
    const rows = await db.prepare(`SELECT m.id, m.mode, m.players, m.length, m.started_at, m.ended_at, mp.seat, mp.rank, mp.final_points, mp.final_score FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.account_id = ? AND m.status = 'finished' ORDER BY m.started_at DESC LIMIT 50`).all(need(c).id) as { id: string }[];
    const out = [];
    for (const r of rows) {
      const seats = await db.prepare('SELECT seat, display_name, character_id, rank, final_points, final_score, cpu_config FROM match_players WHERE match_id = ? ORDER BY seat').all(r.id) as { cpu_config: unknown }[];
      // 段位戦のボットは表示上プレイヤーと区別しない
      if ((r as unknown as { mode: string }).mode === 'ranked') for (const s of seats) s.cpu_config = null;
      out.push({ ...r, seats });
    }
    return out;
  });
  const participantReplay = async (c: Ctx) => {
    const me = need(c);
    const seatRow = await db.prepare('SELECT seat FROM match_players WHERE match_id = ? AND account_id = ?').get(c.params[0], me.id) as { seat: number } | undefined;
    if (!seatRow && !isStaff(me.role)) throw err(404, 'not_found', MSG.notFound);
    const r = await db.prepare('SELECT event_data, verified FROM replays WHERE match_id = ?').get(c.params[0]) as { event_data: string; verified: number } | undefined;
    if (!r) throw err(404, 'not_found', MSG.notFound);
    return { rec: JSON.parse(r.event_data), verified: !!r.verified, seat: seatRow?.seat ?? 0 };
  };
  route('GET', '/api/replays/:id', true, async (c) => {
    const { rec, verified, seat } = await participantReplay(c);
    const m = await db.prepare('SELECT mode FROM matches WHERE id = ?').get(c.params[0]) as { mode: string };
    const players = await db.prepare('SELECT seat, display_name, character_id, rank, final_points, final_score, cpu_config FROM match_players WHERE match_id = ? ORDER BY seat').all(c.params[0]) as { cpu_config: unknown }[];
    if (m.mode === 'ranked') for (const p of players) p.cpu_config = null;
    // CPU思考の説明は CPU 戦のみ公開
    if (m.mode !== 'cpu') delete rec.cpuReasons;
    return { record: rec, verified, mySeat: seat, players, mode: m.mode };
  });
  route('GET', '/api/replays/:id/analysis', true, async (c) => {
    const { rec, seat } = await participantReplay(c);
    return analyzeRecord(rec, seat);
  });
  route('GET', '/api/stats', true, async (c) => {
    const players = Number(c.query.get('players') ?? 4);
    const mode = c.query.get('mode');
    const length = c.query.get('length');
    const rows = await db.prepare(`SELECT mp.rank, mp.final_points, mp.final_score, mp.stats, m.mode, m.length FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.account_id = ? AND m.players = ? AND m.status='finished' ${mode ? 'AND m.mode = ?' : ''} ${length ? 'AND m.length = ?' : ''} ORDER BY m.started_at DESC LIMIT 1000`)
      .all(...([need(c).id, players, ...(mode ? [mode] : []), ...(length ? [length] : [])] as (string | number)[])) as { rank: number; final_points: number; stats: string }[];
    return aggregateStats(rows, players);
  });
  route('GET', '/api/rankings', true, async (c) => {
    const players = Number(c.query.get('players') ?? 4);
    return (await db.prepare('SELECT a.public_id, a.display_name, r.tier, r.points, r.games FROM rank_profiles r JOIN accounts a ON a.id = r.account_id WHERE r.players = ? AND r.season_id = ? AND r.games > 0 ORDER BY r.tier DESC, r.points DESC LIMIT 100').all(players, CURRENT_SEASON) as { tier: number }[])
      .map((r, i) => ({ ...r, position: i + 1, tierName: TIERS[r.tier].name }));
  });
  route('GET', '/api/learn/progress', true, async (c) => await db.prepare('SELECT lesson_id, completed_at FROM learn_progress WHERE account_id = ?').all(need(c).id));
  route('GET', '/api/learn/lessons', false, async () => ({ parts: PARTS, lessons: publicLessons(), reward: LEARN_REWARD_CC }));
  /** クイズ提出。正誤判定はサーバーで行い、全問正解なら章クリア＋初回のみ CC 付与（冪等キー learn:<章ID>） */
  route('POST', '/api/learn/submit', true, async (c) => {
    const id = str(c.body.lessonId);
    const lesson = LESSONS.find((l) => l.id === id);
    if (!lesson) throw err(404, 'not_found', MSG.notFound);
    const answers = c.body.answers;
    if (!Array.isArray(answers) || answers.length !== lesson.quiz.length) throw err(400, 'invalid', MSG.invalid);
    const results = lesson.quiz.map((q, i) => ({ correct: answers[i] === q.answer, explain: q.explain }));
    const cleared = results.every((r) => r.correct);
    let reward = 0;
    if (cleared) {
      const me = need(c);
      await tx(db, async () => {
        await db.prepare('INSERT INTO learn_progress (account_id, lesson_id, completed_at) VALUES (?,?,?) ON CONFLICT DO NOTHING').run(me.id, id, Date.now());
        if (await eco.grantCC(db, me.id, LEARN_REWARD_CC, 'learn', id, `learn:${id}`)) reward = LEARN_REWARD_CC;
      });
    }
    return { results, cleared, reward };
  });

  // ---- 管理（権限はサーバーで毎回検証。admin.ts） ----
  registerAdmin(route, db, mm, errors, startedAt, content, anims);
  route('GET', '/api/health', false, async () => ({ ok: true, activeMatches: mm.activeMatchCount() }));

  const ipLimiter = new RateLimiter(240, 4);
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

  /** HTTP API（/api/*）。Request → Response */
  async function handleApi(req: Request, ip: string): Promise<Response> {
    const url = new URL(req.url);
    try {
      if (!ipLimiter.take(ip)) throw err(429, 'rate', MSG.rate);
      await ensureLoaded(db);
      await content.ensure();
      await anims.ensure();
      const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
      if (!r) throw err(404, 'not_found', MSG.notFound);
      const params = url.pathname.match(r.re)!.slice(1).map(decodeURIComponent);
      const auth = req.headers.get('authorization');
      const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null;
      const me = await acc.accountByToken(db, token);
      if (r.auth && !me) throw err(401, 'auth', MSG.auth);
      let body: Record<string, unknown> = {};
      let bin: Uint8Array | undefined;
      if (req.method === 'PUT' && BIN_PATH.test(url.pathname)) {
        // 分割アップロードの本体（バイナリ）。1分割 = PART_SIZE まで
        if (Number(req.headers.get('content-length') ?? 0) > PART_SIZE) throw err(413, 'too_large', MSG.invalid);
        bin = new Uint8Array(await req.arrayBuffer());
        if (bin.length > PART_SIZE) throw err(413, 'too_large', MSG.invalid);
      } else if (req.method !== 'GET') {
        const raw = await req.text();
        if (raw.length > (url.pathname === '/api/admin/assets' ? 12 * 1024 * 1024 : url.pathname.startsWith('/api/admin/') ? 1024 * 1024 : 64 * 1024)) throw err(413, 'too_large', MSG.invalid); // 管理API（演出一覧の一括保存）は大きめ
        if (raw) { try { body = JSON.parse(raw); } catch { throw err(400, 'bad_json', MSG.invalid); } }
        if (typeof body !== 'object' || body === null || Array.isArray(body)) body = {};
      }
      const out = await r.h({ body, query: url.searchParams, params, token, me, range: req.headers.get('range'), bin });
      if (out instanceof Response) return out;
      return json(200, out ?? { ok: true });
    } catch (e) {
      if (e instanceof ApiError) return json(e.status, { error: { code: e.code, message: e.message } });
      console.error(e);
      errors.push({ at: Date.now(), path: `${req.method} ${url.pathname}`, message: String((e as Error)?.message ?? e).slice(0, 300) });
      if (errors.length > 200) errors.splice(0, errors.length - 200);
      return json(500, { error: { code: 'internal', message: 'サーバーで問題が発生しました。時間をおいて再試行してください。' } });
    }
  }

  const wsLimiter = new RateLimiter(20, 10);
  const chatLimiter = new RateLimiter(4, 0.4);

  /** WebSocket 接続（/ws?token=） */
  async function handleSocket(ws: SocketLike, tokenIn: string | null) {
    const me = await acc.accountByToken(db, tokenIn);
    if (!me) { ws.send(JSON.stringify({ t: 'error', code: 'auth', message: MSG.auth })); ws.close(); return; }
    const send = (m: unknown) => { if (ws.isOpen()) ws.send(JSON.stringify(m)); };
    const set = mm.sockets.get(me.id) ?? new Set();
    set.add(send);
    mm.sockets.set(me.id, set);
    const blocked = new Set(((await db.prepare('SELECT blocked_account_id AS b FROM blocks WHERE account_id = ?').all(me.id)) as { b: number }[]).map((x) => x.b));
    const listeners = new Map<string, { accountId: number; send: typeof send; blocked: Set<number> }>();
    send({ t: 'hello', activeMatch: mm.activeMatchOf(me.id) });

    ws.onMessage((raw) => {
      if (!wsLimiter.take(String(me.id))) return send({ t: 'error', code: 'rate', message: MSG.rate });
      let m: Record<string, unknown>;
      try { m = JSON.parse(raw); } catch { return; }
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
          void social.buildChatContent(db, me.id, m as Record<string, string>).then((content) => {
            room.addChat({ seat: room.seatOf(me.id), name: me.display_name, accountId: me.id, type: content.type, content: content.content, at: Date.now() });
          }).catch((e) => { if (e instanceof ApiError) send({ t: 'error', code: e.code, message: e.message }); });
          return;
        }
      }
    });
    ws.onClose(() => {
      set.delete(send);
      for (const [id, l] of listeners) {
        const room = mm.rooms.get(id);
        if (!room) continue;
        for (const x of room.listeners) if (x.send === l.send) room.listeners.delete(x);
        if (!set.size) room.setConnected(me.id, false);
      }
      if (!set.size) mm.leaveQueue(me.id);
    });
  }

  return { handleApi, handleSocket, mm, db };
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

import { randomInt, randomUUID } from 'node:crypto';
import { RuleConfig, makeRules, replayRecord } from '@mc/engine';
import { CpuConfig, MAX_LEVEL, PERSONALITIES, PersonalityId, analyzeRecord } from '@mc/ai';
import { DB, tx } from '../db/index.js';
import { Account, getProfile } from '../accounts.js';
import { CHARACTERS } from '../config/catalog.js';
import { CURRENT_SEASON, applyRankPoints, rankPointDelta } from '../config/progression.js';
import { battleReward, fxLoadouts, recordMissionEvent, rewardGameCompletion } from '../economy.js';
import { FX_CATEGORIES, defaultFx } from '../config/actionfx.js';
import { fxInPool, fxItems, settings } from '../config/runtime.js';
import { notify } from '../social.js';
import { MSG, err, randCode } from '../util.js';
import { GameRoom, MatchMode, RoomTiming, SeatInfo } from './room.js';

export interface FriendRoomSeat { accountId: number | null; publicId: string | null; name: string; characterId: string; costumeId: string; cpu: CpuConfig | null }

export interface FriendRoom {
  code: string;
  hostId: number;
  password: string | null;
  players: 3 | 4;
  length: 'tonpuu' | 'hanchan';
  rules: RuleConfig;
  allowSpectate: boolean;
  seats: (FriendRoomSeat | null)[];
  matchId: string | null;
  chat: { name: string; type: string; content: string; at: number }[];
  createdAt: number;
}

const ALLOWED_RULE_KEYS = ['aka', 'kuitan', 'kuikae', 'abortiveDraws', 'multiRon'] as const;

export function sanitizeRules(players: 3 | 4, length: unknown, overrides: Record<string, unknown> = {}): RuleConfig {
  // 管理画面の既定ルールを基準に、作成者の指定で上書き
  const o: Partial<RuleConfig> = { ...settings().rules, length: length === 'tonpuu' ? 'tonpuu' : 'hanchan' };
  for (const k of ALLOWED_RULE_KEYS) {
    const v = overrides[k];
    if (k === 'multiRon') { if (v === 'atamahane' || v === 'double') o.multiRon = v; }
    else if (typeof v === 'boolean') (o as Record<string, unknown>)[k] = v;
  }
  return makeRules(players, o);
}

export function validCpu(c: unknown, fallbackChar?: string): CpuConfig & { characterId: string } {
  const x = (c ?? {}) as Record<string, unknown>;
  const cs = settings().cpu;
  const level = Math.max(cs.minLevel, Math.min(cs.maxLevel, Math.round(Number(x.level) || 8)));
  const allowed = cs.personalities.filter((p) => p in PERSONALITIES);
  const want = typeof x.personality === 'string' ? x.personality : 'balance';
  const personality = (allowed.includes(want) ? want : allowed.includes('balance') ? 'balance' : allowed[0] ?? 'balance') as PersonalityId;
  // キャラクターと強さは無関係（キャラはランダム/指定の見た目のみ）
  const characterId = typeof x.characterId === 'string' && CHARACTERS.some((ch) => ch.id === x.characterId) ? x.characterId : (fallbackChar ?? CHARACTERS[randomInt(CHARACTERS.length)].id);
  return { level, personality, characterId };
}

const BOT_NAME_A = ['ハル', 'ソラ', 'ミナト', 'ユウ', 'カイ', 'レン', 'アオイ', 'ヒナ', 'ツバサ', 'ナギ', 'しろくま', 'こはく', 'もち', 'たぬき', 'Kei', 'Ren', 'Yuki', 'Sora', 'Taku', 'Mio', 'nao', 'riku', '雀士', '東風', '白板', '一盃口', '赤ドラ', 'ねこ', 'ぽん太', 'リーチ'];
const BOT_NAME_B = ['', '', '', '_', 'さん', '丸', '改', 'mj', '24', '07', '99', '123', 'Z', 'X'];
function botName(usedBases: Set<string>): string {
  const pool = BOT_NAME_A.filter((a) => !usedBases.has(a));
  const a = pool[randomInt(pool.length)];
  usedBases.add(a);
  const n = a + BOT_NAME_B[randomInt(BOT_NAME_B.length)];
  return randomInt(3) === 0 ? n + String(randomInt(1000)) : n;
}
/** 段位(0=新人…21=雀神) → CPUレベル(1..MAX_LEVEL) */
/** CPU・ボットの演出: 標準または N〜SR からランダム（人間らしさのため。演出は対局性能に無関係） */
function botFx(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of FX_CATEGORIES) {
    const pool = fxItems().filter((f) => f.category === c && !f.anim && fxInPool(f) && (f.rarity === 'N' || f.rarity === 'R' || f.rarity === 'SR'));
    out[c] = randomInt(3) === 0 || !pool.length ? defaultFx(c) : pool[randomInt(pool.length)].id;
  }
  return out;
}

export function botLevelForTier(tier: number): number {
  const t = Math.max(0, Math.min(21, tier));
  return Math.max(1, Math.min(MAX_LEVEL, 3 + Math.round((t / 21) * (MAX_LEVEL - 4))));
}

export class MatchManager {
  rooms = new Map<string, GameRoom>();
  friendRooms = new Map<string, FriendRoom>();
  queues = new Map<string, number[]>();
  /** 段位戦: 人間が揃わないとき、この時間待ったら実力相当のボットで補充する */
  private fillOverride: number | null = null;
  /** 段位戦のボット補充までの時間（管理画面で変更可。テストでは直接上書き） */
  get botFillMs() { return this.fillOverride ?? settings().cpu.botFillMs; }
  set botFillMs(v: number) { this.fillOverride = v; }
  private fillTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** accountId → 送信関数群（WebSocket） */
  sockets = new Map<number, Set<(m: unknown) => void>>();
  timing?: RoomTiming;

  constructor(private db: DB) {}

  push(accountId: number, msg: unknown) {
    for (const s of this.sockets.get(accountId) ?? []) s(msg);
  }

  onlineStatus(accountId: number): string {
    if (!this.sockets.get(accountId)?.size) return 'オフライン';
    for (const r of this.rooms.values()) {
      if (!r.finished && r.seatOf(accountId) !== null) return r.mode === 'cpu' ? 'CPU戦中' : '対局中';
    }
    return 'オンライン';
  }

  activeMatchOf(accountId: number): string | null {
    for (const r of this.rooms.values()) if (!r.finished && r.seatOf(accountId) !== null) return r.id;
    return null;
  }

  private async humanSeat(acc: Account): Promise<FriendRoomSeat> {
    const p = await getProfile(this.db, acc.id);
    return { accountId: acc.id, publicId: acc.public_id, name: acc.display_name, characterId: p.main_character_id, costumeId: p.main_costume_id, cpu: null };
  }

  private cpuSeat(c: unknown, idx: number): FriendRoomSeat {
    const v = validCpu(c);
    const ch = CHARACTERS.find((x) => x.id === v.characterId)!;
    return { accountId: null, publicId: null, name: `${ch.name}(CPU)`, characterId: ch.id, costumeId: `${ch.id}_default`, cpu: { level: v.level, personality: v.personality }, ...{ idx } } as FriendRoomSeat;
  }

  private async createGame(mode: MatchMode, rules: RuleConfig, seatsIn: FriendRoomSeat[], allowSpectate: boolean, walls?: number[][]): Promise<GameRoom> {
    if (this.activeMatchCount() > 500) throw err(503, 'busy', '対局サーバーが混雑しています。時間をおいて再試行してください。');
    // 席順（起家）はサーバー側でランダム化
    const order = seatsIn.map((s) => ({ s, k: randomInt(1 << 30) })).sort((a, b) => a.k - b.k).map((x) => x.s);
    // 装備演出は開始時点でスナップショット（対局中に装備変更しても現在の対局には影響しない）
    const loadouts = await fxLoadouts(this.db, order.flatMap((s) => (s.accountId !== null ? [s.accountId] : [])));
    const seats: SeatInfo[] = order.map((s) => ({ ...s, connected: s.cpu !== null, consecutiveTimeouts: 0, manualDecisions: 0, autoDecisions: 0, fx: s.accountId !== null ? loadouts.get(s.accountId) : botFx() }));
    const id = randomUUID();
    const room = new GameRoom(id, mode, rules, seats, { allowSpectate, timing: this.timing, onEnd: (r) => void this.persist(r), walls });
    this.rooms.set(id, room);
    await this.db.prepare('INSERT INTO matches (id, mode, players, length, rule_config, status, started_at) VALUES (?,?,?,?,?,?,?)')
      .run(id, mode, rules.players, rules.length, JSON.stringify(rules), 'playing', Date.now());
    for (const s of seats) if (s.accountId !== null) this.push(s.accountId, { t: 'matchFound', matchId: id, mode });
    room.start();
    return room;
  }

  activeMatchCount() { let n = 0; for (const r of this.rooms.values()) if (!r.finished) n++; return n; }

  /** walls はテスト専用（HTTPからは渡さない） */
  async createCpuMatch(acc: Account, body: Record<string, unknown>, walls?: number[][]) {
    if (this.activeMatchOf(acc.id)) throw err(409, 'in_match', '対局中です。');
    const players = body.players === 3 ? 3 : 4;
    const rules = sanitizeRules(players, body.length, (body.rules ?? {}) as Record<string, unknown>);
    const cpus = Array.isArray(body.cpus) ? body.cpus : [];
    const seats = [await this.humanSeat(acc)];
    if (this.activeMatchOf(acc.id)) throw err(409, 'in_match', '対局中です。');
    for (let i = 1; i < players; i++) seats.push(this.cpuSeat(cpus[i - 1], i));
    return this.createGame('cpu', rules, seats, false, walls);
  }

  // ---------- 段位戦マッチング ----------
  async joinQueue(acc: Account, players: 3 | 4, length: 'tonpuu' | 'hanchan') {
    if (this.activeMatchOf(acc.id)) throw err(409, 'in_match', '対局中です。');
    this.leaveQueue(acc.id);
    const key = `${players}:${length}`;
    const q = this.queues.get(key) ?? [];
    q.push(acc.id);
    this.queues.set(key, q);
    if (q.length >= players) {
      const ids = q.splice(0, players);
      this.resetFillTimer(key, players, length);
      const seats: FriendRoomSeat[] = [];
      for (const id of ids) {
        const a = (await this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id)) as unknown as Account;
        seats.push(await this.humanSeat(a));
      }
      const room = await this.createGame('ranked', makeRules(players, { ...settings().rules, length }), seats, false);
      return { status: 'matched', matchId: room.id };
    }
    if (!this.fillTimers.has(key)) this.resetFillTimer(key, players, length);
    return { status: 'waiting', waiting: q.length, need: players };
  }

  private resetFillTimer(key: string, players: 3 | 4, length: 'tonpuu' | 'hanchan') {
    const t = this.fillTimers.get(key);
    if (t) clearTimeout(t);
    this.fillTimers.delete(key);
    if (!this.queues.get(key)?.length) return;
    this.fillTimers.set(key, setTimeout(() => {
      this.fillTimers.delete(key);
      void this.fillWithBots(key, players, length).catch(() => undefined);
    }, this.botFillMs));
  }

  /** 待機中の人間（最大 players 人）を取り出し、残り席を実力相当のボットで埋めて段位戦を開始 */
  private async fillWithBots(key: string, players: 3 | 4, length: 'tonpuu' | 'hanchan') {
    const q = this.queues.get(key) ?? [];
    const ids = q.splice(0, players).filter((id) => !this.activeMatchOf(id));
    this.resetFillTimer(key, players, length);
    if (!ids.length) return;
    const seats: FriendRoomSeat[] = [];
    let tierSum = 0;
    for (const id of ids) {
      const a = (await this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id)) as unknown as Account;
      seats.push(await this.humanSeat(a));
      const rp = await this.db.prepare('SELECT tier FROM rank_profiles WHERE account_id = ? AND players = ? AND season_id = ?').get(id, players, CURRENT_SEASON) as { tier: number } | undefined;
      tierSum += rp?.tier ?? 0;
    }
    const level = botLevelForTier(tierSum / ids.length);
    const used = new Set(seats.map((s) => s.name));
    while (seats.length < players) seats.push(this.rankedBotSeat(level, used));
    try {
      await this.createGame('ranked', makeRules(players, { ...settings().rules, length }), seats, false);
    } catch (e) {
      for (const id of ids) this.push(id, { t: 'queueError', message: (e as Error).message });
    }
  }

  /** 段位戦ボット: プレイヤーと同じ見た目（CPU表記なし）。強さは内部設定のみ */
  private rankedBotSeat(level: number, used: Set<string>): FriendRoomSeat {
    const lv = Math.max(1, Math.min(MAX_LEVEL, level + randomInt(3) - 1));
    const pers = Object.keys(PERSONALITIES) as PersonalityId[];
    let name = '';
    do name = botName(used); while (used.has(name));
    used.add(name);
    const ch = CHARACTERS[randomInt(CHARACTERS.length)];
    return { accountId: null, publicId: null, name, characterId: ch.id, costumeId: `${ch.id}_default`, cpu: { level: lv, personality: pers[randomInt(pers.length)] } };
  }

  leaveQueue(accountId: number) {
    for (const [key, q] of this.queues) {
      const i = q.indexOf(accountId);
      if (i < 0) continue;
      q.splice(i, 1);
      if (!q.length) { const t = this.fillTimers.get(key); if (t) clearTimeout(t); this.fillTimers.delete(key); }
    }
  }

  // ---------- 友人戦 ----------
  async createFriendRoom(acc: Account, body: Record<string, unknown>) {
    const players = body.players === 3 ? 3 : 4;
    const rules = sanitizeRules(players, body.length, (body.rules ?? {}) as Record<string, unknown>);
    let code = randCode(6);
    while (this.friendRooms.has(code)) code = randCode(6);
    const room: FriendRoom = {
      code, hostId: acc.id, password: typeof body.password === 'string' && body.password ? body.password.slice(0, 32) : null,
      players, length: rules.length, rules, allowSpectate: body.allowSpectate !== false,
      seats: new Array(players).fill(null), matchId: null, chat: [], createdAt: Date.now(),
    };
    room.seats[0] = await this.humanSeat(acc);
    this.friendRooms.set(code, room);
    return this.roomPublic(room);
  }

  roomPublic(r: FriendRoom) {
    return { code: r.code, hostPublicId: r.seats.find((s) => s?.accountId === r.hostId)?.publicId ?? null, hasPassword: !!r.password, players: r.players, length: r.length, rules: r.rules, allowSpectate: r.allowSpectate, seats: r.seats.map((s) => (s ? { name: s.name, publicId: s.publicId, characterId: s.characterId, cpu: s.cpu } : null)), matchId: r.matchId, chat: r.chat.slice(-50) };
  }

  private room(code: string) {
    const r = this.friendRooms.get(String(code).toUpperCase());
    if (!r) throw err(404, 'room_not_found', MSG.room);
    return r;
  }

  private broadcastRoom(r: FriendRoom) {
    const pub = this.roomPublic(r);
    for (const s of r.seats) if (s?.accountId) this.push(s.accountId, { t: 'room', room: pub });
  }

  async joinFriendRoom(acc: Account, code: string, password?: string) {
    const seat = await this.humanSeat(acc);
    const r = this.room(code);
    if (r.matchId) throw err(409, 'started', '対局はすでに開始しています。');
    if (r.password && r.password !== password) throw err(403, 'bad_password', 'パスワードが違います。');
    if (r.seats.some((s) => s?.accountId === acc.id)) return this.roomPublic(r);
    const i = r.seats.findIndex((s) => s === null);
    if (i < 0) throw err(409, 'full', 'ルームが満員です。');
    r.seats[i] = seat;
    this.broadcastRoom(r);
    return this.roomPublic(r);
  }

  leaveFriendRoom(acc: Account, code: string) {
    const r = this.room(code);
    const i = r.seats.findIndex((s) => s?.accountId === acc.id);
    if (i >= 0 && !r.matchId) r.seats[i] = null;
    if (r.hostId === acc.id || r.seats.every((s) => !s || s.cpu)) { this.friendRooms.delete(r.code); for (const s of r.seats) if (s?.accountId) this.push(s.accountId, { t: 'roomClosed', code: r.code }); }
    else this.broadcastRoom(r);
  }

  setRoomCpu(acc: Account, code: string, seatIdx: number, cpu: unknown | null) {
    const r = this.room(code);
    if (r.hostId !== acc.id) throw err(403, 'not_host', 'ホストのみ操作できます。');
    if (r.matchId || !(seatIdx >= 0 && seatIdx < r.players)) throw err(400, 'invalid', MSG.invalid);
    const cur = r.seats[seatIdx];
    if (cur && !cur.cpu) throw err(409, 'occupied', 'その席にはプレイヤーがいます。');
    r.seats[seatIdx] = cpu === null ? null : this.cpuSeat(cpu, seatIdx);
    this.broadcastRoom(r);
    return this.roomPublic(r);
  }

  /** fill: 空席に補充するCPUの設定（強さ・性格。省略時は Lv8・バランス）（D-087） */
  async startFriendRoom(acc: Account, code: string, fillCpu: boolean, fill?: unknown) {
    const r = this.room(code);
    if (r.hostId !== acc.id) throw err(403, 'not_host', 'ホストのみ操作できます。');
    if (r.matchId) throw err(409, 'started', '対局はすでに開始しています。');
    for (let i = 0; i < r.players; i++) if (!r.seats[i]) {
      if (!fillCpu) throw err(400, 'not_full', '席が埋まっていません。');
      const f = (fill && typeof fill === 'object' ? fill : {}) as Record<string, unknown>;
      r.seats[i] = this.cpuSeat({ level: f.level ?? 8, personality: f.personality }, i);
    }
    for (const s of r.seats) if (s?.accountId && this.activeMatchOf(s.accountId)) throw err(409, 'in_match', `${s.name}さんは対局中です。`);
    r.matchId = 'starting';
    let game: GameRoom;
    try { game = await this.createGame('friend', r.rules, r.seats as FriendRoomSeat[], r.allowSpectate); } catch (e) { r.matchId = null; throw e; }
    r.matchId = game.id;
    this.broadcastRoom(r);
    return { matchId: game.id };
  }

  roomChat(acc: Account, code: string, content: { type: string; content: string }) {
    const r = this.room(code);
    if (!r.seats.some((s) => s?.accountId === acc.id)) throw err(403, 'not_member', MSG.invalid);
    r.chat.push({ name: acc.display_name, ...content, at: Date.now() });
    if (r.chat.length > 100) r.chat.shift();
    this.broadcastRoom(r);
  }

  async invite(acc: Account, code: string, targetId: number) {
    const r = this.room(code);
    await notify(this.db, targetId, 'room_invite', { code: r.code, from: acc.public_id, name: acc.display_name });
  }

  // ---------- 終局後の保存・報酬 ----------
  async persist(room: GameRoom) {
    const rec = room.game.record;
    const verify = replayRecord(JSON.parse(JSON.stringify(rec)));
    const final = room.game.final!;
    try {
      await tx(this.db, async () => {
        await this.db.prepare("UPDATE matches SET status = 'finished', ended_at = ? WHERE id = ?").run(Date.now(), room.id);
        await this.db.prepare('INSERT INTO replays (match_id, replay_version, event_data, verified, created_at) VALUES (?,?,?,?,?)').run(room.id, rec.version, JSON.stringify({ ...rec, cpuReasons: room.cpuLog }), verify.ok ? 1 : 0, Date.now());
        for (const [seat, s] of room.seats.entries()) {
          const f = final.find((x) => x.seat === seat)!;
          let stats: unknown = null;
          if (s.accountId !== null) stats = analyzeRecord(rec, seat).stats;
          await this.db.prepare('INSERT INTO match_players (match_id, seat, account_id, cpu_config, character_id, display_name, starting_points, final_points, final_score, rank, stats) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
            .run(room.id, seat, s.accountId, s.cpu ? JSON.stringify(s.cpu) : null, s.characterId, s.name, room.rules.startPoints, f.points, f.score, f.rank, stats ? JSON.stringify(stats) : null);
          if (s.accountId === null || !verify.ok) continue;
          const st = stats as { riichi: number; wins: number };
          const manualRatio = s.manualDecisions / Math.max(1, s.manualDecisions + s.autoDecisions);
          const active = manualRatio >= 0.5;
          const rewards: Record<string, unknown> = { cc: 0 };
          if (active) {
            const amount = room.mode === 'cpu' || room.mode === 'ranked' ? battleReward(f.points, room.rules.startPoints) : undefined;
            rewards.cc = await rewardGameCompletion(this.db, s.accountId, room.id, amount);
            await recordMissionEvent(this.db, s.accountId, 'game');
            await recordMissionEvent(this.db, s.accountId, 'riichi', st.riichi);
            await recordMissionEvent(this.db, s.accountId, 'win', st.wins);
            if (room.mode === 'cpu') await recordMissionEvent(this.db, s.accountId, 'cpuGame');
            if (room.mode === 'friend') await recordMissionEvent(this.db, s.accountId, 'friendGame');
            if (room.mode === 'ranked') await recordMissionEvent(this.db, s.accountId, 'rankGame');
          }
          if (room.mode === 'ranked') {
            const players = room.rules.players;
            const cur = (await this.db.prepare('SELECT tier, points, peak_tier, games FROM rank_profiles WHERE account_id = ? AND players = ? AND season_id = ?').get(s.accountId, players, CURRENT_SEASON) as { tier: number; points: number; peak_tier: number; games: number } | undefined) ?? { tier: 0, points: 0, peak_tier: 0, games: 0 };
            const delta = rankPointDelta(players, room.rules.length, f.rank, f.points, room.rules.returnPoints, cur.tier, settings().rank);
            const next = applyRankPoints(cur.tier, cur.points, delta);
            await this.db.prepare('INSERT INTO rank_profiles (account_id, players, season_id, tier, points, peak_tier, games) VALUES (?,?,?,?,?,?,?) ON CONFLICT(account_id, players, season_id) DO UPDATE SET tier=excluded.tier, points=excluded.points, peak_tier=excluded.peak_tier, games=excluded.games')
              .run(s.accountId, players, CURRENT_SEASON, next.tier, next.points, Math.max(cur.peak_tier, next.tier), cur.games + 1);
            rewards.rankDelta = delta; rewards.rankChange = next.change;
          }
          this.push(s.accountId, { t: 'rewards', matchId: room.id, ...rewards });
        }
      });
    } catch (e) {
      console.error('persist failed', room.id, (e as Error).message);
    }
    // 終了した対局はしばらく保持（結果画面・再接続用）
    setTimeout(() => { room.dispose(); this.rooms.delete(room.id); }, 10 * 60_000).unref?.();
  }
}

import { randomInt } from 'node:crypto';
import { Action, Game, RuleConfig, Round, IllegalAction } from '@mc/engine';
import { CpuConfig, decide, roundLabel } from '@mc/ai';

export type MatchMode = 'cpu' | 'friend' | 'ranked' | 'event';

export interface SeatInfo {
  accountId: number | null;
  publicId: string | null;
  name: string;
  characterId: string;
  costumeId: string;
  cpu: CpuConfig | null;
  connected: boolean;
  consecutiveTimeouts: number;
  manualDecisions: number;
  autoDecisions: number;
  /** 対局開始時点の装備アクション演出（途中変更は反映しない）。D-054 */
  fx?: Record<string, string>;
}

export interface Listener { accountId: number | null; send: (msg: unknown) => void; blocked?: Set<number> }

export interface RoomTiming { turnMs: number; callMs: number; awayMs: number; cpuMinMs: number; cpuMaxMs: number; roundEndMs: number }
export const DEFAULT_TIMING: RoomTiming = { turnMs: 20000, callMs: 10000, awayMs: 3000, cpuMinMs: 500, cpuMaxMs: 1100, roundEndMs: 8500 };

export type PublicEvent =
  | { i: number; t: 'draw'; seat: number; rinshan: boolean }
  | { i: number; t: 'discard'; seat: number; tile: number; riichi: boolean; tsumogiri: boolean; di: number }
  | { i: number; t: 'riichi'; seat: number }
  | { i: number; t: 'dora' }
  | { i: number; t: 'call'; seat: number; meld: { type: string; tiles: number[]; called?: number; from?: number }; mi: number };

/** 局のイベント列 → 演出用の公開イベント（非公開情報を含めない純粋関数） */
export function publicEventList(events: Round['events']): PublicEvent[] {
    const out: PublicEvent[] = [];
    const dc = [0, 0, 0, 0];
    const meldKinds: number[][] = [[], [], [], []];
    events.forEach((e, i) => {
      switch (e.t) {
        case 'draw': out.push({ i, t: 'draw', seat: e.seat, rinshan: e.rinshan }); break;
        case 'discard': out.push({ i, t: 'discard', seat: e.seat, tile: e.tile, riichi: e.riichi, tsumogiri: e.tsumogiri, di: dc[e.seat]++ }); break;
        case 'riichiAccepted': out.push({ i, t: 'riichi', seat: e.seat }); break;
        case 'dora': out.push({ i, t: 'dora' }); break;
        case 'call': {
          const k = Math.floor(e.meld.tiles[0] / 4);
          let mi: number;
          if (e.meld.type === 'kakan') mi = meldKinds[e.seat].indexOf(k);
          else { mi = meldKinds[e.seat].length; meldKinds[e.seat].push(k); }
          out.push({ i, t: 'call', seat: e.seat, meld: { ...e.meld, tiles: e.meld.tiles.slice() }, mi });
          break;
        }
      }
    });
  return out;
}

export interface ChatEntry { seat: number | null; name: string; accountId: number | null; type: string; content: string; at: number }

/**
 * サーバー権威型の対局ルーム。牌山・手牌はここだけが保持し、各席には自席視点の情報のみ送る。
 */
export class GameRoom {
  readonly game: Game;
  decisionId = 0;
  private lastPendingRef: unknown = null;
  private lastRound: Round | null = null;
  private timers = new Map<number, NodeJS.Timeout>();
  private deadlines = new Map<number, number>();
  private roundTimer: NodeJS.Timeout | null = null;
  listeners = new Set<Listener>();
  chatLog: ChatEntry[] = [];
  /** CPU の判断理由（対局後の CPU 思考説明用。対局中は送信しない） */
  cpuLog: { round: number; action: number; seat: number; reasons: string[] }[] = [];
  finished = false;
  readonly startedAt = Date.now();
  endedAt: number | null = null;
  private cpuRand = () => randomInt(1_000_000) / 1_000_000;

  constructor(
    readonly id: string,
    readonly mode: MatchMode,
    readonly rules: RuleConfig,
    readonly seats: SeatInfo[],
    readonly opts: { allowSpectate: boolean; timing?: RoomTiming; onEnd?: (room: GameRoom) => void; walls?: number[][] },
  ) {
    this.game = new Game(rules, opts.walls ?? randomInt);
  }

  get timing() { return this.opts.timing ?? DEFAULT_TIMING; }

  seatOf(accountId: number | null): number | null {
    if (accountId === null) return null;
    const i = this.seats.findIndex((s) => s.accountId === accountId);
    return i < 0 ? null : i;
  }

  start() { this.step(); }

  private clearTimers() {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.deadlines.clear();
  }

  dispose() {
    this.clearTimers();
    if (this.roundTimer) clearTimeout(this.roundTimer);
  }

  /** 状態変化後の処理: 次の意思決定を待つ / 局終了 / 終局 */
  private step() {
    if (this.finished) return;
    const round = this.game.round;
    if (round.phase === 'ended') {
      this.clearTimers();
      this.decisionId++;
      this.broadcast();
      if (this.roundTimer) return;
      const delay = this.seats.every((s) => s.cpu || !s.connected) ? Math.min(800, this.timing.roundEndMs) : this.timing.roundEndMs;
      this.roundTimer = setTimeout(() => {
        this.roundTimer = null;
        this.game.advance();
        if (this.game.finished) this.finish();
        else this.step();
      }, delay);
      return;
    }
    if (round.pending !== this.lastPendingRef || round !== this.lastRound) {
      this.lastPendingRef = round.pending;
      this.lastRound = round;
      this.decisionId++;
      this.clearTimers();
      for (const seat of round.pendingSeats()) this.schedule(seat);
    }
    this.broadcast();
  }

  private schedule(seat: number) {
    const s = this.seats[seat];
    const did = this.decisionId;
    if (s.cpu) {
      const { cpuMinMs, cpuMaxMs } = this.timing;
      const span = Math.max(1, cpuMaxMs - cpuMinMs);
      // 段位戦ボットは人間らしい思考時間（約0.9〜3.2秒）
      const delay = this.mode === 'ranked' ? Math.round(cpuMinMs * 1.8) + randomInt(span * 4) : cpuMinMs + randomInt(span);
      this.timers.set(seat, setTimeout(() => this.cpuAct(seat, did), delay));
      return;
    }
    const base = this.game.round.phase === 'turn' ? this.timing.turnMs : this.timing.callMs;
    const ms = s.consecutiveTimeouts >= 2 || !s.connected ? this.timing.awayMs : base;
    this.deadlines.set(seat, Date.now() + ms);
    this.timers.set(seat, setTimeout(() => this.timeout(seat, did), ms));
  }

  private cpuAct(seat: number, did: number) {
    if (did !== this.decisionId || this.finished) return;
    const r = this.game.round;
    if (!r.pendingSeats().includes(seat)) return;
    const d = decide(r.view(seat), seat, this.rules, this.seats[seat].cpu!, this.cpuRand, { allLast: this.game.isAllLast() });
    if (d.action.type !== 'pass') this.cpuLog.push({ round: this.game.record.rounds.length - 1, action: r.actionLog.length, seat, reasons: d.reasons.map((x) => x.text) });
    this.applyInternal(seat, d.action);
  }

  /** 時間切れ: 全員共通ルール（ツモ切り / パス） */
  private timeout(seat: number, did: number) {
    if (did !== this.decisionId || this.finished) return;
    const r = this.game.round;
    if (!r.pendingSeats().includes(seat)) return;
    const s = this.seats[seat];
    s.consecutiveTimeouts++;
    s.autoDecisions++;
    this.applyInternal(seat, autoAction(r, seat));
  }

  private applyInternal(seat: number, action: Action) {
    this.timers.delete(seat);
    this.deadlines.delete(seat);
    this.game.round.apply(seat, action);
    this.step();
  }

  /** クライアントからの操作。decisionId 不一致・手番外・不正手は拒否し状態は変化しない */
  submit(accountId: number, decisionId: number, action: Action): { ok: true } | { ok: false; code: string; message: string } {
    if (this.finished) return { ok: false, code: 'finished', message: '対局はすでに終了しています。' };
    const seat = this.seatOf(accountId);
    if (seat === null) return { ok: false, code: 'not_player', message: 'この操作は現在実行できません。' };
    if (decisionId !== this.decisionId) return { ok: false, code: 'stale', message: 'すでに処理済みの操作です。' };
    const r = this.game.round;
    if (!r.pendingSeats().includes(seat)) return { ok: false, code: 'not_your_turn', message: 'この操作は現在実行できません。' };
    if (!action || typeof action !== 'object' || typeof (action as Action).type !== 'string') return { ok: false, code: 'invalid', message: 'この操作は現在実行できません。' };
    try {
      const s = this.seats[seat];
      s.consecutiveTimeouts = 0;
      s.manualDecisions++;
      this.applyInternal(seat, action);
      return { ok: true };
    } catch (e) {
      if (e instanceof IllegalAction) return { ok: false, code: 'illegal', message: 'この操作は現在実行できません。' };
      throw e;
    }
  }

  setConnected(accountId: number, connected: boolean) {
    const seat = this.seatOf(accountId);
    if (seat === null) return;
    this.seats[seat].connected = connected;
    this.broadcast();
  }

  private finish() {
    this.finished = true;
    this.endedAt = Date.now();
    this.clearTimers();
    this.broadcast();
    this.opts.onEnd?.(this);
  }

  private evCache: { round: unknown; len: number; list: PublicEvent[] } = { round: null, len: -1, list: [] };
  /**
   * 演出用の公開イベント列（対局ロジックで確定済みの行動のみ）。
   * ツモ牌・手牌など非公開情報は含めない。di=河の位置、mi=副露の位置。
   */
  publicEvents(): PublicEvent[] {
    const r = this.game.round;
    if (this.evCache.round === r && this.evCache.len === r.events.length) return this.evCache.list;
    const out = publicEventList(r.events);
    const list = out.slice(-24);
    this.evCache = { round: r, len: r.events.length, list };
    return list;
  }

  stateFor(accountId: number | null) {
    const seat = this.seatOf(accountId);
    const r = this.game.round;
    const view = r.view(seat);
    return {
      t: 'state', matchId: this.id, mode: this.mode, seat, decisionId: this.decisionId,
      deadline: seat !== null ? this.deadlines.get(seat) ?? null : null,
      serverTime: Date.now(),
      rules: this.rules,
      roundLabel: roundLabel(r.roundWind, r.roundNumber, r.honba),
      allLast: this.game.isAllLast(),
      players: this.seats.map((s) => ({ name: s.name, publicId: s.publicId, characterId: s.characterId, costumeId: s.costumeId, isCpu: this.mode === 'ranked' ? false : !!s.cpu, cpu: this.mode === 'ranked' ? null : s.cpu, connected: s.cpu ? true : s.connected, fx: s.fx ?? null })),
      view,
      finished: this.finished,
      startedAt: this.startedAt,
      endedAt: this.endedAt,
      final: this.game.final,
      ev: this.publicEvents(),
    };
  }

  broadcast() {
    for (const l of this.listeners) l.send(this.stateFor(l.accountId));
  }

  addChat(entry: ChatEntry) {
    this.chatLog.push(entry);
    if (this.chatLog.length > 200) this.chatLog.shift();
    for (const l of this.listeners) {
      if (entry.accountId !== null && l.blocked?.has(entry.accountId)) continue;
      l.send({ t: 'chat', matchId: this.id, ...entry, accountId: undefined });
    }
  }
}

export function autoAction(r: Round, seat: number): Action {
  const acts = r.legalActions(seat);
  if (r.phase === 'turn') {
    const tsumogiri = acts.find((a) => a.type === 'discard' && !a.riichi && a.tile === r.drawn);
    return tsumogiri ?? acts.find((a) => a.type === 'discard' && !a.riichi)!;
  }
  return { type: 'pass' };
}

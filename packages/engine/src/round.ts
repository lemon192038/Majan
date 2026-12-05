import { decompose, isAgari, waits as calcWaits, shanten } from './hand.js';
import { RuleConfig } from './rules.js';
import { Meld, ScoreResult, WinContext, isOpenMeld, isKan, nagashiResult, scoreHand } from './score.js';
import { EAST, TileId, TileKind, YAOCHU_KINDS, countsOf, isYaochu, kindOf, isWind } from './tiles.js';
import { DEAD_WALL_SIZE, doraIndicatorPos, uraIndicatorPos } from './wall.js';

export type Action =
  | { type: 'discard'; tile: TileId; riichi?: boolean }
  | { type: 'tsumo' }
  | { type: 'ankan'; kind: TileKind }
  | { type: 'kakan'; tile: TileId }
  | { type: 'kyuushu' }
  | { type: 'ron' }
  | { type: 'pon'; tiles: TileId[] }
  | { type: 'chi'; tiles: TileId[] }
  | { type: 'minkan' }
  | { type: 'pass' };

export interface DiscardInfo { tile: TileId; tsumogiri: boolean; riichi: boolean; calledBy?: number }

export interface PlayerState {
  hand: TileId[];
  melds: Meld[];
  discards: DiscardInfo[];
  riichi: boolean;
  doubleRiichi: boolean;
  ippatsu: boolean;
  furitenTemp: boolean;
  furitenRiichi: boolean;
  kuikaeForbidden: TileKind[];
  discardCount: number;
}

export type AbortReason = 'kyuushu' | 'suufon' | 'suucha' | 'suukan' | 'sancha';

export interface WinInfo {
  seat: number;
  from: number | null;
  winTile: TileId;
  hand: TileId[];
  melds: Meld[];
  score: ScoreResult;
  uraIndicators: TileKind[];
}

export interface RoundResult {
  type: 'win' | 'exhaustive' | 'abortive';
  wins: WinInfo[];
  abortReason?: AbortReason;
  tenpai: boolean[];
  nagashi: number[];
  deltas: number[];
  dealerContinues: boolean;
  /** 公開された手牌（和了者・聴牌者） */
  revealed: (TileId[] | null)[];
}

export interface RoundInit {
  rules: RuleConfig;
  wall: TileId[];
  dealer: number;
  roundWind: number; // 0=東 1=南 ...
  roundNumber: number; // 局 (0-based)
  honba: number;
  kyotaku: number;
  points: number[];
}

export type Phase = 'turn' | 'call' | 'chankan' | 'ended';

export type RoundEvent =
  | { t: 'deal'; dealer: number }
  | { t: 'draw'; seat: number; rinshan: boolean }
  | { t: 'discard'; seat: number; tile: TileId; riichi: boolean; tsumogiri: boolean }
  | { t: 'riichiAccepted'; seat: number }
  | { t: 'call'; seat: number; meld: Meld }
  | { t: 'dora'; indicator: TileKind }
  | { t: 'end'; result: RoundResult };

export class IllegalAction extends Error {}

export class Round {
  readonly rules: RuleConfig;
  readonly n: number;
  readonly wall: TileId[];
  readonly dealer: number;
  readonly roundWind: number;
  readonly roundNumber: number;
  readonly honba: number;
  kyotaku: number;
  points: number[];
  players: PlayerState[];
  drawPtr = 0;
  rinshanCount = 0;
  doraCount = 1;
  pendingDora = 0;
  turn: number;
  phase: Phase = 'turn';
  /** 現在のツモ牌（鳴き直後は null） */
  drawn: TileId | null = null;
  afterKan = false;
  firstGoAround = true;
  lastDiscard: { seat: number; tile: TileId } | null = null;
  /** 応答待ちの各席の合法手 */
  pending = new Map<number, Action[]>();
  responses = new Map<number, Action>();
  kakanPending: { seat: number; tile: TileId } | null = null;
  pendingRiichi: number | null = null;
  kanOwners: number[] = [];
  suukanAbortPending = false;
  result: RoundResult | null = null;
  events: RoundEvent[] = [];
  /** 自分の手番中に行った行動の履歴（再現用） */
  actionLog: { seat: number; action: Action }[] = [];

  constructor(init: RoundInit) {
    this.rules = init.rules;
    this.n = init.rules.players;
    this.wall = init.wall.slice();
    this.dealer = init.dealer;
    this.roundWind = init.roundWind;
    this.roundNumber = init.roundNumber;
    this.honba = init.honba;
    this.kyotaku = init.kyotaku;
    this.points = init.points.slice();
    this.players = Array.from({ length: this.n }, () => ({
      hand: [], melds: [], discards: [], riichi: false, doubleRiichi: false, ippatsu: false,
      furitenTemp: false, furitenRiichi: false, kuikaeForbidden: [], discardCount: 0,
    }));
    this.turn = this.dealer;
    // 配牌: 4枚×3 → 1枚ずつ
    for (let r = 0; r < 3; r++) for (let i = 0; i < this.n; i++) {
      const seat = (this.dealer + i) % this.n;
      for (let k = 0; k < 4; k++) this.players[seat].hand.push(this.wall[this.drawPtr++]);
    }
    for (let i = 0; i < this.n; i++) this.players[(this.dealer + i) % this.n].hand.push(this.wall[this.drawPtr++]);
    this.events.push({ t: 'deal', dealer: this.dealer });
    this.drawFor(this.dealer, false);
  }

  // ---------- 基本情報 ----------
  get dead(): TileId[] { return this.wall.slice(this.wall.length - DEAD_WALL_SIZE); }
  get liveEnd() { return this.wall.length - DEAD_WALL_SIZE - this.rinshanCount; }
  get liveRemaining() { return this.liveEnd - this.drawPtr; }
  doraIndicators(): TileKind[] {
    const d = this.dead;
    return Array.from({ length: this.doraCount }, (_, i) => kindOf(d[doraIndicatorPos(i)]));
  }
  uraIndicators(): TileKind[] {
    const d = this.dead;
    return Array.from({ length: this.doraCount }, (_, i) => kindOf(d[uraIndicatorPos(i)]));
  }
  seatWind(seat: number): TileKind { return EAST + ((seat - this.dealer + this.n) % this.n); }
  get roundWindKind(): TileKind { return EAST + this.roundWind; }
  isClosed(seat: number) { return this.players[seat].melds.every((m) => !isOpenMeld(m)); }
  private allowedKind = (k: TileKind) => !(this.n === 3 && k >= 1 && k <= 7);

  /** 13枚(3n+1)形での待ち */
  waitsOf(seat: number, hand = this.players[seat].hand): TileKind[] {
    return calcWaits(countsOf(hand.map(kindOf)), this.players[seat].melds.length, this.allowedKind);
  }

  private isFuriten(seat: number, waits: TileKind[]): boolean {
    const p = this.players[seat];
    if (p.furitenTemp || p.furitenRiichi) return true;
    return p.discards.some((d) => waits.includes(kindOf(d.tile)));
  }

  // ---------- ツモ ----------
  private drawFor(seat: number, rinshan: boolean) {
    const p = this.players[seat];
    let tile: TileId;
    if (rinshan) {
      tile = this.dead[this.rinshanCount];
      this.rinshanCount++;
    } else {
      tile = this.wall[this.drawPtr++];
    }
    p.hand.push(tile);
    this.drawn = tile;
    this.turn = seat;
    this.phase = 'turn';
    this.afterKan = rinshan;
    this.events.push({ t: 'draw', seat, rinshan });
    this.pending = new Map([[seat, this.computeTurnActions(seat)]]);
    this.responses.clear();
  }

  private winContext(seat: number, winTile: TileId, tsumo: boolean, closed: TileId[], extra: Partial<WinContext> = {}): WinContext {
    const p = this.players[seat];
    const noCalls = this.firstGoAround && p.discardCount === 0;
    return {
      closedTiles: closed, melds: p.melds, winTile, tsumo,
      seatWind: this.seatWind(seat), roundWind: this.roundWindKind, isDealer: seat === this.dealer,
      riichi: p.riichi, doubleRiichi: p.doubleRiichi, ippatsu: p.ippatsu,
      rinshan: tsumo && this.afterKan,
      haitei: tsumo && this.liveRemaining === 0 && !this.afterKan,
      houtei: !tsumo && this.liveRemaining === 0 && !extra.chankan,
      tenhou: tsumo && noCalls && seat === this.dealer && !this.afterKan,
      chiihou: tsumo && noCalls && seat !== this.dealer && !this.afterKan,
      doraIndicators: this.doraIndicators(), uraIndicators: this.uraIndicators(), rules: this.rules,
      ...extra,
    };
  }

  // ---------- 合法手の列挙 ----------
  computeTurnActions(seat: number): Action[] {
    const p = this.players[seat];
    const acts: Action[] = [];
    const afterCall = this.drawn === null;
    // 打牌
    if (p.riichi) {
      if (this.drawn !== null) acts.push({ type: 'discard', tile: this.drawn });
    } else {
      const seen = new Set<string>();
      for (const t of p.hand) {
        if (p.kuikaeForbidden.includes(kindOf(t))) continue;
        const key = this.discardKey(t);
        if (seen.has(key)) continue;
        seen.add(key);
        acts.push({ type: 'discard', tile: t });
      }
      // リーチ
      if (!afterCall && this.isClosed(seat) && this.points[seat] >= 1000 && this.liveRemaining >= this.n) {
        const rseen = new Set<string>();
        for (const t of p.hand) {
          const key = this.discardKey(t);
          if (rseen.has(key)) continue;
          const rest = p.hand.filter((x) => x !== t);
          if (shanten(countsOf(rest.map(kindOf)), p.melds.length) === 0 && this.waitsOf(seat, rest).length > 0) {
            rseen.add(key);
            acts.push({ type: 'discard', tile: t, riichi: true });
          }
        }
      }
    }
    if (afterCall) return acts;
    // ツモ和了
    const counts = countsOf(p.hand.map(kindOf));
    if (isAgari(counts, p.melds.length === 0) && this.drawn !== null) {
      if (scoreHand(this.winContext(seat, this.drawn, true, p.hand))) acts.push({ type: 'tsumo' });
    }
    // カン
    const totalKans = this.kanOwners.length;
    const kanAllowed = this.liveRemaining > 0 && totalKans < 4;
    if (kanAllowed) {
      for (let k = 0; k < 34; k++) {
        if (counts[k] !== 4) continue;
        if (p.riichi && !this.riichiAnkanOk(seat, k)) continue;
        acts.push({ type: 'ankan', kind: k });
      }
      if (!p.riichi) {
        for (const m of p.melds) {
          if (m.type !== 'pon') continue;
          const t = p.hand.find((x) => kindOf(x) === kindOf(m.tiles[0]));
          if (t !== undefined) acts.push({ type: 'kakan', tile: t });
        }
      }
    }
    // 九種九牌
    if (this.rules.abortiveDraws && this.firstGoAround && p.discardCount === 0) {
      if (YAOCHU_KINDS.filter((k) => counts[k] > 0).length >= 9) acts.push({ type: 'kyuushu' });
    }
    return acts;
  }

  /** リーチ後暗槓: ツモ牌で4枚目、待ち不変、全分解で刻子確定 (D-018) */
  private riichiAnkanOk(seat: number, k: TileKind): boolean {
    const p = this.players[seat];
    if (this.drawn === null || kindOf(this.drawn) !== k) return false;
    const before = p.hand.filter((x) => x !== this.drawn);
    const bc = countsOf(before.map(kindOf));
    const w1 = calcWaits(bc, p.melds.length, this.allowedKind);
    const ac = bc.slice(); ac[k] -= 3;
    const w2 = calcWaits(ac, p.melds.length + 1, this.allowedKind);
    if (w1.length !== w2.length || w1.some((x, i) => x !== w2[i])) return false;
    for (const w of w1) {
      const c = bc.slice(); c[w]++;
      const ds = decompose(c);
      if (ds.length === 0) return false; // 七対子等
      if (!ds.every((d) => d.sets.some((s) => s.type === 'trip' && s.kind === k))) return false;
    }
    return true;
  }

  private isRed(t: TileId) { return this.rules.aka && (t === 16 && this.n === 4 || t === 52 || t === 88); }

  private computeCallActions(seat: number, discarder: number, tile: TileId): Action[] {
    const p = this.players[seat];
    const acts: Action[] = [];
    const k = kindOf(tile);
    // ロン
    const w = this.waitsOf(seat);
    if (w.includes(k) && !this.isFuriten(seat, w)) {
      if (scoreHand(this.winContext(seat, tile, false, [...p.hand, tile]))) acts.push({ type: 'ron' });
    }
    const canCall = !p.riichi && this.liveRemaining > 0;
    if (canCall) {
      const same = p.hand.filter((x) => kindOf(x) === k);
      if (same.length >= 2) {
        const seen = new Set<string>();
        for (let i = 0; i < same.length; i++) for (let j = i + 1; j < same.length; j++) {
          const pair = [same[i], same[j]];
          const key = pair.map((x) => (this.isRed(x) ? 'r' : 'n')).sort().join('');
          if (seen.has(key)) continue;
          seen.add(key);
          if (this.callLeavesDiscard(seat, pair, 'pon', tile)) acts.push({ type: 'pon', tiles: pair });
        }
      }
      if (same.length >= 3 && this.kanOwners.length < 4) acts.push({ type: 'minkan' });
      if (this.n === 4 && seat === (discarder + 1) % this.n && k < 27) {
        const num = k % 9;
        const seen = new Set<string>();
        for (const [a, b] of [[-2, -1], [-1, 1], [1, 2]]) {
          const na = num + a, nb = num + b;
          if (na < 0 || nb > 8) continue;
          const ka = k + a, kb = k + b;
          const ta = p.hand.filter((x) => kindOf(x) === ka);
          const tb = p.hand.filter((x) => kindOf(x) === kb);
          for (const x of ta) for (const z of tb) {
            const key = `${ka}${this.isRed(x)}${kb}${this.isRed(z)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (this.callLeavesDiscard(seat, [x, z], 'chi', tile)) acts.push({ type: 'chi', tiles: [x, z] });
          }
        }
      }
    }
    if (acts.length) acts.push({ type: 'pass' });
    return acts;
  }

  /** 喰い替え禁止牌 */
  private kuikaeKinds(type: 'chi' | 'pon', handTiles: TileId[], called: TileId): TileKind[] {
    if (this.rules.kuikae) return [];
    const k = kindOf(called);
    if (type === 'pon') return [k];
    const ks = [...handTiles.map(kindOf), k].sort((a, b) => a - b);
    const out = [k];
    // 両面で鳴いた場合の筋の反対側
    if (k === ks[0] && (k % 9) + 3 <= 8) out.push(k + 3);
    if (k === ks[2] && (k % 9) - 3 >= 0) out.push(k - 3);
    return out;
  }

  private callLeavesDiscard(seat: number, used: TileId[], type: 'chi' | 'pon', called: TileId): boolean {
    const rest = this.players[seat].hand.filter((x) => !used.includes(x));
    const forb = this.kuikaeKinds(type, used, called);
    return rest.some((x) => !forb.includes(kindOf(x)));
  }

  // ---------- 外部API ----------
  legalActions(seat: number): Action[] { return this.pending.get(seat) ?? []; }
  pendingSeats(): number[] { return [...this.pending.keys()].filter((s) => !this.responses.has(s)); }

  /** 合法手を返す（打牌は同種・同属性の別IDも許容） */
  findLegal(seat: number, action: Action): Action | undefined {
    const legal = this.legalActions(seat);
    const exact = legal.find((a) => sameAction(a, action));
    if (exact || action.type !== 'discard') return exact;
    const p = this.players[seat];
    if (!p.hand.includes(action.tile)) return undefined;
    const key = this.discardKey(action.tile);
    const rep = legal.find((a) => a.type === 'discard' && !!a.riichi === !!action.riichi && this.discardKey(a.tile) === key);
    return rep ? { type: 'discard', tile: action.tile, riichi: !!action.riichi } : undefined;
  }

  private discardKey(t: TileId) { return `${kindOf(t)}:${t === this.drawn ? 'd' : ''}:${this.isRed(t) ? 'r' : ''}`; }

  apply(seat: number, action: Action): void {
    if (this.phase === 'ended') throw new IllegalAction('round ended');
    if (!this.pending.has(seat) || this.responses.has(seat)) throw new IllegalAction('not your decision');
    const legal = this.findLegal(seat, action);
    if (!legal) throw new IllegalAction(`illegal action ${JSON.stringify(action)}`);
    this.actionLog.push({ seat, action: legal });
    if (this.phase === 'turn') return this.applyTurn(seat, legal);
    this.responses.set(seat, legal);
    if (this.pendingSeats().length === 0) {
      if (this.phase === 'call') this.resolveCalls();
      else this.resolveChankan();
    }
  }

  // ---------- 手番行動 ----------
  private applyTurn(seat: number, a: Action) {
    const p = this.players[seat];
    switch (a.type) {
      case 'tsumo': return this.finishWins([{ seat, from: null, tile: this.drawn! }]);
      case 'kyuushu': return this.abort('kyuushu');
      case 'discard': return this.discard(seat, a.tile, !!a.riichi);
      case 'ankan': {
        const tiles = p.hand.filter((x) => kindOf(x) === a.kind);
        p.hand = p.hand.filter((x) => kindOf(x) !== a.kind);
        const meld: Meld = { type: 'ankan', tiles };
        p.melds.push(meld);
        this.registerKan(seat);
        this.events.push({ t: 'call', seat, meld: { ...meld, tiles: meld.tiles.slice() } });
        this.revealDora(this.pendingDora); this.pendingDora = 0;
        this.revealDora(1);
        return this.drawFor(seat, true);
      }
      case 'kakan': {
        const m = p.melds.find((x) => x.type === 'pon' && kindOf(x.tiles[0]) === kindOf(a.tile))!;
        p.hand = p.hand.filter((x) => x !== a.tile);
        m.type = 'kakan';
        m.tiles = [...m.tiles, a.tile];
        this.registerKan(seat);
        this.events.push({ t: 'call', seat, meld: { ...m, tiles: m.tiles.slice() } });
        this.revealDora(this.pendingDora); this.pendingDora = 0;
        this.pendingDora = 1;
        // 槍槓チェック
        this.kakanPending = { seat, tile: a.tile };
        const pend = new Map<number, Action[]>();
        for (let s = 0; s < this.n; s++) {
          if (s === seat) continue;
          const pl = this.players[s];
          const w = this.waitsOf(s);
          if (w.includes(kindOf(a.tile)) && !this.isFuriten(s, w) &&
            scoreHand(this.winContext(s, a.tile, false, [...pl.hand, a.tile], { chankan: true }))) {
            pend.set(s, [{ type: 'ron' }, { type: 'pass' }]);
          }
        }
        if (pend.size) { this.phase = 'chankan'; this.pending = pend; this.responses.clear(); return; }
        return this.afterKakan();
      }
      default: throw new IllegalAction('bad turn action');
    }
  }

  private registerKan(seat: number) {
    this.kanOwners.push(seat);
    this.firstGoAround = false;
    for (const pl of this.players) pl.ippatsu = false;
    if (this.kanOwners.length === 4 && new Set(this.kanOwners).size > 1 && this.rules.abortiveDraws) this.suukanAbortPending = true;
  }

  private revealDora(count: number) {
    for (let i = 0; i < count; i++) {
      if (this.doraCount >= 5) return;
      this.doraCount++;
      this.events.push({ t: 'dora', indicator: this.doraIndicators()[this.doraCount - 1] });
    }
  }

  private afterKakan() {
    this.kakanPending = null;
    this.drawFor(this.turn, true);
  }

  private discard(seat: number, tile: TileId, riichi: boolean) {
    const p = this.players[seat];
    const tsumogiri = tile === this.drawn;
    p.hand = p.hand.filter((x) => x !== tile);
    p.ippatsu = false; // 自分の打牌で一発消滅（リーチ成立時に再設定）
    p.furitenTemp = false;
    p.kuikaeForbidden = [];
    if (riichi) {
      p.riichi = true;
      if (this.firstGoAround && p.discardCount === 0) p.doubleRiichi = true;
      this.pendingRiichi = seat;
    }
    p.discards.push({ tile, tsumogiri, riichi });
    p.discardCount++;
    this.drawn = null;
    this.afterKan = false;
    this.lastDiscard = { seat, tile };
    this.events.push({ t: 'discard', seat, tile, riichi, tsumogiri });
    // 明槓・加槓のドラは打牌後に公開
    if (this.pendingDora) { this.revealDora(this.pendingDora); this.pendingDora = 0; }
    const pend = new Map<number, Action[]>();
    for (let s = 0; s < this.n; s++) {
      if (s === seat) continue;
      const acts = this.computeCallActions(s, seat, tile);
      if (acts.length) pend.set(s, acts);
    }
    this.phase = 'call';
    this.pending = pend;
    this.responses.clear();
    if (pend.size === 0) this.resolveCalls();
  }

  private markMissedWins(tile: TileId, exclude: Set<number>) {
    const k = kindOf(tile);
    for (let s = 0; s < this.n; s++) {
      if (exclude.has(s) || (this.lastDiscard && s === this.lastDiscard.seat)) continue;
      if (this.waitsOf(s).includes(k)) {
        this.players[s].furitenTemp = true;
        if (this.players[s].riichi) this.players[s].furitenRiichi = true;
      }
    }
  }

  private resolveCalls() {
    const { seat: from, tile } = this.lastDiscard!;
    const ronSeats = this.orderFrom(from).filter((s) => this.responses.get(s)?.type === 'ron');
    if (ronSeats.length) {
      if (ronSeats.length === 3 && this.n === 4 && this.rules.abortiveDraws) return this.abort('sancha');
      const winners = this.rules.multiRon === 'atamahane' ? ronSeats.slice(0, 1) : ronSeats;
      return this.finishWins(winners.map((s) => ({ seat: s, from, tile })));
    }
    this.markMissedWins(tile, new Set());
    // リーチ成立
    if (this.pendingRiichi !== null) {
      const rs = this.pendingRiichi;
      this.pendingRiichi = null;
      this.points[rs] -= 1000;
      this.kyotaku++;
      this.players[rs].ippatsu = true;
      this.events.push({ t: 'riichiAccepted', seat: rs });
      if (this.n === 4 && this.rules.abortiveDraws && this.players.every((p) => p.riichi)) return this.abort('suucha');
    }
    // 鳴き
    const callSeat = this.orderFrom(from).find((s) => ['pon', 'minkan'].includes(this.responses.get(s)?.type ?? ''))
      ?? this.orderFrom(from).find((s) => this.responses.get(s)?.type === 'chi');
    if (callSeat !== undefined) return this.applyCall(callSeat, from, tile, this.responses.get(callSeat)!);
    // 途中流局判定
    if (this.suukanAbortPending) return this.abort('suukan');
    if (this.rules.abortiveDraws && this.n === 4 && this.firstGoAround && this.players.every((p) => p.discardCount === 1)) {
      const ks = this.players.map((p) => kindOf(p.discards[0].tile));
      if (isWind(ks[0]) && ks.every((k) => k === ks[0])) return this.abort('suufon');
    }
    if (this.firstGoAround && this.players.every((p) => p.discardCount >= 1)) this.firstGoAround = false;
    if (this.liveRemaining <= 0) return this.exhaustiveDraw();
    this.drawFor((from + 1) % this.n, false);
  }

  private applyCall(seat: number, from: number, tile: TileId, a: Action) {
    const p = this.players[seat];
    const fromP = this.players[from];
    fromP.discards[fromP.discards.length - 1].calledBy = seat;
    this.firstGoAround = false;
    for (const pl of this.players) pl.ippatsu = false;
    let meld: Meld;
    if (a.type === 'minkan') {
      const used = p.hand.filter((x) => kindOf(x) === kindOf(tile));
      p.hand = p.hand.filter((x) => kindOf(x) !== kindOf(tile));
      meld = { type: 'minkan', tiles: [...used, tile], called: tile, from };
      p.melds.push(meld);
      this.registerKan(seat);
      this.events.push({ t: 'call', seat, meld: { ...meld, tiles: meld.tiles.slice() } });
      this.pendingDora += 1;
      return this.drawFor(seat, true);
    }
    const used = (a as { tiles: TileId[] }).tiles;
    p.hand = p.hand.filter((x) => !used.includes(x));
    meld = { type: a.type as 'chi' | 'pon', tiles: [...used, tile], called: tile, from };
    p.melds.push(meld);
    p.kuikaeForbidden = this.kuikaeKinds(a.type as 'chi' | 'pon', used, tile);
    this.events.push({ t: 'call', seat, meld: { ...meld, tiles: meld.tiles.slice() } });
    this.turn = seat;
    this.phase = 'turn';
    this.drawn = null;
    this.afterKan = false;
    this.pending = new Map([[seat, this.computeTurnActions(seat)]]);
    this.responses.clear();
  }

  private resolveChankan() {
    const { seat, tile } = this.kakanPending!;
    const ronSeats = this.orderFrom(seat).filter((s) => this.responses.get(s)?.type === 'ron');
    if (ronSeats.length) {
      if (ronSeats.length === 3 && this.n === 4 && this.rules.abortiveDraws) return this.abort('sancha');
      const winners = this.rules.multiRon === 'atamahane' ? ronSeats.slice(0, 1) : ronSeats;
      return this.finishWins(winners.map((s) => ({ seat: s, from: seat, tile, chankan: true })));
    }
    this.lastDiscard = { seat, tile };
    this.markMissedWins(tile, new Set());
    this.lastDiscard = null;
    this.afterKakan();
  }

  private orderFrom(seat: number): number[] {
    return Array.from({ length: this.n - 1 }, (_, i) => (seat + 1 + i) % this.n);
  }

  // ---------- 終局処理 ----------
  private finishWins(wins: { seat: number; from: number | null; tile: TileId; chankan?: boolean }[]) {
    const deltas = new Array(this.n).fill(0);
    const infos: WinInfo[] = [];
    const revealed: (TileId[] | null)[] = new Array(this.n).fill(null);
    // 和了牌でリーチ宣言牌がロンされた場合はリーチ不成立（供託なし）
    this.pendingRiichi = null;
    const honbaPer = this.rules.honbaValue / 3;
    wins.forEach((w, idx) => {
      const p = this.players[w.seat];
      const closed = w.from === null ? p.hand.slice() : [...p.hand, w.tile];
      const ctx = this.winContext(w.seat, w.tile, w.from === null, closed, w.chankan ? { chankan: true, houtei: false } : {});
      const score = scoreHand(ctx)!;
      const first = idx === 0;
      const honba = first ? this.honba : 0;
      if (w.from === null) {
        for (let s = 0; s < this.n; s++) {
          if (s === w.seat) continue;
          const pay = (s === this.dealer || w.seat === this.dealer ? score.tsumoDealer : score.tsumoNonDealer) + honba * honbaPer;
          deltas[s] -= pay; deltas[w.seat] += pay;
        }
      } else {
        const pay = score.ron + honba * this.rules.honbaValue;
        deltas[w.from] -= pay; deltas[w.seat] += pay;
      }
      if (first) { deltas[w.seat] += this.kyotaku * 1000; }
      infos.push({ seat: w.seat, from: w.from, winTile: w.tile, hand: closed, melds: p.melds.map((m) => ({ ...m })), score, uraIndicators: (p.riichi ? this.uraIndicators() : []) });
      revealed[w.seat] = closed;
    });
    this.kyotaku = 0;
    const dealerWon = wins.some((w) => w.seat === this.dealer);
    this.end({ type: 'win', wins: infos, tenpai: new Array(this.n).fill(false), nagashi: [], deltas, dealerContinues: dealerWon, revealed });
  }

  private abort(reason: AbortReason) {
    this.end({ type: 'abortive', abortReason: reason, wins: [], tenpai: new Array(this.n).fill(false), nagashi: [], deltas: new Array(this.n).fill(0), dealerContinues: true, revealed: new Array(this.n).fill(null) });
  }

  isTenpai(seat: number): boolean {
    const p = this.players[seat];
    const w = this.waitsOf(seat);
    const own = countsOf([...p.hand, ...p.melds.flatMap((m) => m.tiles)].map(kindOf));
    return w.some((k) => own[k] < 4);
  }

  private exhaustiveDraw() {
    const tenpai = this.players.map((_, s) => this.isTenpai(s));
    const deltas = new Array(this.n).fill(0);
    const nagashi: number[] = [];
    if (this.rules.nagashiMangan) {
      for (let s = 0; s < this.n; s++) {
        const p = this.players[s];
        if (p.discards.length && p.discards.every((d) => isYaochu(kindOf(d.tile)) && d.calledBy === undefined)) nagashi.push(s);
      }
    }
    if (nagashi.length) {
      for (const s of nagashi) {
        const r = nagashiResult(s === this.dealer);
        for (let o = 0; o < this.n; o++) {
          if (o === s) continue;
          const pay = o === this.dealer || s === this.dealer ? r.tsumoDealer : r.tsumoNonDealer;
          deltas[o] -= pay; deltas[s] += pay;
        }
      }
    } else {
      const t = tenpai.filter(Boolean).length;
      if (t > 0 && t < this.n) {
        const pen = this.rules.notenPenalty;
        for (let s = 0; s < this.n; s++) deltas[s] += tenpai[s] ? pen / t : -pen / (this.n - t);
      }
    }
    const revealed = this.players.map((p, s) => (tenpai[s] ? p.hand.slice() : null));
    this.end({ type: 'exhaustive', wins: [], tenpai, nagashi, deltas, dealerContinues: tenpai[this.dealer], revealed });
  }

  private end(result: RoundResult) {
    for (let s = 0; s < this.n; s++) this.points[s] += result.deltas[s];
    this.result = result;
    this.phase = 'ended';
    this.pending = new Map();
    this.responses.clear();
    this.events.push({ t: 'end', result });
  }

  // ---------- 情報公開 ----------
  /** 席 seat から見える情報のみ（他家手牌・牌山は含めない） */
  view(seat: number | null) {
    return {
      roundWind: this.roundWind, roundNumber: this.roundNumber, dealer: this.dealer, honba: this.honba, kyotaku: this.kyotaku,
      points: this.points.slice(), doraIndicators: this.doraIndicators(), wallRemaining: this.liveRemaining,
      turn: this.turn, phase: this.phase,
      lastDiscard: this.lastDiscard,
      players: this.players.map((p, s) => ({
        hand: s === seat ? p.hand.slice() : null,
        handCount: p.hand.length,
        drawn: s === seat && this.turn === s ? this.drawn : null,
        melds: p.melds.map((m) => ({ ...m, tiles: m.tiles.slice() })),
        discards: p.discards.map((d) => ({ ...d })),
        riichi: p.riichi,
        seatWind: this.seatWind(s),
      })),
      legalActions: seat === null ? [] : (this.responses.has(seat) ? [] : this.legalActions(seat)),
      result: this.result,
    };
  }
}

export type RoundView = ReturnType<Round['view']>;

export function sameAction(a: Action, b: Action): boolean {
  if (a.type !== b.type) return false;
  switch (a.type) {
    case 'discard': return a.tile === (b as typeof a).tile && !!a.riichi === !!(b as typeof a).riichi;
    case 'ankan': return a.kind === (b as typeof a).kind;
    case 'kakan': return a.tile === (b as typeof a).tile;
    case 'pon': case 'chi': {
      const x = [...a.tiles].sort(), y = [...(b as typeof a).tiles ?? []].sort();
      return x.length === y.length && x.every((v, i) => v === y[i]);
    }
    default: return true;
  }
}


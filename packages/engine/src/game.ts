import { RuleConfig } from './rules.js';
import { Action, Round, RoundResult } from './round.js';
import { TileId } from './tiles.js';
import { RandInt, buildTileSet, shuffle } from './wall.js';

export interface FinalStanding { seat: number; points: number; rank: number; score: number }

export interface GameRecordRound {
  wall: TileId[];
  dealer: number; roundWind: number; roundNumber: number; honba: number; kyotaku: number; points: number[];
  actions: { seat: number; action: Action }[];
  result: RoundResult | null;
}

/** 牌譜（再シミュレーション可能な記録） */
export interface GameRecord {
  version: 1;
  rules: RuleConfig;
  rounds: GameRecordRound[];
  final: FinalStanding[] | null;
}

/** 半荘/東風戦の進行管理 */
export class Game {
  readonly rules: RuleConfig;
  points: number[];
  roundWind = 0;
  roundNumber = 0;
  honba = 0;
  kyotaku = 0;
  round!: Round;
  finished = false;
  final: FinalStanding[] | null = null;
  record: GameRecord;
  private wallProvider: () => TileId[];

  constructor(rules: RuleConfig, randOrWalls: RandInt | TileId[][]) {
    this.rules = rules;
    this.points = new Array(rules.players).fill(rules.startPoints);
    const tiles = buildTileSet(rules);
    if (Array.isArray(randOrWalls)) {
      const walls = randOrWalls.slice();
      this.wallProvider = () => { const w = walls.shift(); if (!w) throw new Error('no more walls'); return w; };
    } else {
      this.wallProvider = () => shuffle(tiles, randOrWalls);
    }
    this.record = { version: 1, rules, rounds: [], final: null };
    this.startRound();
  }

  get dealer() { return this.roundNumber; }
  get lastRoundWind() { return this.rules.length === 'tonpuu' ? 0 : 1; }
  isAllLast() { return this.roundWind === this.lastRoundWind && this.roundNumber === this.rules.players - 1; }

  private startRound() {
    const wall = this.wallProvider();
    this.round = new Round({
      rules: this.rules, wall, dealer: this.dealer, roundWind: this.roundWind, roundNumber: this.roundNumber,
      honba: this.honba, kyotaku: this.kyotaku, points: this.points,
    });
    this.record.rounds.push({
      wall, dealer: this.dealer, roundWind: this.roundWind, roundNumber: this.roundNumber, honba: this.honba,
      kyotaku: this.kyotaku, points: this.points.slice(), actions: this.round.actionLog, result: null,
    });
  }

  apply(seat: number, action: Action) {
    if (this.finished) throw new Error('game finished');
    this.round.apply(seat, action);
  }

  /** 局が終わっていれば次局へ進める。進めた場合 true */
  advance(): boolean {
    if (this.finished || this.round.phase !== 'ended') return false;
    const r = this.round.result!;
    this.record.rounds[this.record.rounds.length - 1].result = r;
    this.points = this.round.points.slice();
    this.kyotaku = this.round.kyotaku;
    const renchan = r.dealerContinues;
    const dealerWonOrDraw = renchan || r.type !== 'win';
    this.honba = dealerWonOrDraw ? this.honba + 1 : 0;
    if (this.rules.tobi && this.points.some((p) => p < 0)) return this.finish();
    if (this.isAllLast()) {
      if (!renchan) return this.finish();
      if (this.rules.agariYame && r.type !== 'abortive' && this.rankOrder()[0] === this.dealer) return this.finish();
    }
    if (!renchan) {
      this.roundNumber++;
      if (this.roundNumber >= this.rules.players) { this.roundNumber = 0; this.roundWind++; }
      if (this.roundWind > this.lastRoundWind) return this.finish();
    }
    this.startRound();
    return true;
  }

  /** 順位（同点は起家=席0に近い順） */
  rankOrder(points = this.points): number[] {
    return points.map((p, s) => ({ p, s })).sort((a, b) => b.p - a.p || a.s - b.s).map((x) => x.s);
  }

  private finish(): boolean {
    const pts = this.points.slice();
    const order = this.rankOrder(pts);
    pts[order[0]] += this.kyotaku * 1000;
    this.kyotaku = 0;
    this.final = computeFinal(pts, this.rules);
    this.points = pts;
    this.finished = true;
    this.record.final = this.final;
    return false;
  }
}

/** 最終スコア: (素点-返し)/1000 + ウマ + オカ(1位) */
export function computeFinal(points: number[], rules: RuleConfig): FinalStanding[] {
  const order = points.map((p, s) => ({ p, s })).sort((a, b) => b.p - a.p || a.s - b.s).map((x) => x.s);
  const oka = ((rules.returnPoints - rules.startPoints) * rules.players) / 1000;
  const res: FinalStanding[] = [];
  order.forEach((seat, rank) => {
    const score = (points[seat] - rules.returnPoints) / 1000 + rules.uma[rank] + (rank === 0 ? oka : 0);
    res.push({ seat, points: points[seat], rank: rank + 1, score: Math.round(score * 10) / 10 });
  });
  return res.sort((a, b) => a.seat - b.seat);
}

/** 牌譜から対局を再構築し、記録された結果と一致するか検証する */
export function replayRecord(rec: GameRecord): { ok: boolean; game: Game; error?: string } {
  const game = new Game(rec.rules, rec.rounds.map((r) => r.wall));
  try {
    for (let i = 0; i < rec.rounds.length; i++) {
      for (const a of rec.rounds[i].actions.slice()) game.round.apply(a.seat, a.action);
      if (game.round.phase !== 'ended') return { ok: false, game, error: `round ${i} not ended` };
      const exp = rec.rounds[i].result;
      if (exp && JSON.stringify(exp.deltas) !== JSON.stringify(game.round.result!.deltas)) return { ok: false, game, error: `round ${i} deltas mismatch` };
      game.advance();
    }
  } catch (e) {
    return { ok: false, game, error: String(e) };
  }
  const ok = !rec.final || JSON.stringify(rec.final) === JSON.stringify(game.final);
  return { ok, game, error: ok ? undefined : 'final mismatch' };
}

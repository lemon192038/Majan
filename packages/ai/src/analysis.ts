import { Game, GameRecord, RoundView, TileId, TileKind, countsOf, kindOf, kindToJa, shanten } from '@mc/engine';
import { dangerAgainst, handMetrics, threats, visibleCounts } from './eval.js';
import { levelParams } from './params.js';

export interface DiscardReview {
  round: number;
  label: string;
  junme: number;
  hand: TileId[];
  drawn: TileId | null;
  discard: TileId;
  riichi: boolean;
  shantenBefore: number;
  shantenAfter: number;
  ukeire: number;
  bestTile: TileId;
  bestShanten: number;
  bestUkeire: number;
  danger: number;
  minDanger: number;
  threat: boolean;
  points: number[];
  publicInfo: { discards: TileId[][]; riichi: boolean[]; melds: number[]; dora: TileKind[] };
}

export interface KeyMoment {
  round: number;
  label: string;
  junme: number;
  kind: 'riichi' | 'dama' | 'call' | 'kan' | 'bigMove' | 'dealIn' | 'bigWin' | 'allLast' | 'dealer' | 'lateGame' | 'danger' | 'shantenChange' | 'skipWin';
  reason: string;
  actionIndex: number;
  hand: TileId[];
  discard?: TileId;
  points: number[];
}

export interface GameStats {
  rounds: number; wins: number; tsumo: number; ron: number; dealIns: number; riichi: number; calls: number; callRounds: number;
  maxWin: number; winTotal: number; dealInTotal: number; drawTenpai: number; drawNoten: number; exhaustive: number;
  dealerRounds: number; dealerWins: number; yaku: Record<string, number>; yakuman: number;
  winJunmeTotal: number;
}

export interface Advice { text: string; round: string; evidence: string }

export interface Analysis { stats: GameStats; reviews: DiscardReview[]; moments: KeyMoment[]; advice: Advice[] }

const WINDS = ['東', '南', '西', '北'];
export const roundLabel = (wind: number, num: number, honba: number) => `${WINDS[wind]}${num + 1}局 ${honba}本場`;

/** 牌譜を再シミュレーションし、指定席の打牌振り返り・統計・重要局面・改善アドバイスを生成 */
export function analyzeRecord(rec: GameRecord, seat: number): Analysis {
  const game = new Game(rec.rules, rec.rounds.map((r) => r.wall));
  const p = { ...levelParams(24), noise: 0, mistakeRate: 0 };
  const stats: GameStats = {
    rounds: 0, wins: 0, tsumo: 0, ron: 0, dealIns: 0, riichi: 0, calls: 0, callRounds: 0, maxWin: 0, winTotal: 0, dealInTotal: 0,
    drawTenpai: 0, drawNoten: 0, exhaustive: 0, dealerRounds: 0, dealerWins: 0, yaku: {}, yakuman: 0, winJunmeTotal: 0,
  };
  const reviews: DiscardReview[] = [];
  const moments: KeyMoment[] = [];
  const n = rec.rules.players;

  rec.rounds.forEach((rr, ri) => {
    const round = game.round;
    const label = roundLabel(rr.roundWind, rr.roundNumber, rr.honba);
    const allLast = game.isAllLast();
    stats.rounds++;
    if (rr.dealer === seat) stats.dealerRounds++;
    let called = false;
    rr.actions.forEach((act, ai) => {
      const junme = round.players[seat].discardCount + 1;
      if (act.seat === seat) {
        const view: RoundView = round.view(seat);
        const hand = view.players[seat].hand!;
        if (round.phase === 'turn' && act.action.type === 'discard') {
          const visible = visibleCounts(view, seat);
          const th = threats(view, seat, 3);
          const meldsN = view.players[seat].melds.length;
          const evals = view.legalActions.filter((a) => a.type === 'discard' && !a.riichi).map((a) => {
            const t = (a as { tile: TileId }).tile;
            const m = handMetrics(hand.filter((x) => x !== t).map(kindOf), meldsN, visible, rec.rules, p);
            const danger = th.reduce((d, x) => Math.max(d, x.level * dangerAgainst(kindOf(t), x.seat, view, visible, 3)), 0);
            return { t, m, danger };
          });
          const chosenT = act.action.tile;
          const chosen = evals.find((e) => kindOf(e.t) === kindOf(chosenT)) ?? {
            t: chosenT, m: handMetrics(hand.filter((x) => x !== chosenT).map(kindOf), meldsN, visible, rec.rules, p), danger: 0,
          };
          const best = evals.slice().sort((a, b) => a.m.shanten - b.m.shanten || b.m.ukeire - a.m.ukeire)[0] ?? chosen;
          const shBefore = shanten(countsOf(hand.map(kindOf)), meldsN);
          const review: DiscardReview = {
            round: ri, label, junme, hand: hand.slice(), drawn: view.players[seat].drawn, discard: chosenT, riichi: !!act.action.riichi,
            shantenBefore: shBefore, shantenAfter: chosen.m.shanten, ukeire: chosen.m.ukeire, bestTile: best.t, bestShanten: best.m.shanten,
            bestUkeire: best.m.ukeire, danger: chosen.danger, minDanger: Math.min(...evals.map((e) => e.danger), chosen.danger), threat: th.length > 0,
            points: view.points.slice(),
            publicInfo: { discards: view.players.map((pl) => pl.discards.map((d) => d.tile)), riichi: view.players.map((pl) => pl.riichi), melds: view.players.map((pl) => pl.melds.length), dora: view.doraIndicators },
          };
          reviews.push(review);
          const base = { round: ri, label, junme, actionIndex: ai, hand: hand.slice(), discard: chosenT, points: view.points.slice() };
          if (act.action.riichi) { stats.riichi++; moments.push({ ...base, kind: 'riichi', reason: `リーチ判断（待ち${chosen.m.ukeire}枚）` }); }
          else if (view.legalActions.some((a) => a.type === 'discard' && a.riichi)) moments.push({ ...base, kind: 'dama', reason: 'リーチ可能だったがダマを選択' });
          if (th.some((x) => x.level >= 1) && chosen.danger >= 0.5) moments.push({ ...base, kind: 'danger', reason: `他家リーチに対し危険度の高い牌（${kindToJa(kindOf(chosenT))}）を打牌` });
          if (chosen.m.shanten > best.m.shanten) moments.push({ ...base, kind: 'shantenChange', reason: `向聴数が${chosen.m.shanten - best.m.shanten}戻る選択（候補: ${kindToJa(kindOf(best.t))}）` });
          if (view.wallRemaining <= 4) moments.push({ ...base, kind: 'lateGame', reason: '流局直前の打牌判断' });
          if (allLast && moments.filter((m) => m.round === ri && m.kind === 'allLast').length === 0) moments.push({ ...base, kind: 'allLast', reason: 'オーラスの順位を左右する局面' });
        }
        if (['pon', 'chi', 'minkan'].includes(act.action.type)) {
          stats.calls++; called = true;
          moments.push({ round: ri, label, junme, actionIndex: ai, hand: hand.slice(), points: view.points.slice(), kind: 'call', reason: `${({ pon: 'ポン', chi: 'チー', minkan: '明槓' } as Record<string, string>)[act.action.type]}の判断` });
        }
        if (act.action.type === 'ankan' || act.action.type === 'kakan') moments.push({ round: ri, label, junme, actionIndex: ai, hand: hand.slice(), points: view.points.slice(), kind: 'kan', reason: 'カンの判断' });
        if (act.action.type === 'pass' && view.legalActions.some((a) => a.type === 'ron')) moments.push({ round: ri, label, junme, actionIndex: ai, hand: hand.slice(), points: view.points.slice(), kind: 'skipWin', reason: 'ロン和了を見送った' });
      }
      round.apply(act.seat, act.action);
    });
    if (called) stats.callRounds++;
    const res = round.result!;
    const lastIdx = rr.actions.length - 1;
    const endBase = { round: ri, label, junme: round.players[seat].discardCount, actionIndex: lastIdx, hand: round.players[seat].hand.slice(), points: rr.points.slice() };
    if (res.type === 'win') {
      for (const w of res.wins) {
        const pts = w.from === null ? (w.score.tsumoDealer + w.score.tsumoNonDealer * (n - 2)) : w.score.ron;
        if (w.seat === seat) {
          stats.wins++; stats.winTotal += res.deltas[seat]; stats.maxWin = Math.max(stats.maxWin, res.deltas[seat]);
          if (w.from === null) stats.tsumo++; else stats.ron++;
          if (rr.dealer === seat) stats.dealerWins++;
          stats.winJunmeTotal += round.players[seat].discardCount + 1;
          for (const y of w.score.yaku) stats.yaku[y.name] = (stats.yaku[y.name] ?? 0) + 1;
          if (w.score.yakuman) stats.yakuman++;
          if (w.score.base >= 2000) moments.push({ ...endBase, kind: 'bigWin', reason: `高打点の和了（${w.score.limit ?? ''} ${pts}点）` });
        }
        if (w.from === seat) {
          stats.dealIns++; stats.dealInTotal += -res.deltas[seat];
          moments.push({ ...endBase, kind: 'dealIn', reason: `放銃（${-res.deltas[seat]}点）` });
        }
      }
    } else if (res.type === 'exhaustive') {
      stats.exhaustive++;
      if (res.tenpai[seat]) stats.drawTenpai++; else stats.drawNoten++;
    }
    if (Math.abs(res.deltas[seat]) >= 8000) moments.push({ ...endBase, kind: 'bigMove', reason: `大きな点数移動（${res.deltas[seat] > 0 ? '+' : ''}${res.deltas[seat]}）` });
    if (rr.dealer === seat && res.deltas[seat] <= -5000) moments.push({ ...endBase, kind: 'dealer', reason: '親番での失点' });
    game.advance();
  });

  return { stats, reviews, moments: dedupeMoments(moments), advice: buildAdvice(reviews, stats) };
}

function dedupeMoments(ms: KeyMoment[]): KeyMoment[] {
  const seen = new Set<string>();
  return ms.filter((m) => { const k = `${m.round}:${m.actionIndex}:${m.kind}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** 根拠つき改善アドバイス（断定せず「候補」「可能性」と表現） */
export function buildAdvice(reviews: DiscardReview[], stats: GameStats): Advice[] {
  const out: Advice[] = [];
  for (const r of reviews) {
    if (out.length >= 8) break;
    if (!r.threat && r.shantenAfter === r.bestShanten && r.bestUkeire - r.ukeire >= 4) {
      out.push({ round: `${r.label} ${r.junme}巡目`, text: '受け入れ枚数が多い選択肢があった可能性があります',
        evidence: `打${kindToJa(kindOf(r.discard))}: 有効牌${r.ukeire}枚 / 候補 打${kindToJa(kindOf(r.bestTile))}: ${r.bestUkeire}枚` });
    } else if (!r.threat && r.shantenAfter > r.bestShanten) {
      out.push({ round: `${r.label} ${r.junme}巡目`, text: '向聴数を戻す選択でした。打点・役を狙う意図がなければ再検討の候補です',
        evidence: `打${kindToJa(kindOf(r.discard))}: ${r.shantenAfter}向聴 / 候補 打${kindToJa(kindOf(r.bestTile))}: ${r.bestShanten}向聴` });
    } else if (r.threat && r.shantenAfter >= 2 && r.danger - r.minDanger >= 0.4) {
      out.push({ round: `${r.label} ${r.junme}巡目`, text: '他家の攻撃に対して危険牌選択を見直せる可能性があります',
        evidence: `打${kindToJa(kindOf(r.discard))}（推定危険度 ${(r.danger * 100).toFixed(0)}%）より安全な候補がありました（${(r.minDanger * 100).toFixed(0)}%）` });
    }
  }
  if (stats.rounds >= 4 && stats.dealIns >= Math.max(2, stats.rounds * 0.3)) {
    out.push({ round: '全体', text: '放銃が多めでした。リーチ者への押し引きを見直す余地があるかもしれません', evidence: `${stats.rounds}局中 放銃${stats.dealIns}回（母数が少ないため参考値）` });
  }
  return out;
}

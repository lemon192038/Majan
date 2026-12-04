import {
  Action, RoundView, RuleConfig, TileId, TileKind, countsOf, isDragon, isHonor, isYaochu, kindOf, scoreHand, shanten, waits,
} from '@mc/engine';
import { HandMetrics, allowedFor, dangerAgainst, handMetrics, threats, valueEstimate, visibleCounts } from './eval.js';
import { CpuConfig, LevelParams, PERSONALITIES, Personality, levelParams } from './params.js';

export type ReasonCode = 'win' | 'shanten' | 'ukeire' | 'shape' | 'defense' | 'value' | 'placement' | 'riichi' | 'dama' | 'call' | 'skipCall' | 'kan' | 'kyuushu' | 'mistake' | 'only';

export interface Reason { code: ReasonCode; text: string }

export interface CandidateEval {
  tile: TileId;
  riichi: boolean;
  shanten: number;
  ukeire: number;
  goodShape: number;
  value: number;
  danger: number;
  score: number;
}

export interface Decision { action: Action; reasons: Reason[]; candidates?: CandidateEval[] }

export interface GameContext { allLast: boolean; rankOrder?: number[] }

const R = (code: ReasonCode, text: string): Reason => ({ code, text });

/**
 * CPU の意思決定。引数は対象席から見える情報（RoundView）だけであり、他家手牌・牌山は参照できない。
 */
export function decide(view: RoundView, seat: number, rules: RuleConfig, cfg: CpuConfig, rand: () => number = Math.random, game: GameContext = { allLast: false }): Decision {
  const acts = view.legalActions;
  if (acts.length === 0) throw new Error('no legal actions');
  const p = levelParams(cfg.level);
  const pers = PERSONALITIES[cfg.personality] ?? PERSONALITIES.balance;
  const win = acts.find((a) => a.type === 'tsumo' || a.type === 'ron');
  if (win) return { action: win, reasons: [R('win', '和了できるため')] };

  if (view.phase === 'turn') return decideTurn(view, seat, rules, p, pers, rand, game);
  return decideCall(view, seat, rules, p, pers, rand);
}

function situation(view: RoundView, seat: number, p: LevelParams, pers: Personality, game: GameContext) {
  const th = threats(view, seat, p.defenseModel);
  const maxThreat = th.reduce((a, b) => Math.max(a, b.level), 0);
  let placementDefense = 1, placementValue = 1;
  if (p.placementAware && game.allLast) {
    const pts = view.points;
    const order = pts.map((v, s) => ({ v, s })).sort((a, b) => b.v - a.v);
    const myRank = order.findIndex((x) => x.s === seat);
    if (myRank === 0 && order[0].v - order[1].v > 8000) placementDefense = 1.6; // トップ目は守備的
    if (myRank === order.length - 1) placementValue = 1 + 0.5 * pers.comeback; // ラス目は打点重視
  }
  return { th, maxThreat, placementDefense, placementValue };
}

function evalDiscards(view: RoundView, seat: number, rules: RuleConfig, p: LevelParams, pers: Personality, game: GameContext, rand: () => number, onlyRiichi = false) {
  const me = view.players[seat];
  const hand = me.hand!;
  const visible = visibleCounts(view, seat);
  const sit = situation(view, seat, p, pers, game);
  const out: CandidateEval[] = [];
  const meldTiles = me.melds.map((m) => m.tiles);
  for (const a of view.legalActions) {
    if (a.type !== 'discard') continue;
    if (onlyRiichi !== !!a.riichi) continue;
    const rest = hand.filter((t) => t !== a.tile);
    const m: HandMetrics = handMetrics(rest.map(kindOf), me.melds.length, visible, rules, p);
    const value = p.valueAware ? valueEstimate(rest, meldTiles, view, seat, rules) : 0;
    let danger = 0;
    if (sit.th.length) {
      for (const t of sit.th) danger = Math.max(danger, t.level * dangerAgainst(kindOf(a.tile), t.seat, view, visible, p.defenseModel));
    }
    // 自分の状態に応じた押し引き係数
    const valueFactor = 1 / (1 + Math.max(0, value - 1) / 3);
    const push = m.shanten <= 0 ? 0.25 * valueFactor : m.shanten === 1 ? 0.7 * valueFactor : 1.5;
    const defenseW = p.defenseModel > 0 ? 320 * pers.defense * push * sit.placementDefense : 0;
    let score = -m.shanten * 250;
    if (p.useUkeire) score += m.ukeire * 1.6 * pers.speed + m.goodShape * 0.3 * pers.speed;
    score += value * 9 * pers.value * sit.placementValue;
    score -= danger * defenseW;
    if (p.noise > 0) score += (rand() - 0.5) * p.noise;
    out.push({ tile: a.tile, riichi: !!a.riichi, shanten: m.shanten, ukeire: m.ukeire, goodShape: m.goodShape, value, danger, score });
  }
  out.sort((x, y) => y.score - x.score);
  return { cands: out, sit };
}

/** 選択した候補と次点の比較から理由を生成（実際の評価値の差のみを根拠にする） */
function explain(best: CandidateEval, others: CandidateEval[], mistake: boolean, sit: { maxThreat: number; placementDefense: number; placementValue: number }): Reason[] {
  if (mistake) return [R('mistake', '判断のゆらぎ（難易度設定による選択）')];
  if (others.length === 0) return [R('only', '他に選択肢がないため')];
  const reasons: Reason[] = [];
  const minShantenOthers = Math.min(...others.map((o) => o.shanten));
  if (best.shanten < minShantenOthers) reasons.push(R('shanten', `向聴数を維持するため（${best.shanten < 1 ? '聴牌' : best.shanten + '向聴'}）`));
  const sameShanten = others.filter((o) => o.shanten === best.shanten);
  if (sameShanten.length && best.ukeire > Math.max(...sameShanten.map((o) => o.ukeire))) reasons.push(R('ukeire', `有効牌が多いため（${best.ukeire}枚）`));
  if (sameShanten.length && best.goodShape > Math.max(...sameShanten.map((o) => o.goodShape)) + 0.5) reasons.push(R('shape', '好形への変化が多いため'));
  if (sit.maxThreat > 0 && best.danger < Math.min(...others.map((o) => o.danger)) - 0.05) reasons.push(R('defense', '危険牌を避けるため'));
  if (best.value > Math.max(...others.map((o) => o.value)) + 0.2) reasons.push(R('value', '打点を維持するため'));
  if ((sit.placementDefense > 1 || sit.placementValue > 1) && reasons.length) reasons.push(R('placement', '順位条件を考慮したため'));
  if (!reasons.length) reasons.push(R('ukeire', '総合評価が最も高いため'));
  return reasons;
}

function pick(cands: CandidateEval[], p: LevelParams, rand: () => number): { c: CandidateEval; mistake: boolean } {
  if (cands.length > 1 && rand() < p.mistakeRate) {
    const k = Math.min(cands.length, 3);
    const c = cands[1 + Math.floor(rand() * (k - 1))];
    return { c, mistake: true };
  }
  return { c: cands[0], mistake: false };
}

function hasYakuWithoutRiichi(view: RoundView, seat: number, rest: TileId[], rules: RuleConfig): boolean {
  const me = view.players[seat];
  const ws = waits(countsOf(rest.map(kindOf)), me.melds.length, allowedFor(rules));
  return ws.some((w) => {
    const fake = w * 4 + 3; // 牌種のみ使用（赤判定しないID）
    return !!scoreHand({
      closedTiles: [...rest, fake], melds: me.melds, winTile: fake, tsumo: false, seatWind: me.seatWind, roundWind: 27 + view.roundWind,
      isDealer: view.dealer === seat, doraIndicators: view.doraIndicators, rules,
    });
  });
}

function decideTurn(view: RoundView, seat: number, rules: RuleConfig, p: LevelParams, pers: Personality, rand: () => number, game: GameContext): Decision {
  const acts = view.legalActions;
  const me = view.players[seat];
  const hand = me.hand!;
  const meldsN = me.melds.length;
  const curShanten = shanten(countsOf(hand.map(kindOf)), meldsN);
  // 九種九牌
  if (acts.some((a) => a.type === 'kyuushu')) {
    const yaochuKinds = new Set(hand.map(kindOf).filter(isYaochu)).size;
    if (yaochuKinds < 11 || p.level < 5) return { action: { type: 'kyuushu' }, reasons: [R('kyuushu', '手牌の么九牌が多く和了が遠いため')] };
  }
  // カン
  for (const a of acts) {
    if (a.type !== 'ankan' && a.type !== 'kakan') continue;
    const sit = situation(view, seat, p, pers, game);
    if (sit.maxThreat >= 1 && curShanten > 0) continue;
    const kind = a.type === 'ankan' ? a.kind : kindOf(a.tile);
    const rest = hand.filter((t) => kindOf(t) !== kind);
    const after = shanten(countsOf(rest.map(kindOf)), a.type === 'ankan' ? meldsN + 1 : meldsN);
    // 打牌前の14枚で比較: カン後(嶺上前)の向聴が悪化しないこと
    const beforeBest = Math.min(...hand.map((t, i) => shanten(countsOf(hand.filter((_, j) => j !== i).map(kindOf)), meldsN)));
    if (me.riichi || after <= beforeBest) return { action: a, reasons: [R('kan', '向聴数を落とさずにカンできるため')] };
  }
  // リーチ判断
  const riichiActs = acts.filter((a) => a.type === 'discard' && a.riichi);
  if (riichiActs.length) {
    const { cands: rc, sit } = evalDiscards(view, seat, rules, p, pers, game, rand, true);
    const best = rc[0];
    const rest = hand.filter((t) => t !== best.tile);
    const yaku = hasYakuWithoutRiichi(view, seat, rest, rules);
    let doRiichi = true;
    let reason = R('riichi', yaku ? 'リーチで打点を上げるため' : '役がないためリーチで和了を目指す');
    if (yaku && p.riichiJudgment) {
      const highValue = best.value >= 4;
      const badWait = p.useUkeire && best.ukeire <= 2;
      if (highValue && pers.riichiBias < 0.9) { doRiichi = false; reason = R('dama', '十分な打点があるためダマで和了率を優先'); }
      else if (badWait && sit.maxThreat > 0) { doRiichi = false; reason = R('dama', '待ちが悪く他家の攻撃があるためダマ'); }
      else if (rand() > pers.riichiBias + 0.2) { doRiichi = false; reason = R('dama', '性格設定によりダマを選択'); }
    }
    if (doRiichi && (!p.useUkeire || best.ukeire > 0 || !yaku)) {
      return { action: { type: 'discard', tile: best.tile, riichi: true }, reasons: [reason], candidates: rc };
    }
    if (doRiichi === false) {
      // ダマ: 同じ牌を通常打牌
      return { action: { type: 'discard', tile: best.tile }, reasons: [reason], candidates: rc };
    }
  }
  const { cands, sit } = evalDiscards(view, seat, rules, p, pers, game, rand);
  if (cands.length === 0) {
    const d = acts.find((a) => a.type === 'discard')!;
    return { action: d, reasons: [R('only', '他に選択肢がないため')] };
  }
  const { c, mistake } = pick(cands, p, rand);
  return { action: { type: 'discard', tile: c.tile }, reasons: explain(c, cands.filter((x) => x !== c), mistake, sit), candidates: cands };
}

/** 鳴いた後に役が確定/見込めるか（役牌・断么・染め手） */
function callHasYaku(after: TileKind[], meldKinds: TileKind[][], view: RoundView, seat: number, rules: RuleConfig): boolean {
  const all = [...after, ...meldKinds.flat()];
  const c = countsOf(all);
  const seatWind = view.players[seat].seatWind, roundWind = 27 + view.roundWind;
  for (const m of meldKinds) {
    const k = m[0];
    if (m.every((x) => x === k) && (isDragon(k) || k === seatWind || k === roundWind)) return true;
  }
  for (let k = 27; k < 34; k++) if ((isDragon(k) || k === seatWind || k === roundWind) && c[k] >= 2) return true;
  if (rules.kuitan && all.every((k) => !isYaochu(k))) return true;
  const suits = new Set(all.filter((k) => !isHonor(k)).map((k) => Math.floor(k / 9)));
  if (suits.size <= 1) return true;
  return false;
}

function decideCall(view: RoundView, seat: number, rules: RuleConfig, p: LevelParams, pers: Personality, rand: () => number): Decision {
  const acts = view.legalActions;
  const me = view.players[seat];
  const hand = me.hand!;
  const pass: Action = { type: 'pass' };
  const calls = acts.filter((a) => a.type === 'pon' || a.type === 'chi' || a.type === 'minkan');
  if (!calls.length || !view.lastDiscard) return { action: pass, reasons: [R('skipCall', '鳴かない')] };
  const tile = view.lastDiscard.tile;
  const k = kindOf(tile);
  const cur = shanten(countsOf(hand.map(kindOf)), me.melds.length);
  const th = threats(view, seat, p.defenseModel);
  const threatened = th.some((t) => t.level >= 1);
  // 初心者帯は気まぐれに鳴く
  if (p.level <= 3 && rand() < 0.25 * pers.callBias) {
    const a = calls.find((x) => x.type !== 'minkan');
    if (a) return { action: a, reasons: [R('mistake', '判断のゆらぎ（難易度設定による選択）')] };
  }
  let best: { a: Action; s: number } | null = null;
  for (const a of calls) {
    if (a.type === 'minkan') {
      // 大明槓は聴牌維持かつ脅威なし、かつ鳴き重視性格のみ
      const rest = hand.filter((t) => kindOf(t) !== k);
      if (cur === 0 && !threatened && pers.callBias >= 1.4 && shanten(countsOf(rest.map(kindOf)), me.melds.length + 1) === 0) {
        return { action: a, reasons: [R('call', '聴牌を維持したままカンできるため')] };
      }
      continue;
    }
    const used = (a as { tiles: TileId[] }).tiles;
    const rest = hand.filter((t) => !used.includes(t)).map(kindOf);
    // 鳴き後の最良打牌での向聴
    let s = 99;
    for (let i = 0; i < rest.length; i++) {
      const r2 = rest.filter((_, j) => j !== i);
      s = Math.min(s, shanten(countsOf(r2), me.melds.length + 1));
    }
    const meldKinds = [...me.melds.map((m) => m.tiles.map(kindOf)), [...used.map(kindOf), k]];
    const yakuOk = callHasYaku(rest, meldKinds, view, seat, rules);
    if (!yakuOk) continue;
    if (s >= cur) continue;
    if (!best || s < best.s) best = { a, s };
  }
  if (!best) return { action: pass, reasons: [R('skipCall', cur <= 1 ? '鳴いても向聴数が進まない/役がないため' : '役が見込めないため鳴かない')] };
  // 性格・状況による閾値
  const isYakuhaiPon = best.a.type === 'pon' && (isDragon(k) || k === me.seatWind || k === 27 + view.roundWind);
  let threshold = 0.5 * pers.callBias + (isYakuhaiPon ? 0.5 : 0) + (best.s <= 1 ? 0.2 : 0);
  if (me.melds.length === 0 && !isYakuhaiPon) threshold -= 0.25; // 門前を崩すコスト
  if (threatened) threshold -= 0.3;
  if (p.level >= 10 && best.s >= 3 && !isYakuhaiPon) threshold -= 0.3;
  if (threshold >= 0.5 || (threshold > 0.2 && rand() < threshold)) {
    return { action: best.a, reasons: [R('call', isYakuhaiPon ? '役牌を確定させるため' : '向聴数を進めるため')] };
  }
  return { action: pass, reasons: [R('skipCall', '門前・打点を優先して鳴かない')] };
}

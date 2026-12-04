import {
  RoundView, RuleConfig, TileId, TileKind, countsOf, doraFromIndicator, isDragon, isHonor, isYaochu, kindOf, shanten, ukeire,
  NUM_KINDS,
} from '@mc/engine';
import { LevelParams } from './params.js';

/** 公開情報から見える牌種ごとの枚数（自分の手牌は含まない） */
export function visibleCounts(view: RoundView, seat: number): number[] {
  const c = new Array(NUM_KINDS).fill(0);
  view.players.forEach((p) => {
    for (const d of p.discards) if (d.calledBy === undefined) c[kindOf(d.tile)]++;
    for (const m of p.melds) for (const t of m.tiles) c[kindOf(t)]++;
  });
  for (const k of view.doraIndicators) c[k]++;
  void seat;
  return c;
}

export const allowedFor = (rules: RuleConfig) => (k: TileKind) => !(rules.players === 3 && k >= 1 && k <= 7);

export interface HandMetrics { shanten: number; ukeire: number; ukeireKinds: TileKind[]; goodShape: number }

export function handMetrics(kinds: TileKind[], melds: number, visible: number[], rules: RuleConfig, p: LevelParams): HandMetrics {
  const counts = countsOf(kinds);
  const vis = p.useVisible ? visible : new Array(NUM_KINDS).fill(0);
  if (!p.useUkeire) return { shanten: shanten(counts, melds), ukeire: 0, ukeireKinds: [], goodShape: 0 };
  const u = ukeire(counts, melds, vis, allowedFor(rules));
  let goodShape = 0;
  // 2段階評価: 1向聴以下で有効牌を引いた後の最大受け入れの平均
  if (p.twoStep && u.shanten >= 1 && u.shanten <= 2 && u.kinds.length) {
    let sum = 0;
    for (const k of u.kinds) {
      const c = counts.slice(); c[k]++;
      let best = 0;
      for (let d = 0; d < NUM_KINDS; d++) {
        if (!c[d] || d === k) continue;
        c[d]--;
        if (shanten(c, melds) === u.shanten - 1) best = Math.max(best, ukeire(c, melds, vis, allowedFor(rules)).total);
        c[d]++;
      }
      sum += best;
    }
    goodShape = sum / u.kinds.length;
  }
  return { shanten: u.shanten, ukeire: u.total, ukeireKinds: u.kinds, goodShape };
}

/** 打点の簡易見積り（翻相当）。公開情報と自分の手のみ */
export function valueEstimate(tiles: TileId[], meldTiles: TileId[][], view: RoundView, seat: number, rules: RuleConfig): number {
  const sanma = rules.players === 3;
  const dora = view.doraIndicators.map((k) => doraFromIndicator(k, sanma));
  const all = [...tiles, ...meldTiles.flat()];
  const kinds = all.map(kindOf);
  let v = 0;
  for (const id of all) {
    const k = kindOf(id);
    v += dora.filter((d) => d === k).length;
    if (rules.aka && (id === 52 || id === 88 || (id === 16 && !sanma))) v += 1;
  }
  const c = countsOf(kinds);
  const seatWind = view.players[seat].seatWind;
  const roundWind = 27 + view.roundWind;
  for (let k = 27; k < 34; k++) {
    const yakuhai = isDragon(k) || k === seatWind || k === roundWind;
    if (!yakuhai) continue;
    if (c[k] >= 3) v += 1; else if (c[k] === 2) v += 0.45;
  }
  const yaochu = kinds.filter(isYaochu).length;
  if (yaochu === 0) v += 0.9; else if (yaochu <= 2) v += 0.4;
  const suitCounts = [0, 0, 0];
  for (const k of kinds) if (!isHonor(k)) suitCounts[Math.floor(k / 9)]++;
  const honors = kinds.filter(isHonor).length;
  const maxSuit = Math.max(...suitCounts);
  if (maxSuit + honors >= kinds.length - 1 && kinds.length >= 10) v += honors ? 2 : 4;
  else if (maxSuit + honors >= kinds.length - 3 && kinds.length >= 10) v += 0.8;
  if (meldTiles.length === 0) v += 0.6; // 門前（リーチ・ツモの可能性）
  return v;
}

export interface Threat { seat: number; level: number }

/** 他家の脅威度（リーチ=1, 副露3以上=0.6 等）。公開情報のみ */
export function threats(view: RoundView, seat: number, model: number): Threat[] {
  const out: Threat[] = [];
  view.players.forEach((p, s) => {
    if (s === seat) return;
    if (p.riichi) out.push({ seat: s, level: 1 });
    else if (model >= 3 && p.melds.length >= 3) out.push({ seat: s, level: 0.6 });
    else if (model >= 3 && p.melds.length === 2 && p.melds.some((m) => isHonor(kindOf(m.tiles[0])))) out.push({ seat: s, level: 0.35 });
  });
  return out;
}

/** 牌種 k の、席 opp に対する危険度 0..1（公開情報のみ） */
export function dangerAgainst(k: TileKind, opp: number, view: RoundView, visible: number[], model: number): number {
  if (model <= 0) return 0.5;
  const o = view.players[opp];
  const oppDiscardKinds = new Set(o.discards.map((d) => kindOf(d.tile)));
  // リーチ後に他家が通した牌も現物
  const riichiIdx = o.discards.findIndex((d) => d.riichi);
  const passedAfter = new Set<TileKind>();
  if (riichiIdx >= 0) {
    const riichiOrder = riichiIdx; // おおよその近似: 各家の同順以降の捨て牌
    view.players.forEach((p, s) => { if (s !== opp) p.discards.slice(riichiOrder).forEach((d) => passedAfter.add(kindOf(d.tile))); });
  }
  if (oppDiscardKinds.has(k) || passedAfter.has(k)) return 0;
  if (model === 1) return isHonor(k) ? 0.4 : 0.7;
  if (isHonor(k)) {
    const v = visible[k];
    if (model >= 3) return v >= 3 ? 0.03 : v === 2 ? 0.12 : v === 1 ? 0.3 : 0.4;
    return 0.3;
  }
  const n = k % 9; // 0..8
  const safe = (x: number) => x >= 0 && x <= 8 && oppDiscardKinds.has(k - n + x);
  let suji: number;
  if (n <= 2) suji = safe(n + 3) ? 1 : 0;
  else if (n >= 6) suji = safe(n - 3) ? 1 : 0;
  else suji = (safe(n - 3) ? 0.5 : 0) + (safe(n + 3) ? 0.5 : 0);
  let base = n === 0 || n === 8 ? 0.5 : n === 1 || n === 7 ? 0.65 : 0.8;
  base *= 1 - 0.7 * suji;
  if (model >= 3) {
    // 壁: 隣接牌が4枚見えていれば両面待ちの可能性が下がる
    const wall = (x: number) => x >= 0 && x <= 8 && visible[k - n + x] >= 4;
    if ((n <= 2 && wall(n + 1)) || (n >= 6 && wall(n - 1)) || (wall(n - 1) && wall(n + 1))) base *= 0.5;
    if (visible[k] >= 3) base *= 0.6;
  }
  return Math.min(1, base);
}

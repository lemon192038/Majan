import { decompose, isChiitoi, isKokushi, DecompSet } from './hand.js';
import { RuleConfig } from './rules.js';
import {
  CHUN, HAKU, HATSU, TileId, TileKind, countsOf, doraFromIndicator, isDragon, isHonor, isTerminal,
  isWind, isYaochu, kindOf, RED_IDS, suitOf,
} from './tiles.js';

export type MeldType = 'chi' | 'pon' | 'minkan' | 'ankan' | 'kakan';
export interface Meld {
  type: MeldType;
  tiles: TileId[];
  /** 鳴いた牌（ankan はなし） */
  called?: TileId;
  /** 鳴いた相手の席 */
  from?: number;
}
export const isOpenMeld = (m: Meld) => m.type !== 'ankan';
export const isKan = (m: Meld) => m.type === 'minkan' || m.type === 'ankan' || m.type === 'kakan';

export interface WinContext {
  /** 手の内の牌（和了牌を含む） */
  closedTiles: TileId[];
  melds: Meld[];
  winTile: TileId;
  tsumo: boolean;
  seatWind: TileKind;
  roundWind: TileKind;
  isDealer: boolean;
  riichi?: boolean;
  doubleRiichi?: boolean;
  ippatsu?: boolean;
  rinshan?: boolean;
  chankan?: boolean;
  haitei?: boolean;
  houtei?: boolean;
  tenhou?: boolean;
  chiihou?: boolean;
  doraIndicators: TileKind[];
  uraIndicators?: TileKind[];
  rules: RuleConfig;
}

export interface YakuItem { key: string; name: string; han: number; yakuman?: number }
export interface ScoreResult {
  yaku: YakuItem[];
  han: number;
  fu: number;
  dora: number;
  ura: number;
  aka: number;
  yakuman: number;
  base: number;
  limit: string | null;
  /** ロン時の支払額 */
  ron: number;
  /** ツモ時: 親の支払額（子の和了）/ 各自の支払額（親の和了） */
  tsumoDealer: number;
  /** ツモ時: 子の支払額 */
  tsumoNonDealer: number;
  /** 解釈（分解）の説明 */
  form: 'regular' | 'chiitoi' | 'kokushi';
  waitType?: WaitType;
  fuDetail: { reason: string; fu: number }[];
}

export type WaitType = 'ryanmen' | 'kanchan' | 'penchan' | 'shanpon' | 'tanki' | 'kokushi13' | 'kokushi' | 'chiitoi';

export const YAKU_NAMES: Record<string, string> = {
  riichi: '立直', doubleRiichi: 'ダブル立直', ippatsu: '一発', tsumo: '門前清自摸和', tanyao: '断么九', pinfu: '平和',
  iipeikou: '一盃口', haku: '役牌 白', hatsu: '役牌 發', chun: '役牌 中', seatWind: '自風牌', roundWind: '場風牌',
  rinshan: '嶺上開花', chankan: '槍槓', haitei: '海底摸月', houtei: '河底撈魚',
  chiitoi: '七対子', toitoi: '対々和', sanankou: '三暗刻', sanshoku: '三色同順', sanshokuDoukou: '三色同刻',
  ittsu: '一気通貫', chanta: '混全帯么九', sankantsu: '三槓子', shousangen: '小三元', honroutou: '混老頭',
  ryanpeikou: '二盃口', honitsu: '混一色', junchan: '純全帯么九', chinitsu: '清一色',
  kokushi: '国士無双', kokushi13: '国士無双十三面', suuankou: '四暗刻', suuankouTanki: '四暗刻単騎', daisangen: '大三元',
  shousuushii: '小四喜', daisuushii: '大四喜', tsuuiisou: '字一色', chinroutou: '清老頭', ryuuiisou: '緑一色',
  chuuren: '九蓮宝燈', junseiChuuren: '純正九蓮宝燈', suukantsu: '四槓子', tenhou: '天和', chiihou: '地和',
  nagashiMangan: '流し満貫',
};

const GREEN = new Set([19, 20, 21, 23, 25, HATSU]);

export function isRedId(id: TileId, rules: RuleConfig): boolean {
  if (!rules.aka) return false;
  if (id === RED_IDS.p || id === RED_IDS.s) return true;
  return id === RED_IDS.m && rules.players === 4;
}

const ceil100 = (x: number) => Math.ceil(x / 100) * 100;

interface Group { type: 'seq' | 'trip' | 'kan'; kind: TileKind; open: boolean; closedForFu: boolean }

function y(key: string, han: number, yakuman?: number): YakuItem {
  return { key, name: YAKU_NAMES[key] ?? key, han, yakuman };
}

/** 基本点 → 支払額 */
export function payments(base: number, isDealer: boolean) {
  if (isDealer) return { ron: ceil100(base * 6), tsumoDealer: ceil100(base * 2), tsumoNonDealer: ceil100(base * 2) };
  return { ron: ceil100(base * 4), tsumoDealer: ceil100(base * 2), tsumoNonDealer: ceil100(base) };
}

export function basePoints(han: number, fu: number, yakuman: number, rules: RuleConfig): { base: number; limit: string | null } {
  if (yakuman > 0) return { base: 8000 * yakuman, limit: yakuman > 1 ? `${yakuman}倍役満` : '役満' };
  if (han >= 13 && rules.kazoeYakuman) return { base: 8000, limit: '数え役満' };
  if (han >= 11) return { base: 6000, limit: '三倍満' };
  if (han >= 8) return { base: 4000, limit: '倍満' };
  if (han >= 6) return { base: 3000, limit: '跳満' };
  if (han >= 5) return { base: 2000, limit: '満貫' };
  const b = fu * Math.pow(2, han + 2);
  if (b >= 2000) return { base: 2000, limit: '満貫' };
  return { base: b, limit: null };
}

function countDora(ctx: WinContext) {
  const all = [...ctx.closedTiles, ...ctx.melds.flatMap((m) => m.tiles)];
  const sanma = ctx.rules.players === 3;
  const doraKinds = ctx.doraIndicators.map((k) => doraFromIndicator(k, sanma));
  const uraKinds = (ctx.riichi || ctx.doubleRiichi) ? (ctx.uraIndicators ?? []).map((k) => doraFromIndicator(k, sanma)) : [];
  let dora = 0, ura = 0, aka = 0;
  for (const id of all) {
    const k = kindOf(id);
    for (const d of doraKinds) if (d === k) dora++;
    for (const d of uraKinds) if (d === k) ura++;
    if (isRedId(id, ctx.rules)) aka++;
  }
  return { dora, ura, aka };
}

/** 状況役（手の形に依らない役） */
function situationalYaku(ctx: WinContext, menzen: boolean): YakuItem[] {
  const out: YakuItem[] = [];
  if (ctx.doubleRiichi) out.push(y('doubleRiichi', 2)); else if (ctx.riichi) out.push(y('riichi', 1));
  if (ctx.ippatsu && (ctx.riichi || ctx.doubleRiichi)) out.push(y('ippatsu', 1));
  if (menzen && ctx.tsumo) out.push(y('tsumo', 1));
  if (ctx.rinshan) out.push(y('rinshan', 1));
  if (ctx.chankan) out.push(y('chankan', 1));
  if (ctx.haitei && ctx.tsumo && !ctx.rinshan) out.push(y('haitei', 1));
  if (ctx.houtei && !ctx.tsumo) out.push(y('houtei', 1));
  return out;
}

function situationalYakuman(ctx: WinContext): YakuItem[] {
  const out: YakuItem[] = [];
  if (ctx.tenhou) out.push(y('tenhou', 13, 1));
  if (ctx.chiihou) out.push(y('chiihou', 13, 1));
  return out;
}

/** 全牌の牌種で判定する役（形に依らない） */
function colorYaku(allKinds: TileKind[], menzen: boolean): YakuItem[] {
  const out: YakuItem[] = [];
  const suits = new Set(allKinds.filter((k) => !isHonor(k)).map(suitOf));
  const hasHonor = allKinds.some(isHonor);
  if (suits.size === 1 && !hasHonor) out.push(y('chinitsu', menzen ? 6 : 5));
  else if (suits.size === 1 && hasHonor) out.push(y('honitsu', menzen ? 3 : 2));
  return out;
}

function evaluateRegular(ctx: WinContext, pair: TileKind, sets: DecompSet[], winInto: { kind: 'pair' } | { kind: 'set'; index: number }, menzen: boolean): ScoreResult | null {
  const w = kindOf(ctx.winTile);
  const groups: Group[] = sets.map((s, i) => {
    const ronTrip = !ctx.tsumo && winInto.kind === 'set' && winInto.index === i && s.type === 'trip';
    return { type: s.type, kind: s.kind, open: false, closedForFu: !ronTrip };
  });
  for (const m of ctx.melds) {
    const k = kindOf(m.tiles[0]);
    if (m.type === 'chi') groups.push({ type: 'seq', kind: Math.min(...m.tiles.map(kindOf)), open: true, closedForFu: false });
    else if (m.type === 'pon') groups.push({ type: 'trip', kind: k, open: true, closedForFu: false });
    else groups.push({ type: 'kan', kind: k, open: m.type !== 'ankan', closedForFu: m.type === 'ankan' });
  }

  let wait: WaitType;
  if (winInto.kind === 'pair') wait = 'tanki';
  else {
    const s = sets[winInto.index];
    if (s.type === 'trip') wait = 'shanpon';
    else if (w === s.kind + 1) wait = 'kanchan';
    else if ((w === s.kind + 2 && s.kind % 9 === 0) || (w === s.kind && s.kind % 9 === 6)) wait = 'penchan';
    else wait = 'ryanmen';
  }

  const seatW = ctx.seatWind, roundW = ctx.roundWind;
  const isYakuhaiKind = (k: TileKind) => isDragon(k) || k === seatW || k === roundW;
  const allKinds: TileKind[] = [...ctx.closedTiles.map(kindOf), ...ctx.melds.flatMap((m) => m.tiles.map(kindOf))];
  const tripKinds = groups.filter((g) => g.type !== 'seq').map((g) => g.kind);
  const seqs = groups.filter((g) => g.type === 'seq');
  const concealedTrips = groups.filter((g) => g.type !== 'seq' && g.closedForFu).length;
  const kanCount = groups.filter((g) => g.type === 'kan').length;

  // --- 役満 ---
  const yakuman: YakuItem[] = situationalYakuman(ctx);
  const dbl = ctx.rules.doubleYakuman;
  if (concealedTrips === 4) yakuman.push(wait === 'tanki' && dbl ? y('suuankouTanki', 26, 2) : y(wait === 'tanki' ? 'suuankouTanki' : 'suuankou', 13, 1));
  const dragonTrips = tripKinds.filter(isDragon).length;
  if (dragonTrips === 3) yakuman.push(y('daisangen', 13, 1));
  const windTrips = tripKinds.filter(isWind).length;
  if (windTrips === 4) yakuman.push(dbl ? y('daisuushii', 26, 2) : y('daisuushii', 13, 1));
  else if (windTrips === 3 && isWind(pair)) yakuman.push(y('shousuushii', 13, 1));
  if (allKinds.every(isHonor)) yakuman.push(y('tsuuiisou', 13, 1));
  if (allKinds.every(isTerminal)) yakuman.push(y('chinroutou', 13, 1));
  if (allKinds.every((k) => GREEN.has(k))) yakuman.push(y('ryuuiisou', 13, 1));
  if (kanCount === 4) yakuman.push(y('suukantsu', 13, 1));
  if (menzen && ctx.melds.length === 0) {
    const ch = chuurenCheck(ctx);
    if (ch) yakuman.push(ch === 'junsei' && dbl ? y('junseiChuuren', 26, 2) : y(ch === 'junsei' ? 'junseiChuuren' : 'chuuren', 13, 1));
  }
  if (yakuman.length) return finalize(ctx, yakuman, 0, [], 'regular', wait, true);

  // --- 通常役 ---
  const yaku: YakuItem[] = situationalYaku(ctx, menzen);
  const allSimples = allKinds.every((k) => !isYaochu(k));
  if (allSimples && (menzen || ctx.rules.kuitan)) yaku.push(y('tanyao', 1));
  const pinfu = menzen && seqs.length === 4 && !isYakuhaiKind(pair) && wait === 'ryanmen';
  if (pinfu) yaku.push(y('pinfu', 1));
  if (menzen) {
    const seqKeys = seqs.map((g) => g.kind).sort((a, b) => a - b);
    const cnt = new Map<number, number>();
    for (const k of seqKeys) cnt.set(k, (cnt.get(k) ?? 0) + 1);
    let peiko = 0;
    for (const v of cnt.values()) peiko += Math.floor(v / 2);
    if (peiko >= 2) yaku.push(y('ryanpeikou', 3));
    else if (peiko === 1) yaku.push(y('iipeikou', 1));
  }
  for (const k of tripKinds) {
    if (k === HAKU) yaku.push(y('haku', 1));
    if (k === HATSU) yaku.push(y('hatsu', 1));
    if (k === CHUN) yaku.push(y('chun', 1));
    if (k === seatW) yaku.push(y('seatWind', 1));
    if (k === roundW) yaku.push(y('roundWind', 1));
  }
  if (tripKinds.length === 4) yaku.push(y('toitoi', 2));
  if (concealedTrips === 3) yaku.push(y('sanankou', 2));
  if (kanCount === 3) yaku.push(y('sankantsu', 2));
  // 三色同順
  for (let n = 0; n < 7; n++) {
    if ([0, 1, 2].every((s) => seqs.some((g) => g.kind === s * 9 + n))) { yaku.push(y('sanshoku', menzen ? 2 : 1)); break; }
  }
  for (let n = 0; n < 9; n++) {
    if ([0, 1, 2].every((s) => tripKinds.includes(s * 9 + n))) { yaku.push(y('sanshokuDoukou', 2)); break; }
  }
  for (let s = 0; s < 3; s++) {
    if ([0, 3, 6].every((o) => seqs.some((g) => g.kind === s * 9 + o))) { yaku.push(y('ittsu', menzen ? 2 : 1)); break; }
  }
  const groupHasYaochu = (g: Group) => g.type === 'seq' ? (g.kind % 9 === 0 || g.kind % 9 === 6) : isYaochu(g.kind);
  if (groups.every(groupHasYaochu) && isYaochu(pair) && seqs.length > 0) {
    const anyHonor = isHonor(pair) || groups.some((g) => isHonor(g.kind));
    yaku.push(anyHonor ? y('chanta', menzen ? 2 : 1) : y('junchan', menzen ? 3 : 2));
  }
  if (allKinds.every(isYaochu) && allKinds.some(isHonor) && allKinds.some((k) => !isHonor(k))) yaku.push(y('honroutou', 2));
  if (dragonTrips === 2 && isDragon(pair)) yaku.push(y('shousangen', 2));
  yaku.push(...colorYaku(allKinds, menzen));

  if (yaku.length === 0) return null;

  // --- 符 ---
  const fuDetail: { reason: string; fu: number }[] = [];
  let fu: number;
  if (pinfu && ctx.tsumo) { fu = 20; fuDetail.push({ reason: '平和ツモ', fu: 20 }); }
  else {
    fu = 20; fuDetail.push({ reason: '副底', fu: 20 });
    if (menzen && !ctx.tsumo) { fu += 10; fuDetail.push({ reason: '門前ロン', fu: 10 }); }
    if (ctx.tsumo && !pinfu) { fu += 2; fuDetail.push({ reason: 'ツモ', fu: 2 }); }
    let pairFu = 0;
    if (isDragon(pair)) pairFu += 2;
    if (pair === seatW && pair === roundW) pairFu += ctx.rules.doubleWindPairFu;
    else if (pair === seatW || pair === roundW) pairFu += 2;
    if (pairFu) { fu += pairFu; fuDetail.push({ reason: '役牌雀頭', fu: pairFu }); }
    if (wait === 'kanchan' || wait === 'penchan' || wait === 'tanki') { fu += 2; fuDetail.push({ reason: '待ち(' + wait + ')', fu: 2 }); }
    for (const g of groups) {
      if (g.type === 'seq') continue;
      let f = g.type === 'kan' ? 8 : 2;
      if (g.closedForFu) f *= 2;
      if (isYaochu(g.kind)) f *= 2;
      fu += f;
      fuDetail.push({ reason: `${g.type === 'kan' ? (g.closedForFu ? '暗槓' : '明槓') : (g.closedForFu ? '暗刻' : '明刻')}`, fu: f });
    }
    if (!menzen && fu === 20) { fu = 30; fuDetail.push({ reason: '喰い平和形', fu: 10 }); }
    else fu = Math.ceil(fu / 10) * 10;
  }
  return finalize(ctx, yaku, fu, fuDetail, 'regular', wait, false);
}

function chuurenCheck(ctx: WinContext): 'normal' | 'junsei' | null {
  const kinds = ctx.closedTiles.map(kindOf);
  const s = suitOf(kinds[0]);
  if (s === 3 || kinds.some((k) => suitOf(k) !== s || isHonor(k))) return null;
  const c = countsOf(kinds).slice(s * 9, s * 9 + 9);
  const need = [3, 1, 1, 1, 1, 1, 1, 1, 3];
  for (let i = 0; i < 9; i++) if (c[i] < need[i]) return null;
  const w = kindOf(ctx.winTile) - s * 9;
  // 和了牌を除いた13枚が 1112345678999 なら純正
  c[w]--;
  return c.every((v, i) => v === need[i]) ? 'junsei' : 'normal';
}

function finalize(ctx: WinContext, yaku: YakuItem[], fu: number, fuDetail: ScoreResult['fuDetail'], form: ScoreResult['form'], waitType: WaitType | undefined, isYakuman: boolean): ScoreResult {
  let yakumanCount = 0, han = 0;
  let dora = 0, ura = 0, aka = 0;
  if (isYakuman) yakumanCount = yaku.reduce((a, b) => a + (b.yakuman ?? 0), 0);
  else {
    han = yaku.reduce((a, b) => a + b.han, 0);
    ({ dora, ura, aka } = countDora(ctx));
    han += dora + ura + aka;
  }
  const { base, limit } = basePoints(han, fu, yakumanCount, ctx.rules);
  return { yaku, han, fu, dora, ura, aka, yakuman: yakumanCount, base, limit, ...payments(base, ctx.isDealer), form, waitType, fuDetail };
}

const totalValue = (r: ScoreResult) => r.base * 1000 + r.han * 10 + r.fu / 10;

/**
 * 和了判定＋点数計算。役がない場合や和了形でない場合は null。
 * 複数解釈がある場合は最も高い点数（同点なら翻→符）を採用。
 */
export function scoreHand(ctx: WinContext): ScoreResult | null {
  const menzen = ctx.melds.every((m) => !isOpenMeld(m));
  const counts = countsOf(ctx.closedTiles.map(kindOf));
  const w = kindOf(ctx.winTile);
  const candidates: ScoreResult[] = [];

  if (ctx.melds.length === 0 && isKokushi(counts)) {
    const thirteen = counts[w] === 2;
    const yk = [...situationalYakuman(ctx), thirteen ? (ctx.rules.doubleYakuman ? y('kokushi13', 26, 2) : y('kokushi13', 13, 1)) : y('kokushi', 13, 1)];
    return finalize(ctx, yk, 0, [], 'kokushi', thirteen ? 'kokushi13' : 'kokushi', true);
  }

  for (const d of decompose(counts)) {
    if (d.pair === w) {
      const r = evaluateRegular(ctx, d.pair, d.sets, { kind: 'pair' }, menzen);
      if (r) candidates.push(r);
    }
    const tried = new Set<string>();
    d.sets.forEach((s, i) => {
      const contains = s.type === 'trip' ? s.kind === w : w >= s.kind && w <= s.kind + 2 && suitOf(w) === suitOf(s.kind);
      if (!contains) return;
      const key = s.type + s.kind;
      if (tried.has(key)) return;
      tried.add(key);
      const r = evaluateRegular(ctx, d.pair, d.sets, { kind: 'set', index: i }, menzen);
      if (r) candidates.push(r);
    });
  }

  if (ctx.melds.length === 0 && isChiitoi(counts)) {
    const allKinds = ctx.closedTiles.map(kindOf);
    const yakuman = situationalYakuman(ctx);
    if (allKinds.every(isHonor)) yakuman.push(y('tsuuiisou', 13, 1));
    if (yakuman.length) candidates.push(finalize(ctx, yakuman, 0, [], 'chiitoi', 'chiitoi', true));
    else {
      const yaku = [...situationalYaku(ctx, true), y('chiitoi', 2)];
      if (allKinds.every((k) => !isYaochu(k))) yaku.push(y('tanyao', 1));
      if (allKinds.every(isYaochu)) yaku.push(y('honroutou', 2));
      yaku.push(...colorYaku(allKinds, true));
      candidates.push(finalize(ctx, yaku, 25, [{ reason: '七対子', fu: 25 }], 'chiitoi', 'chiitoi', false));
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => totalValue(b) - totalValue(a));
  return candidates[0];
}

/** 流し満貫の支払い用ダミー結果 */
export function nagashiResult(isDealer: boolean): ScoreResult {
  return { yaku: [y('nagashiMangan', 5)], han: 5, fu: 30, dora: 0, ura: 0, aka: 0, yakuman: 0, base: 2000, limit: '満貫', ...payments(2000, isDealer), form: 'regular', fuDetail: [] };
}


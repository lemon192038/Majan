import { Meld, RuleConfig, TileId, WinContext, buildTileSet, kindOf, makeRules, parseIds, parseKinds, scoreHand } from '../src/index.js';

export const R4 = makeRules(4);
export const R3 = makeRules(3);

interface Opt extends Partial<Omit<WinContext, 'closedTiles' | 'melds' | 'winTile' | 'doraIndicators' | 'rules'>> {
  melds?: { type: Meld['type']; tiles: string }[];
  dora?: string;
  ura?: string;
  rules?: RuleConfig;
}

/** hand は和了牌を含む手の内の牌、win は和了牌 */
export function score(hand: string, win: string, opt: Opt = {}) {
  const used = new Set<TileId>();
  const winId = parseIds(win, used)[0];
  const rest = handMinusOne(hand, win);
  const closed = [...parseIds(rest, used), winId];
  const melds: Meld[] = (opt.melds ?? []).map((m) => {
    const tiles = parseIds(m.tiles, used);
    return { type: m.type, tiles, called: m.type === 'ankan' ? undefined : tiles[0], from: m.type === 'ankan' ? undefined : 0 };
  });
  return scoreHand({
    closedTiles: closed, melds, winTile: winId, tsumo: opt.tsumo ?? false,
    seatWind: opt.seatWind ?? 28, roundWind: opt.roundWind ?? 27, isDealer: opt.isDealer ?? false,
    riichi: opt.riichi, doubleRiichi: opt.doubleRiichi, ippatsu: opt.ippatsu, rinshan: opt.rinshan, chankan: opt.chankan,
    haitei: opt.haitei, houtei: opt.houtei, tenhou: opt.tenhou, chiihou: opt.chiihou,
    doraIndicators: opt.dora ? parseKinds(opt.dora) : [], uraIndicators: opt.ura ? parseKinds(opt.ura) : [],
    rules: opt.rules ?? R4,
  });
}

/** 文字列手牌から1枚(win)を取り除いた文字列 */
function handMinusOne(hand: string, win: string): string {
  const ks = expand(hand);
  const w = expand(win)[0];
  const i = ks.indexOf(w);
  if (i < 0) throw new Error(`win tile ${win} not in hand ${hand}`);
  ks.splice(i, 1);
  return ks.join('');
}
function expand(s: string): string[] {
  const out: string[] = [];
  let d = '';
  for (const ch of s.replace(/\s/g, '')) {
    if (/\d/.test(ch)) d += ch;
    else { for (const x of d) out.push(x + ch); d = ''; }
  }
  return out;
}

export const yakuKeys = (r: ReturnType<typeof score>) => (r ? r.yaku.map((y) => y.key).sort() : null);

/**
 * 指定の配牌・ツモ順になる牌山を作る。
 * hands[i] は親から数えて i 番目の席の13枚, draws はツモ順（親の第一ツモから）, doraInd はドラ表示牌, rinshan は嶺上牌
 */
export function buildWall(rules: RuleConfig, o: { hands: string[]; draws?: string[]; doraInd?: string; rinshan?: string[]; dealer?: number }): TileId[] {
  const n = rules.players;
  const used = new Set<TileId>();
  const handIds = o.hands.map((h) => parseIds(h, used));
  const drawIds = (o.draws ?? []).map((d) => parseIds(d, used)[0]);
  const doraId = o.doraInd ? parseIds(o.doraInd, used)[0] : undefined;
  const rinIds = (o.rinshan ?? []).map((d) => parseIds(d, used)[0]);
  const rest = buildTileSet(rules).filter((t) => !used.has(t));
  const total = rest.length + used.size;
  const wall: (TileId | undefined)[] = new Array(total).fill(undefined);
  for (let r = 0; r < 3; r++) for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) wall[(r * n + i) * 4 + k] = handIds[i][r * 4 + k];
  for (let i = 0; i < n; i++) wall[12 * n + i] = handIds[i][12];
  drawIds.forEach((t, i) => { wall[13 * n + i] = t; });
  const deadStart = total - 14;
  if (doraId !== undefined) wall[deadStart + 4] = doraId;
  rinIds.forEach((t, i) => { wall[deadStart + i] = t; });
  for (let i = 0; i < total; i++) if (wall[i] === undefined) wall[i] = rest.shift();
  if (rest.length) throw new Error('wall build error');
  return wall as TileId[];
}

export { kindOf, parseIds };

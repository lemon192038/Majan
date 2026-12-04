/**
 * 牌の表現
 * - TileKind (0..33): 牌種。m1-9=0..8, p1-9=9..17, s1-9=18..26, 東南西北=27..30, 白發中=31..33
 * - TileId (0..135): 物理牌ID。kind*4 + copy。赤牌は copy=0 の五牌（赤有効時）。
 */
export type TileKind = number;
export type TileId = number;

export const NUM_KINDS = 34;
export const EAST = 27, SOUTH = 28, WEST = 29, NORTH = 30, HAKU = 31, HATSU = 32, CHUN = 33;

export const kindOf = (id: TileId): TileKind => id >> 2;
export const suitOf = (k: TileKind): 0 | 1 | 2 | 3 => (k < 27 ? Math.floor(k / 9) : 3) as 0 | 1 | 2 | 3;
export const numOf = (k: TileKind): number => (k < 27 ? (k % 9) + 1 : 0);
export const isHonor = (k: TileKind) => k >= 27;
export const isTerminal = (k: TileKind) => k < 27 && (k % 9 === 0 || k % 9 === 8);
export const isYaochu = (k: TileKind) => isHonor(k) || isTerminal(k);
export const isWind = (k: TileKind) => k >= 27 && k <= 30;
export const isDragon = (k: TileKind) => k >= 31;
export const YAOCHU_KINDS: TileKind[] = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
/** 赤牌の物理ID（五萬・五筒・五索の copy 0） */
export const RED_IDS = { m: 16, p: 52, s: 88 } as const;

/** 三麻で除外される牌種（2m-8m） */
export const SANMA_EXCLUDED = new Set([1, 2, 3, 4, 5, 6, 7]);

const SUIT_CH = ['m', 'p', 's', 'z'];
export function kindToString(k: TileKind): string {
  return k < 27 ? `${numOf(k)}${SUIT_CH[suitOf(k)]}` : `${k - 26}z`;
}
const KANJI_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const HONOR_NAMES = ['東', '南', '西', '北', '白', '發', '中'];
export function kindToJa(k: TileKind): string {
  if (k >= 27) return HONOR_NAMES[k - 27];
  return KANJI_NUM[k % 9] + ['萬', '筒', '索'][suitOf(k)];
}

/**
 * "123m406p11z" 形式を牌種配列へ。0 は赤五（牌種としては5）。
 * 返り値は kinds と赤の数。
 */
export function parseKinds(s: string): TileKind[] {
  const out: TileKind[] = [];
  let digits: number[] = [];
  for (const ch of s.replace(/\s+/g, '')) {
    if (/[0-9]/.test(ch)) digits.push(Number(ch));
    else {
      const suit = SUIT_CH.indexOf(ch);
      if (suit < 0) throw new Error(`bad tile string: ${s}`);
      for (const d of digits) {
        const n = d === 0 ? 5 : d;
        if (suit === 3) { if (n < 1 || n > 7) throw new Error(`bad honor ${d}`); out.push(26 + n); }
        else out.push(suit * 9 + n - 1);
      }
      digits = [];
    }
  }
  if (digits.length) throw new Error(`dangling digits in ${s}`);
  return out;
}

/** 文字列から物理IDを生成（テスト用）。同種は copy を順に割当、"0" は赤（copy0）。 */
export function parseIds(s: string, used: Set<TileId> = new Set()): TileId[] {
  const out: TileId[] = [];
  let digits: number[] = [];
  for (const ch of s.replace(/\s+/g, '')) {
    if (/[0-9]/.test(ch)) { digits.push(Number(ch)); continue; }
    const suit = SUIT_CH.indexOf(ch);
    for (const d of digits) {
      const k = suit === 3 ? 26 + d : suit * 9 + (d === 0 ? 5 : d) - 1;
      let id = -1;
      if (d === 0) id = k * 4;
      else {
        const start = suit !== 3 && d === 5 ? 1 : 0;
        for (let c = start; c < 4; c++) if (!used.has(k * 4 + c)) { id = k * 4 + c; break; }
        if (id < 0 && d === 5 && !used.has(k * 4)) id = k * 4;
      }
      if (id < 0 || used.has(id)) throw new Error(`no copy left for ${d}${ch}`);
      used.add(id); out.push(id);
    }
    digits = [];
  }
  return out;
}

export function countsOf(kinds: Iterable<TileKind>): number[] {
  const c = new Array(NUM_KINDS).fill(0);
  for (const k of kinds) c[k]++;
  return c;
}

/** ドラ表示牌 → ドラ牌種 */
export function doraFromIndicator(ind: TileKind, sanma = false): TileKind {
  if (ind < 27) {
    if (sanma && ind < 9) return ind === 0 ? 8 : 0; // 1m->9m, 9m->1m
    const base = ind - (ind % 9);
    return base + ((ind % 9) + 1) % 9;
  }
  if (ind <= 30) return ind === 30 ? 27 : ind + 1;
  return ind === 33 ? 31 : ind + 1;
}

export function sortIds(ids: TileId[]): TileId[] {
  return [...ids].sort((a, b) => a - b);
}

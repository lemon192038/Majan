import { RuleConfig } from './rules.js';
import { SANMA_EXCLUDED, TileId, kindOf } from './tiles.js';

/** ルールに応じた全牌ID（四麻136 / 三麻108） */
export function buildTileSet(rules: Pick<RuleConfig, 'players'>): TileId[] {
  const ids: TileId[] = [];
  for (let id = 0; id < 136; id++) {
    if (rules.players === 3 && SANMA_EXCLUDED.has(kindOf(id))) continue;
    ids.push(id);
  }
  return ids;
}

/** randInt(n) は [0,n) の一様乱数を返す関数。サーバーでは crypto.randomInt を渡す */
export type RandInt = (n: number) => number;

export function shuffle<T>(arr: T[], randInt: RandInt): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** テスト・再現用の決定論的 PRNG (mulberry32) */
export function seededRandInt(seed: number): RandInt {
  let s = seed >>> 0;
  return (n: number) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return Math.floor(r * n);
  };
}

export const DEAD_WALL_SIZE = 14;
/** 王牌内の位置: 嶺上牌 0..3, ドラ表示牌 4,6,8,10,12, 裏ドラ表示牌 5,7,9,11,13 */
export const doraIndicatorPos = (i: number) => 4 + i * 2;
export const uraIndicatorPos = (i: number) => 5 + i * 2;

/**
 * 副露の並べ方（表示専用・純粋関数）。
 * 鳴いた牌を横向きにし、その位置で取得元を表す（上家=左端、対面=中央、下家=右端）。
 * 加槓は横向きの牌の上に4枚目を重ねる。暗槓は両端を伏せる。
 */
export interface MeldIn { type: string; tiles: number[]; called?: number; from?: number }
export interface MeldSlot { tile: number; side: boolean; back: boolean; stacked?: number }

/** seat から見た from の相対位置: 'kami' | 'toi' | 'shimo' */
export function relation(seat: number, from: number, n: number): 'kami' | 'toi' | 'shimo' {
  const d = (from - seat + n) % n;
  if (d === 1) return 'shimo';
  if (d === n - 1) return 'kami';
  return 'toi';
}

export function meldLayout(m: MeldIn, seat: number, n: number): MeldSlot[] {
  if (m.type === 'ankan') return m.tiles.map((t, i) => ({ tile: t, side: false, back: i === 0 || i === 3 }));
  if (m.called === undefined || m.from === undefined) return m.tiles.map((t) => ({ tile: t, side: false, back: false }));
  const called = m.called;
  let rest = m.tiles.filter((t) => t !== called);
  let added: number | undefined;
  if (m.type === 'kakan') { added = m.tiles[3] !== called ? m.tiles[3] : rest[rest.length - 1]; rest = rest.filter((t) => t !== added); }
  // チーは順子の順に並べ、鳴いた牌は左端（チーは上家からのみ）
  rest = m.type === 'chi' ? rest.slice().sort((a, b) => a - b) : rest;
  const c: MeldSlot = { tile: called, side: true, back: false, ...(added !== undefined ? { stacked: added } : {}) };
  const plain = rest.map((t) => ({ tile: t, side: false, back: false }));
  const rel = relation(seat, m.from, n);
  if (rel === 'kami') return [c, ...plain];
  if (rel === 'shimo') return [...plain, c];
  return [plain[0], c, ...plain.slice(1)];
}

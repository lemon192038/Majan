import { NUM_KINDS, TileKind, YAOCHU_KINDS } from './tiles.js';

export interface DecompSet { type: 'seq' | 'trip'; kind: TileKind }
export interface Decomposition { pair: TileKind; sets: DecompSet[] }

/** 手牌(牌種カウント, 3n+2枚)の 面子+雀頭 への全分解 */
export function decompose(counts: number[]): Decomposition[] {
  const res: Decomposition[] = [];
  const seen = new Set<string>();
  const c = counts.slice();
  for (let p = 0; p < NUM_KINDS; p++) {
    if (c[p] < 2) continue;
    c[p] -= 2;
    const sets: DecompSet[] = [];
    const rec = (i: number) => {
      while (i < NUM_KINDS && c[i] === 0) i++;
      if (i >= NUM_KINDS) {
        const key = p + ':' + sets.map((s) => s.type[0] + s.kind).join(',');
        if (!seen.has(key)) { seen.add(key); res.push({ pair: p, sets: sets.slice() }); }
        return;
      }
      if (c[i] >= 3) {
        c[i] -= 3; sets.push({ type: 'trip', kind: i }); rec(i); sets.pop(); c[i] += 3;
      }
      if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
        c[i]--; c[i + 1]--; c[i + 2]--; sets.push({ type: 'seq', kind: i }); rec(i); sets.pop(); c[i]++; c[i + 1]++; c[i + 2]++;
      }
    };
    rec(0);
    c[p] += 2;
  }
  return res;
}

function canFormSets(c: number[], i = 0): boolean {
  while (i < NUM_KINDS && c[i] === 0) i++;
  if (i >= NUM_KINDS) return true;
  if (c[i] >= 3) { c[i] -= 3; const ok = canFormSets(c, i); c[i] += 3; if (ok) return true; }
  if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--; c[i + 1]--; c[i + 2]--; const ok = canFormSets(c, i); c[i]++; c[i + 1]++; c[i + 2]++;
    if (ok) return true;
  }
  return false;
}

export function isRegularComplete(counts: number[]): boolean {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total % 3 !== 2) return false;
  const c = counts.slice();
  for (let p = 0; p < NUM_KINDS; p++) {
    if (c[p] < 2) continue;
    c[p] -= 2;
    const ok = canFormSets(c);
    c[p] += 2;
    if (ok) return true;
  }
  return false;
}

export function isChiitoi(counts: number[]): boolean {
  let pairs = 0;
  for (let i = 0; i < NUM_KINDS; i++) { if (counts[i] === 2) pairs++; else if (counts[i] !== 0) return false; }
  return pairs === 7;
}

export function isKokushi(counts: number[]): boolean {
  let pair = false; let total = 0;
  for (let i = 0; i < NUM_KINDS; i++) {
    total += counts[i];
    if (counts[i] === 0) continue;
    if (!YAOCHU_KINDS.includes(i)) return false;
    if (counts[i] === 2) { if (pair) return false; pair = true; } else if (counts[i] !== 1) return false;
  }
  return pair && total === 14 && YAOCHU_KINDS.every((k) => counts[k] > 0);
}

/** 和了形か（門前の場合のみ七対子・国士を考慮） */
export function isAgari(counts: number[], closed: boolean): boolean {
  if (isRegularComplete(counts)) return true;
  if (!closed) return false;
  return isChiitoi(counts) || isKokushi(counts);
}

/** 通常形の向聴数。calledMelds = 副露(暗槓含む)数 */
export function regularShanten(counts: number[], calledMelds = 0): number {
  const c = counts.slice();
  let best = 8;
  const scan = (i: number, m: number, t: number, p: number) => {
    while (i < NUM_KINDS && c[i] === 0) i++;
    if (i >= NUM_KINDS) {
      const mm = m + calledMelds;
      const tt = Math.min(t, 4 - mm);
      const s = 8 - 2 * mm - tt - p;
      if (s < best) best = s;
      return;
    }
    if (best === -1) return;
    if (c[i] >= 3) { c[i] -= 3; scan(i, m + 1, t, p); c[i] += 3; }
    const num = i < 27 ? i % 9 : 9;
    if (num <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--; scan(i, m + 1, t, p); c[i]++; c[i + 1]++; c[i + 2]++;
    }
    if (c[i] >= 2) {
      c[i] -= 2;
      if (p === 0) scan(i, m, t, 1);
      scan(i, m, t + 1, p);
      c[i] += 2;
    }
    if (num <= 7 && c[i + 1] > 0) { c[i]--; c[i + 1]--; scan(i, m, t + 1, p); c[i]++; c[i + 1]++; }
    if (num <= 6 && c[i + 2] > 0) { c[i]--; c[i + 2]--; scan(i, m, t + 1, p); c[i]++; c[i + 2]++; }
    const save = c[i]; c[i] = 0; scan(i + 1, m, t, p); c[i] = save;
  };
  scan(0, 0, 0, 0);
  return best;
}

export function chiitoiShanten(counts: number[]): number {
  let pairs = 0, kinds = 0;
  for (let i = 0; i < NUM_KINDS; i++) { if (counts[i] >= 1) kinds++; if (counts[i] >= 2) pairs++; }
  return 6 - pairs + Math.max(0, 7 - kinds);
}

export function kokushiShanten(counts: number[]): number {
  let kinds = 0, pair = 0;
  for (const k of YAOCHU_KINDS) { if (counts[k] >= 1) kinds++; if (counts[k] >= 2) pair = 1; }
  return 13 - kinds - pair;
}

/** 総合向聴数（-1 = 和了） */
export function shanten(counts: number[], calledMelds = 0): number {
  let s = regularShanten(counts, calledMelds);
  if (calledMelds === 0) s = Math.min(s, chiitoiShanten(counts), kokushiShanten(counts));
  return s;
}

/** 3n+1 枚の手牌の待ち牌種（和了形になる牌）。allowedKinds で三麻除外などを指定 */
export function waits(counts: number[], calledMelds = 0, allowed?: (k: TileKind) => boolean): TileKind[] {
  const out: TileKind[] = [];
  const c = counts.slice();
  for (let k = 0; k < NUM_KINDS; k++) {
    if (allowed && !allowed(k)) continue;
    if (c[k] >= 4) continue;
    c[k]++;
    if (isAgari(c, calledMelds === 0)) out.push(k);
    c[k]--;
  }
  return out;
}

/** 有効牌（向聴数を下げる牌種）と、見えている枚数を除いた残り枚数 */
export function ukeire(counts: number[], calledMelds: number, visible: number[], allowed?: (k: TileKind) => boolean) {
  const base = shanten(counts, calledMelds);
  const kinds: TileKind[] = [];
  let total = 0;
  const c = counts.slice();
  for (let k = 0; k < NUM_KINDS; k++) {
    if (allowed && !allowed(k)) continue;
    const remain = 4 - c[k] - (visible[k] ?? 0);
    if (remain <= 0) continue;
    c[k]++;
    if (shanten(c, calledMelds) < base) { kinds.push(k); total += remain; }
    c[k]--;
  }
  return { shanten: base, kinds, total };
}

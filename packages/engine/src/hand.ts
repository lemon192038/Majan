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

type Opt = number; // m*100 + t*10 + p
const suitMemo = new Map<number, Opt[]>();

/** 数牌1色(9種)の (面子, 搭子, 雀頭) の組み合わせ候補（メモ化） */
function suitOptions(c: number[], off: number): Opt[] {
  let key = 0;
  for (let i = 0; i < 9; i++) key = key * 5 + c[off + i];
  const hit = suitMemo.get(key);
  if (hit) return hit;
  const a = c.slice(off, off + 9);
  const set = new Set<Opt>();
  const scan = (i: number, m: number, t: number, p: number) => {
    while (i < 9 && a[i] === 0) i++;
    if (i >= 9) { set.add(m * 100 + t * 10 + p); return; }
    if (a[i] >= 3) { a[i] -= 3; scan(i, m + 1, t, p); a[i] += 3; }
    if (i <= 6 && a[i + 1] > 0 && a[i + 2] > 0) { a[i]--; a[i + 1]--; a[i + 2]--; scan(i, m + 1, t, p); a[i]++; a[i + 1]++; a[i + 2]++; }
    if (a[i] >= 2) { a[i] -= 2; if (p === 0) scan(i, m, t, 1); scan(i, m, t + 1, p); a[i] += 2; }
    if (i <= 7 && a[i + 1] > 0) { a[i]--; a[i + 1]--; scan(i, m, t + 1, p); a[i]++; a[i + 1]++; }
    if (i <= 6 && a[i + 2] > 0) { a[i]--; a[i + 2]--; scan(i, m, t + 1, p); a[i]++; a[i + 2]++; }
    const save = a[i]; a[i] = 0; scan(i + 1, m, t, p); a[i] = save;
  };
  scan(0, 0, 0, 0);
  // 支配される候補を除去
  const all = [...set];
  const res = all.filter((x) => !all.some((y) => y !== x && Math.floor(y / 100) >= Math.floor(x / 100) && Math.floor(y / 10) % 10 >= Math.floor(x / 10) % 10 && y % 10 === x % 10));
  suitMemo.set(key, res);
  return res;
}

function honorOptions(c: number[]): Opt[] {
  let m = 0, pairs = 0, trip = false;
  for (let k = 27; k < 34; k++) { if (c[k] >= 3) { m++; trip = true; } else if (c[k] === 2) pairs++; }
  const out: Opt[] = [m * 100 + pairs * 10];
  if (pairs > 0) out.push(m * 100 + (pairs - 1) * 10 + 1);
  else if (trip) out.push((m - 1) * 100 + 1);
  return out;
}

/** 通常形の向聴数。calledMelds = 副露(暗槓含む)数 */
export function regularShanten(counts: number[], calledMelds = 0): number {
  const groups = [suitOptions(counts, 0), suitOptions(counts, 9), suitOptions(counts, 18), honorOptions(counts)];
  let best = 8;
  for (const a of groups[0]) for (const b of groups[1]) for (const c of groups[2]) for (const d of groups[3]) {
    const p = (a % 10) + (b % 10) + (c % 10) + (d % 10);
    if (p > 1) continue;
    const m = Math.floor(a / 100) + Math.floor(b / 100) + Math.floor(c / 100) + Math.floor(d / 100) + calledMelds;
    const t = (Math.floor(a / 10) % 10) + (Math.floor(b / 10) % 10) + (Math.floor(c / 10) % 10) + (Math.floor(d / 10) % 10);
    const s = 8 - 2 * m - Math.min(t, 4 - m) - p;
    if (s < best) best = s;
  }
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

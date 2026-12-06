import type { AnimLayer } from './AnimPlayer';

export const SNAP = 50;
export const snapMs = (v: number) => Math.round(v / SNAP) * SNAP;
/** クリップの移動・伸縮（純粋関数・テスト可能） */
export function dragClip(l: AnimLayer, mode: 'move' | 'l' | 'r', dt: number, dur: number): Pick<AnimLayer, 'start' | 'end'> {
  const d = snapMs(dt);
  if (l.type === 'sound') { const s = Math.max(0, Math.min(dur, l.start + d)); return { start: s, end: s }; }
  const min = Math.max(SNAP, l.fadeIn + l.fadeOut);
  const span = l.end - l.start;
  if (mode === 'move') { const s = Math.max(0, Math.min(dur - span, l.start + d)); return { start: s, end: s + span }; }
  if (mode === 'l') return { start: Math.max(0, Math.min(l.end - min, l.start + d)), end: l.end };
  return { start: l.start, end: Math.min(dur, Math.max(l.start + min, l.end + d)) };
}

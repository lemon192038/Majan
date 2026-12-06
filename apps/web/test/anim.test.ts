import { describe, expect, it } from 'vitest';
import { dragClip } from '../src/anim/timeline';
import { layerState, type AnimLayer } from '../src/anim/AnimPlayer';

const L = (o: Partial<AnimLayer> = {}): AnimLayer => ({ id: 'a', type: 'image', name: 'x', asset: null, text: '', effect: null, color: '#fff', start: 1000, end: 2000, fadeIn: 200, fadeOut: 200,
  x: 0, y: 0, w: 50, scaleFrom: 2, scaleTo: 1, rotateFrom: 0, rotateTo: 90, opacity: 1, move: 'none', dx: 0, dy: 0, ease: 'linear', glow: null, glowSize: 0, shake: 0, volume: 1, hidden: false, ...o });

describe('タイムライン操作', () => {
  it('移動は長さを保ち、0〜全体の長さに収まる（50ms単位）', () => {
    expect(dragClip(L(), 'move', 333, 3000)).toEqual({ start: 1350, end: 2350 });
    expect(dragClip(L(), 'move', -5000, 3000)).toEqual({ start: 0, end: 1000 });
    expect(dragClip(L(), 'move', 5000, 3000)).toEqual({ start: 2000, end: 3000 });
  });
  it('伸縮はフェード合計より短くならない', () => {
    expect(dragClip(L(), 'l', 900, 3000)).toEqual({ start: 1600, end: 2000 });
    expect(dragClip(L(), 'r', -900, 3000)).toEqual({ start: 1000, end: 1400 });
    expect(dragClip(L(), 'r', 5000, 3000)).toEqual({ start: 1000, end: 3000 });
    expect(dragClip(L(), 'l', -5000, 3000)).toEqual({ start: 0, end: 2000 });
  });
  it('効果音は開始時刻だけ動く', () => {
    expect(dragClip(L({ type: 'sound', start: 500, end: 500 }), 'move', 260, 3000)).toEqual({ start: 750, end: 750 });
  });
});

describe('プレイヤーの見た目計算', () => {
  it('範囲外は非表示、フェード・拡大・回転を時刻から計算', () => {
    expect(layerState(L(), 999)).toBeNull();
    expect(layerState(L(), 2001)).toBeNull();
    expect(layerState(L({ hidden: true }), 1500)).toBeNull();
    const s0 = layerState(L(), 1100)!;
    expect(s0.a).toBeCloseTo(0.5);
    const mid = layerState(L(), 1500)!;
    expect(mid).toMatchObject({ a: 1, scale: 1.5, rot: 45 });
    expect(layerState(L(), 1900)!.a).toBeCloseTo(0.5);
    expect(layerState(L({ move: 'left', dx: 40 }), 1000)!.x).toBe(-40);
  });
});

import { pickAuto, type AutoAnim } from '../src/anim/auto';
const an = (id: string, auto: Partial<NonNullable<AutoAnim['auto']>>, status = 'published'): AutoAnim => ({ id, name: id, dur: 1000, bgColor: '#000', bg: null, bgm: null, bgmVolume: 1, shake: 0, layers: [], status,
  auto: { on: true, actions: ['pon'], timing: 'start', priority: 0, random: true, gachas: [], chars: [], ...auto } });
describe('自動挿入の選択', () => {
  it('アクション・ON/OFF・公開・キャラ条件・優先順位・ランダム', () => {
    const list = [an('a', {}), an('b', { priority: 5, random: false }), an('c', { priority: 5, random: false }), an('d', { on: false, priority: 9 }), an('e', { priority: 9 }, 'hidden'), an('f', { priority: 20, chars: ['rino'] })];
    expect(pickAuto(list, 'chi', 'x')).toBeNull();
    expect(pickAuto(list, 'pon', 'x')!.id).toBe('b');
    expect(pickAuto(list, 'pon', 'rino')!.id).toBe('f');
    expect(pickAuto(list, 'pon', null)!.id).toBe('b');
    const r = [an('p', { priority: 1 }), an('q', { priority: 1 })];
    expect(pickAuto(r, 'pon', 'x', () => 0.99)!.id).toBe('q');
    expect(pickAuto(r, 'pon', 'x', () => 0)!.id).toBe('p');
    expect(pickAuto(undefined, 'pon', 'x')).toBeNull();
  });
});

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

import { buildPlan } from '../src/gacha/GachaSequence';
import { gachaAnims } from '../src/gacha/customAnims';
describe('ガチャ演出とアニメーションの連動（D-066）', () => {
  const A = (id: string) => ({ id, name: id, dur: 2000, bgColor: '#000', bg: null, bgm: null, bgmVolume: 1, shake: 0, layers: [] });
  const cat = {
    animations: [A('an_start'), A('an_res'), A('an_ssr'), A('an_mr'), A('an_char'), A('an_rarcfg')],
    banners: [{ id: 'g1', anims: { start: 'an_start', result: 'an_res', byRarity: { SSR: 'an_ssr', MR: 'an_mr', R: 'an_missing' } } }],
    characters: [{ id: 'c1', fx: { introAnim: 'an_char' } }, { id: 'c2', rarityId: 'MR' }, { id: 'c3' }, { id: 'c4' }],
    rarities: [{ id: 'N', introAnim: 'an_rarcfg' }],
  };
  const mk = (charId: string, rarity: any, kind = 'character') => ({ itemId: charId, rarity, isNew: true, points: 0, slot: 'normal', kind, charId, name: charId, world: '', attribute: '' }) as any;
  it('優先順位: キャラ専用 > ガチャのレアリティ別（独自→基準） > レアリティ設定。未公開は標準', () => {
    const g = gachaAnims(cat, 'g1');
    expect(g.start?.id).toBe('an_start');
    expect(g.result?.id).toBe('an_res');
    expect(g.item(mk('c1', 'SSR'))?.id).toBe('an_char');
    expect(g.item(mk('c2', 'LR'))?.id).toBe('an_mr');
    expect(g.item(mk('c3', 'SSR'))?.id).toBe('an_ssr');
    expect(g.item(mk('c3', 'R'))).toBeNull(); // 配信されていないIDは標準演出
    expect(g.item(mk('c4', 'N'))?.id).toBe('an_rarcfg');
    expect(gachaAnims(cat, 'none').start).toBeNull();
    // 麻雀演出は誤って指定されていてもガチャでは使わない（D-069）
    expect(gachaAnims({ ...cat, animations: [{ ...A('an_start'), kind: 'mahjong' }] }, 'g1').start).toBeNull();
  });
  it('演出順序に挿入され、結果は変えない', () => {
    const g = gachaAnims(cat, 'g1');
    const items = [mk('c3', 'SSR'), mk('c3', 'R'), ...Array.from({ length: 8 }, () => mk('c4', 'N'))];
    const pl = buildPlan(items, 'k', { start: g.start, result: g.result, item: g.item });
    const ks = pl.steps.map((s: any) => (s.k === 'custom' ? `custom:${s.id}${s.i !== undefined ? `@${s.i}` : ''}` : s.k));
    expect(ks.slice(0, 5)).toEqual(['intro', 'space', 'circle', 'custom:an_start', 'converge']);
    expect(ks).toContain('custom:an_ssr@0');
    expect(ks).toContain('custom:an_rarcfg@2');
    expect(ks.filter((k) => k === 'movie')).toHaveLength(0);
    expect(ks.slice(-2)).toEqual(['custom:an_res', 'result']);
    expect(pl.top).toBe('SSR');
    // 設定なしは従来どおり
    expect(buildPlan(items, 'k').steps.some((s: any) => s.k === 'custom')).toBe(false);
  });
});

describe('結果は1体ずつ立ち絵、演出は初入手のみ（D-085）', () => {
  const A = (id: string) => ({ id, name: id, dur: 2000, bgColor: '#000', bg: null, bgm: null, bgmVolume: 1, shake: 0, layers: [] });
  const cat = { animations: [A('an_c1')], banners: [{ id: 'g' }], characters: [{ id: 'c1', fx: { introAnim: 'an_c1' } }, { id: 'c2' }], rarities: [] };
  const mk = (charId: string, rarity: any, isNew = true) => ({ itemId: charId, rarity, isNew, points: 0, slot: 'normal', kind: 'character', charId, name: charId, world: '', attribute: '' }) as any;
  const keys = (items: any[]) => { const g = gachaAnims(cat, 'g'); return buildPlan(items, 'k', { item: g.item }).steps.filter((s: any) => s.i !== undefined).map((s: any) => `${s.k === 'custom' ? s.id : s.k}@${s.i}`); };
  it('10連: 立ち絵を順に表示し、演出のあるキャラは演出。同じ募集で2回目以降・所持済みは立ち絵のみ', () => {
    const items = [mk('c2', 'N'), mk('c1', 'SR'), mk('c2', 'R'), mk('c1', 'SR'), mk('c1', 'SR', false), ...Array.from({ length: 4 }, () => mk('c2', 'N')), mk('c2', 'SSR')];
    expect(keys(items)).toEqual(['show@0', 'an_c1@1', 'show@2', 'show@3', 'show@4', 'show@5', 'show@6', 'show@7', 'show@8', 'show@9']);
    // 初入手の標準キャラ SSR 以上は標準の登場ムービー
    expect(keys([mk('c2', 'N'), ...Array.from({ length: 8 }, () => mk('c2', 'N')), mk('c3', 'SSR')]).at(-1)).toBe('movie@9');
  });
  it('単発: 所持済みは演出なしで立ち絵のみ', () => {
    expect(keys([mk('c1', 'SR')])).toEqual(['an_c1@0']);
    expect(keys([mk('c1', 'SR', false)])).toEqual(['show@0']);
    expect(keys([mk('c2', 'N')])).toEqual(['movie@0']);
    expect(keys([mk('c2', 'N', false)])).toEqual(['show@0']);
  });
});

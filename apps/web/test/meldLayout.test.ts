import { describe, expect, it } from 'vitest';
import { meldLayout, relation } from '../src/game/meldLayout';

const shape = (s: ReturnType<typeof meldLayout>) => s.map((x) => (x.back ? 'B' : x.side ? (x.stacked !== undefined ? 'S+' : 'S') : 'T')).join('');

describe('副露の表示配置', () => {
  it('相対位置（四麻・三麻）', () => {
    expect(relation(1, 0, 4)).toBe('kami');
    expect(relation(1, 3, 4)).toBe('toi');
    expect(relation(1, 2, 4)).toBe('shimo');
    expect(relation(0, 2, 3)).toBe('kami');
    expect(relation(0, 1, 3)).toBe('shimo');
  });
  it('チー: 上家から、鳴いた牌が左端で横向き・残り2枚は昇順', () => {
    const s = meldLayout({ type: 'chi', tiles: [20, 16, 12], called: 12, from: 0 }, 1, 4);
    expect(shape(s)).toBe('STT');
    expect(s.map((x) => x.tile)).toEqual([12, 16, 20]);
  });
  it('ポン: 取得元で横向きの位置が変わる', () => {
    const m = { type: 'pon', tiles: [100, 101, 102], called: 102 };
    expect(shape(meldLayout({ ...m, from: 3 }, 0, 4))).toBe('STT');
    expect(shape(meldLayout({ ...m, from: 2 }, 0, 4))).toBe('TST');
    expect(shape(meldLayout({ ...m, from: 1 }, 0, 4))).toBe('TTS');
  });
  it('大明槓: 4枚・鳴いた牌のみ横向き', () => {
    const s = meldLayout({ type: 'minkan', tiles: [40, 41, 42, 43], called: 43, from: 2 }, 0, 4);
    expect(shape(s)).toBe('TSTT');
    expect(s.filter((x) => x.side)[0].tile).toBe(43);
  });
  it('加槓: 横向きの牌の上に4枚目を重ねる', () => {
    const s = meldLayout({ type: 'kakan', tiles: [100, 101, 102, 103], called: 102, from: 1 }, 0, 4);
    expect(shape(s)).toBe('TTS+');
    expect(s[2].stacked).toBe(103);
    expect(s.length).toBe(3);
  });
  it('暗槓: 両端を伏せる', () => {
    expect(shape(meldLayout({ type: 'ankan', tiles: [8, 9, 10, 11] }, 0, 4))).toBe('BTTB');
  });
});

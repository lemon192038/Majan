import { describe, expect, it } from 'vitest';
import { Game, RoundView, countsOf, kindOf, makeRules, seededRandInt, shanten } from '@mc/engine';
import { assist, decide, kindName, targetYaku } from '../src/index.js';

const rng = (seed: number) => { const r = seededRandInt(seed); return () => r(1_000_000) / 1_000_000; };
/** 牌種の配列から擬似 view（テスト用の手牌だけ持つ） */
function fakeView(kinds: number[], extra: Partial<RoundView['players'][number]> = {}): RoundView {
  const used = new Map<number, number>();
  const hand = kinds.map((k) => { const n = used.get(k) ?? 0; used.set(k, n + 1); return k * 4 + n; });
  const p = (h: number[] | null) => ({ hand: h, handCount: 13, drawn: null, melds: [], discards: [], riichi: false, seatWind: 27, ...(h ? extra : {}) });
  return { roundWind: 0, roundNumber: 0, dealer: 0, honba: 0, kyotaku: 0, points: [25000, 25000, 25000, 25000], doraIndicators: [33], wallRemaining: 60, turn: 0, phase: 'turn',
    lastDiscard: null, players: [p(hand), p(null), p(null), p(null)], legalActions: [], result: null } as unknown as RoundView;
}

describe('対局アシスト', () => {
  it('CPU対局の各手番で、合法かつ向聴を落とさない打牌を理由付きで推薦する（公開情報のみ）', () => {
    const rules = makeRules(4, { length: 'tonpuu' });
    let checked = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const g = new Game(rules, seededRandInt(seed));
      const rand = rng(seed + 50);
      while (!g.finished) {
        const r = g.round;
        while (r.phase !== 'ended') {
          const seat = r.pendingSeats()[0];
          const view = r.view(seat);
          view.players.forEach((pl, s) => { if (s !== seat) expect(pl.hand).toBeNull(); });
          const a = assist(view, seat, rules);
          expect(a.headline.length).toBeGreaterThan(0);
          if (a.kind === 'discard') {
            checked++;
            expect(view.legalActions.some((x) => x.type === 'discard' && x.tile === a.tile)).toBe(true);
            expect(a.reasons.length).toBeGreaterThan(0);
            expect(a.goals.length).toBeGreaterThan(0);
            const me = view.players[seat];
            const minS = Math.min(...view.legalActions.filter((x) => x.type === 'discard').map((x) => shanten(countsOf(me.hand!.filter((t) => t !== (x as any).tile).map(kindOf)), me.melds.length)));
            if (!view.players.some((pl, s) => s !== seat && pl.riichi)) expect(a.shanten).toBe(minS);
          }
          r.apply(seat, decide(view, seat, rules, { level: 12, personality: 'balance' }, rand, { allLast: g.isAllLast() }).action);
        }
        g.advance();
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('孤立した字牌を切る理由と有効牌を示す', () => {
    // 一二三萬 四五六筒 七八九索 二三索 五五筒 + 北（孤立）
    const v = fakeView([0, 1, 2, 12, 13, 14, 24, 25, 26, 19, 20, 13, 13, 30]);
    v.legalActions = v.players[0].hand!.map((t) => ({ type: 'discard', tile: t })) as any;
    const a = assist(v, 0, makeRules(4));
    expect(a.kind).toBe('discard');
    expect(kindOf(a.tile!)).toBe(30);
    expect(a.headline).toContain('北');
    expect(a.shanten).toBe(0);
    expect(a.waits!.map((w) => w.kind).sort()).toEqual([18, 21]);
    expect(a.reasons.join('')).toContain('聴牌');
  });

  it('目標役: 役牌・タンヤオ・混一色・七対子・国士・鳴きの役なし警告', () => {
    const r4 = makeRules(4);
    expect(targetYaku(fakeView([31, 31, 1, 2, 3, 12, 13, 14, 22, 23, 24, 6, 6]), 0, r4).some((g) => g.name.includes('白'))).toBe(true);
    expect(targetYaku(fakeView([1, 2, 3, 12, 13, 14, 21, 22, 23, 4, 4, 6, 7]), 0, r4).some((g) => g.name.includes('タンヤオ'))).toBe(true);
    expect(targetYaku(fakeView([0, 1, 2, 4, 5, 6, 7, 8, 8, 27, 27, 28, 12]), 0, r4).some((g) => g.name.includes('混一色'))).toBe(true);
    expect(targetYaku(fakeView([0, 0, 4, 4, 10, 10, 15, 15, 20, 20, 25, 28, 33]), 0, r4).some((g) => g.name === '七対子')).toBe(true);
    expect(targetYaku(fakeView([0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 3, 13]), 0, r4)[0].name).toContain('国士');
    // 鳴いていて役が見えない
    const open = fakeView([9, 10, 11, 24, 25, 26, 0, 8, 17, 18], { melds: [{ type: 'chi', tiles: [4 * 4, 5 * 4, 6 * 4], called: 4 * 4 } as any] });
    expect(targetYaku(open, 0, r4)[0].name).toContain('役がない');
    for (const g of targetYaku(fakeView([31, 31, 1, 2, 3, 12, 13, 14, 22, 23, 24, 6, 6]), 0, r4)) expect(g.reasons[0].length).toBeGreaterThan(10);
    expect(kindName(0)).toBe('一萬'); expect(kindName(33)).toBe('中');
  });
});

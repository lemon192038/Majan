import { describe, expect, it } from 'vitest';
import { Game, RuleConfig, countsOf, kindOf, makeRules, seededRandInt, shanten } from '@mc/engine';
import { LEVEL_NAMES, MAX_LEVEL, PERSONALITIES, PersonalityId, analyzeRecord, decide, levelParams } from '../src/index.js';

const rng = (seed: number) => { const r = seededRandInt(seed); return () => r(1_000_000) / 1_000_000; };

function playGame(rules: RuleConfig, seed: number, cfgs: { level: number; personality: PersonalityId }[], onDecide?: (seat: number, ms: number, type: string) => void) {
  const g = new Game(rules, seededRandInt(seed));
  const rand = rng(seed + 100);
  while (!g.finished) {
    const r = g.round;
    while (r.phase !== 'ended') {
      const seat = r.pendingSeats()[0];
      const view = r.view(seat);
      // 隠し情報が渡されていないこと
      view.players.forEach((p, s) => { if (s !== seat) expect(p.hand).toBeNull(); });
      expect(JSON.stringify(view)).not.toContain('"wall"');
      const t0 = performance.now();
      const d = decide(view, seat, rules, cfgs[seat], rand, { allLast: g.isAllLast() });
      onDecide?.(seat, performance.now() - t0, d.action.type);
      expect(d.reasons.length).toBeGreaterThan(0);
      r.apply(seat, d.action); // 不正な手なら例外
    }
    g.advance();
  }
  return g;
}

describe('CPU', () => {
  it('24段階の難易度・12性格', () => {
    expect(MAX_LEVEL).toBeGreaterThanOrEqual(20);
    expect(LEVEL_NAMES.length).toBe(MAX_LEVEL);
    expect(Object.keys(PERSONALITIES).length).toBe(12);
    for (let l = 1; l <= MAX_LEVEL; l++) expect(levelParams(l).level).toBe(l);
    // 難易度が上がるほど精度パラメータが悪化しない
    for (let l = 2; l <= MAX_LEVEL; l++) {
      const a = levelParams(l - 1), b = levelParams(l);
      expect(b.noise).toBeLessThanOrEqual(a.noise);
      expect(b.mistakeRate).toBeLessThanOrEqual(a.mistakeRate);
      expect(b.defenseModel).toBeGreaterThanOrEqual(a.defenseModel);
    }
  });

  it('全員CPUで四麻・三麻が完走し、不正な手を打たない', () => {
    const times: number[] = [];
    const cfg = [{ level: 1, personality: 'balance' as const }, { level: 8, personality: 'call' as const }, { level: 16, personality: 'defense' as const }, { level: 24, personality: 'attack' as const }];
    for (let seed = 1; seed <= 3; seed++) playGame(makeRules(4, { length: 'tonpuu' }), seed, cfg, (_, ms) => times.push(ms));
    playGame(makeRules(3, { length: 'tonpuu' }), 7, cfg.slice(1), (_, ms) => times.push(ms));
    times.sort((a, b) => a - b);
    // 制限時間内に応答（p99 < 1.5秒）
    expect(times[Math.floor(times.length * 0.99)]).toBeLessThan(1500);
  });

  it('高難易度ほど牌効率（向聴を落とさない打牌率）が低下しない', () => {
    const accuracy = (level: number) => {
      let ok = 0, total = 0;
      const rand = rng(level * 13);
      for (let seed = 1; seed <= 60; seed++) {
        const g = new Game(makeRules(4), seededRandInt(seed));
        const r = g.round;
        const view = r.view(r.dealer);
        if (view.legalActions.some((a) => a.type === 'tsumo' || a.type === 'kyuushu')) continue;
        const hand = view.players[r.dealer].hand!;
        const best = Math.min(...hand.map((t) => shanten(countsOf(hand.filter((x) => x !== t).map(kindOf)), 0)));
        const d = decide(view, r.dealer, g.rules, { level, personality: 'balance' }, rand);
        if (d.action.type !== 'discard') continue;
        const tile = d.action.tile;
        total++;
        if (shanten(countsOf(hand.filter((x) => x !== tile).map(kindOf)), 0) === best) ok++;
      }
      return ok / total;
    };
    const low = accuracy(1), mid = accuracy(12), high = accuracy(24);
    expect(high).toBeGreaterThanOrEqual(mid - 0.02);
    expect(mid).toBeGreaterThanOrEqual(low - 0.02);
    expect(high).toBeGreaterThan(0.9);
  });

  it('性格による傾向: 鳴き重視型は門前重視型より副露が多い', () => {
    const countCalls = (pers: PersonalityId) => {
      let calls = 0;
      for (let seed = 20; seed < 24; seed++) {
        const g = playGame(makeRules(4, { length: 'tonpuu' }), seed, [0, 1, 2, 3].map(() => ({ level: 14, personality: pers })));
        calls += g.record.rounds.reduce((a, r) => a + r.actions.filter((x) => x.action.type === 'pon' || x.action.type === 'chi').length, 0);
      }
      return calls;
    };
    expect(countCalls('call')).toBeGreaterThan(countCalls('menzen'));
  });

  it('理由は評価値と一致する（向聴理由なら実際に向聴が最小）', () => {
    const rand = rng(3);
    for (let seed = 1; seed <= 30; seed++) {
      const g = new Game(makeRules(4), seededRandInt(seed));
      const v = g.round.view(0);
      const d = decide(v, 0, g.rules, { level: 24, personality: 'balance' }, rand);
      if (!d.candidates || d.action.type !== 'discard') continue;
      const chosen = d.candidates.find((c) => c.tile === (d.action as { tile: number }).tile)!;
      if (d.reasons.some((r) => r.code === 'shanten')) expect(chosen.shanten).toBe(Math.min(...d.candidates.map((c) => c.shanten)));
      if (d.reasons.some((r) => r.code === 'ukeire' && r.text.includes('枚'))) {
        const same = d.candidates.filter((c) => c !== chosen && c.shanten === chosen.shanten);
        if (same.length) expect(chosen.ukeire).toBeGreaterThan(Math.max(...same.map((c) => c.ukeire)));
      }
    }
  });
});

describe('対局分析', () => {
  it('牌譜から統計・打牌振り返り・重要局面を生成', () => {
    const cfg = [0, 1, 2, 3].map((i) => ({ level: 6 + i * 5, personality: 'balance' as const }));
    const g = playGame(makeRules(4, { length: 'tonpuu' }), 42, cfg);
    const rec = JSON.parse(JSON.stringify(g.record));
    for (let s = 0; s < 4; s++) {
      const a = analyzeRecord(rec, s);
      expect(a.stats.rounds).toBe(rec.rounds.length);
      expect(a.reviews.length).toBeGreaterThan(0);
      for (const m of a.moments) expect(m.reason.length).toBeGreaterThan(0);
    }
    const total = [0, 1, 2, 3].map((s) => analyzeRecord(rec, s).stats);
    const wins = total.reduce((a, s) => a + s.wins, 0);
    const winRounds = rec.rounds.reduce((a: number, r: { result: { wins: unknown[] } }) => a + r.result.wins.length, 0);
    expect(wins).toBe(winRounds);
  });
});

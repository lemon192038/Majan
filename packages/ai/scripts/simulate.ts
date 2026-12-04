/** 難易度比較シミュレーション: npx tsx packages/ai/scripts/simulate.ts [games] [levelA] [levelB]
 *  席ごとに A,B,A,B を配置し席順を入れ替えて平均順位を比較する */
import { Game, makeRules, seededRandInt } from '@mc/engine';
import { decide } from '../src/index.js';
const games = Number(process.argv[2] ?? 40), A = Number(process.argv[3] ?? 24), B = Number(process.argv[4] ?? 1);
const rankSum: Record<number, number[]> = { [A]: [], [B]: [] };
for (let i = 0; i < games; i++) {
  const levels = i % 2 ? [A, B, A, B] : [B, A, B, A];
  const g = new Game(makeRules(4, { length: 'tonpuu' }), seededRandInt(1000 + i));
  const r0 = seededRandInt(5000 + i); const rand = () => r0(1e6) / 1e6;
  while (!g.finished) {
    const r = g.round;
    while (r.phase !== 'ended') { const s = r.pendingSeats()[0]; r.apply(s, decide(r.view(s), s, g.rules, { level: levels[s], personality: 'balance' }, rand, { allLast: g.isAllLast() }).action); }
    g.advance();
  }
  g.final!.forEach((f) => rankSum[levels[f.seat]].push(f.rank));
}
for (const l of [A, B]) console.log(`level ${l}: avg rank ${(rankSum[l].reduce((a, b) => a + b, 0) / rankSum[l].length).toFixed(3)} (n=${rankSum[l].length})`);

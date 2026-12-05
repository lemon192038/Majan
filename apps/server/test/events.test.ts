import { describe, expect, it } from 'vitest';
import { Game, makeRules, replayRecord, seededRandInt } from '@mc/engine';
import { publicEventList } from '../src/match/room.js';

/** 鳴き（チー/ポン/大明槓/暗槓/加槓）を優先するランダム対局で、演出用イベントと盤面の一致を検証 */
describe('演出用公開イベント', () => {
  it('全種類の副露・ツモ切り/手出し・リーチが盤面・牌譜と一致する', () => {
    const kinds = new Set<string>();
    let tsumogiri = 0, tedashi = 0, riichi = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const players of [4, 3] as const) {
        const rnd = seededRandInt(seed * 31 + players);
        const g = new Game(makeRules(players, { length: 'tonpuu' }), seededRandInt(seed * 13 + players));
        let steps = 0;
        while (!g.finished) {
          const r = g.round;
          while (r.phase !== 'ended') {
            const seat = r.pendingSeats()[0];
            const acts = r.legalActions(seat);
            const pref = acts.filter((a) => ['kakan', 'ankan', 'minkan', 'pon', 'chi'].includes(a.type));
            const a = pref.length && rnd(10) < 8 ? pref[rnd(pref.length)] : acts[rnd(acts.length)];
            r.apply(seat, a);
            if (++steps > 200000) throw new Error('loop');
          }
          const list = publicEventList(r.events);
          const dc = new Array(players).fill(0);
          for (const e of list) {
            expect(JSON.stringify(e)).not.toMatch(/"hand"|"wall"|"drawn"/);
            if (e.t === 'draw') expect('tile' in e).toBe(false);
            if (e.t === 'discard') {
              const d = r.players[e.seat].discards[e.di];
              expect(e.di).toBe(dc[e.seat]++);
              expect([d.tile, d.tsumogiri, d.riichi]).toEqual([e.tile, e.tsumogiri, e.riichi]);
              if (e.tsumogiri) tsumogiri++; else tedashi++;
              if (e.riichi) riichi++;
            }
            if (e.t === 'call') {
              kinds.add(e.meld.type);
              const m = r.players[e.seat].melds[e.mi];
              const n = e.meld.tiles.length;
              expect(m.tiles.slice(0, n)).toEqual(e.meld.tiles);
              if (e.meld.type === 'pon') { expect(n).toBe(3); expect(['pon', 'kakan']).toContain(m.type); }
              else expect(m.type).toBe(e.meld.type);
              if (e.meld.type === 'chi') { expect(n).toBe(3); expect((e.seat - e.meld.from! + players) % players).toBe(1); }
              if (e.meld.type === 'minkan' || e.meld.type === 'kakan' || e.meld.type === 'ankan') expect(n).toBe(4);
              if (e.meld.type === 'ankan') expect(e.meld.called).toBeUndefined();
              if (e.meld.type !== 'ankan') expect(e.meld.tiles).toContain(e.meld.called);
            }
          }
          // 鳴き後の手牌枚数: 手牌 + 副露の面子数×3 = 13 or 14
          r.players.forEach((p) => expect(p.hand.length + p.melds.length * 3).toBeGreaterThanOrEqual(13));
          g.advance();
        }
        expect(replayRecord(JSON.parse(JSON.stringify(g.record))).ok).toBe(true);
      }
    }
    expect([...kinds].sort()).toEqual(['ankan', 'chi', 'kakan', 'minkan', 'pon']);
    expect(tsumogiri).toBeGreaterThan(0);
    expect(tedashi).toBeGreaterThan(0);
    expect(riichi).toBeGreaterThan(0);
  });
});

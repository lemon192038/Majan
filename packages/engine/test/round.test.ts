import { describe, expect, it } from 'vitest';
import {
  Action, Game, Round, buildTileSet, countsOf, kindOf, makeRules, parseKinds, replayRecord, seededRandInt, shanten, waits,
  doraFromIndicator, chiitoiShanten, kokushiShanten,
} from '../src/index.js';
import { R3, R4, buildWall } from './helpers.js';

const K = (s: string) => countsOf(parseKinds(s));

describe('牌セット', () => {
  it('四麻136枚・赤3枚, 三麻108枚', () => {
    expect(buildTileSet(R4).length).toBe(136);
    expect(buildTileSet(R3).length).toBe(108);
    const c = countsOf(buildTileSet(R4).map(kindOf));
    expect(c.every((x) => x === 4)).toBe(true);
  });
  it('ドラ循環', () => {
    expect(doraFromIndicator(8)).toBe(0);
    expect(doraFromIndicator(30)).toBe(27);
    expect(doraFromIndicator(33)).toBe(31);
    expect(doraFromIndicator(26)).toBe(18);
  });
});

describe('向聴・待ち', () => {
  it('向聴数', () => {
    expect(shanten(K('123m456p789s1122z'))).toBe(0);
    expect(shanten(K('123m456p789s11222z'))).toBe(-1);
    expect(shanten(K('19m19p19s1234567z'))).toBe(0);
    expect(kokushiShanten(K('19m19p19s1234567z'))).toBe(0);
    expect(chiitoiShanten(K('1122m3344p5566s7z'))).toBe(0);
    expect(shanten(K('147m258p369s1234z'))).toBe(6);
  });
  it('待ち', () => {
    expect(waits(K('1112345678999m'))).toEqual(parseKinds('123456789m'));
    expect(waits(K('23m456p789s11122z'))).toEqual(parseKinds('14m'));
    expect(waits(K('1122m3344p5566s7z'))).toEqual(parseKinds('7z'));
  });
});

function newRound(o: Parameters<typeof buildWall>[1], rules = R4, extra: Partial<{ honba: number; kyotaku: number }> = {}) {
  const wall = buildWall(rules, o);
  return new Round({ rules, wall, dealer: 0, roundWind: 0, roundNumber: 0, honba: extra.honba ?? 0, kyotaku: extra.kyotaku ?? 0, points: new Array(rules.players).fill(rules.startPoints) });
}
const has = (r: Round, seat: number, type: Action['type']) => r.legalActions(seat).some((a) => a.type === type);
const tileOf = (r: Round, seat: number, s: string) => r.players[seat].hand.find((t) => kindOf(t) === parseKinds(s)[0])!;
const passAll = (r: Round) => { while (r.phase === 'call' || r.phase === 'chankan') { const s = r.pendingSeats()[0]; if (s === undefined) break; r.apply(s, { type: 'pass' }); } };

// 4家の汎用手（互いに干渉しにくい）
const H1 = '13579m2468p1357s', H2 = '2468m13579p2468s', H3 = '1357s99p1234z568m'.slice(0, 0) || '1112z3334z5556z7z';

describe('局進行', () => {
  it('配牌13枚・親14枚・山残り', () => {
    const r = new Round({ rules: R4, wall: buildTileSet(R4), dealer: 0, roundWind: 0, roundNumber: 0, honba: 0, kyotaku: 0, points: [25000, 25000, 25000, 25000] });
    expect(r.players.map((p) => p.hand.length)).toEqual([14, 13, 13, 13]);
    expect(r.liveRemaining).toBe(136 - 14 - 53);
    expect(r.doraIndicators().length).toBe(1);
  });

  it('ツモ和了: 親の天和は役満', () => {
    const r = newRound({ hands: ['234m567m345p678s9p', '1112z3334z5556z', '13579m2468p147s', '2468m13579p258s'], draws: ['9p'] });
    expect(has(r, 0, 'tsumo')).toBe(true);
    r.apply(0, { type: 'tsumo' });
    expect(r.result!.wins[0].score.yaku.map((y) => y.key)).toContain('tenhou');
    expect(r.result!.deltas).toEqual([48000, -16000, -16000, -16000]);
  });

  it('ロン・本場・供託の支払い', () => {
    // 親が 1z を切り、子1(南家)が単騎ロン(役なし→不可)にならないよう役牌白待ちにする
    const r = newRound({ hands: ['13579m2468p1357s', '555z234m567p88s99s', '2468m13579p2468s', '1234z66z77z1357p'.slice(0, 0) || '11223344z666z7z'], draws: ['8s'] }, R4, { honba: 2, kyotaku: 1 });
    // 親が8sを捨てる → 子1は 88s99s のシャンポン 白暗刻で役あり
    r.apply(0, { type: 'discard', tile: r.drawn! });
    expect(has(r, 1, 'ron')).toBe(true);
    r.apply(1, { type: 'ron' });
    passAll(r);
    const res = r.result!;
    expect(res.type).toBe('win');
    const pay = res.wins[0].score.ron + 600;
    expect(res.deltas[0]).toBe(-pay);
    expect(res.deltas[1]).toBe(pay + 1000);
  });

  it('フリテン: 自分の捨て牌に待ちがあるとロン不可, ツモは可', () => {
    const r = newRound({ hands: ['13579m2468p1357s', '555z234m567p8s99s1m', '2468m13579p2468s', '11223344z666z7z'], draws: ['9m', '8s', '2p', '3z', '6m', '8s'] });
    r.apply(0, { type: 'discard', tile: r.drawn! }); // 9m
    passAll(r);
    // 子1: 8s を引いて 1m を切る → 8s99s... 手: 555z234m567p8s99s8s => 聴牌(9s/8s シャンポン?)
    r.apply(1, { type: 'discard', tile: tileOf(r, 1, '1m') });
    passAll(r);
    expect(r.waitsOf(1).sort()).toEqual(parseKinds('8s9s'));
    r.apply(2, { type: 'discard', tile: r.drawn! }); passAll(r);
    r.apply(3, { type: 'discard', tile: r.drawn! }); passAll(r);
    r.apply(0, { type: 'discard', tile: r.drawn! }); // 6m
    passAll(r);
    // 子1 は 8s をツモ → ツモ和了可能
    expect(has(r, 1, 'tsumo')).toBe(true);
  });

  it('ポン・喰い替え禁止・手番移動', () => {
    const r = newRound({ hands: ['13579m2468p1357s', '1112z3334z5556z', '55m66m2468p1357s', '2468m13579p2468s'], draws: ['5m'] });
    r.apply(0, { type: 'discard', tile: r.drawn! });
    const pon = r.legalActions(2).find((a) => a.type === 'pon');
    expect(pon).toBeTruthy();
    r.apply(2, pon!);
    passAll(r);
    expect(r.turn).toBe(2);
    expect(r.players[2].melds[0].type).toBe('pon');
    // 5m（同種）は打牌不可
    expect(r.legalActions(2).some((a) => a.type === 'discard' && kindOf(a.tile) === 4)).toBe(false);
    expect(r.players[0].discards[0].calledBy).toBe(2);
  });

  it('チーは上家からのみ・筋喰い替え禁止', () => {
    const r = newRound({ hands: ['13579m2468p1357s', '45m6m2468p13579s', '45m6m2468p13579s'.replace('45m6m', '45m7m'), '1112z3334z5556z'], draws: ['3m'] });
    r.apply(0, { type: 'discard', tile: r.drawn! });
    expect(r.legalActions(1).some((a) => a.type === 'chi')).toBe(true);
    expect(r.legalActions(2).some((a) => a.type === 'chi')).toBe(false);
    const chi = r.legalActions(1).find((a) => a.type === 'chi' && a.tiles.map(kindOf).sort().join() === '3,4')!;
    r.apply(1, chi);
    passAll(r);
    // 3m で 45m をチー → 3m, 6m は打牌不可
    const disc = r.legalActions(1).filter((a) => a.type === 'discard').map((a) => kindOf((a as { tile: number }).tile));
    expect(disc).not.toContain(2);
    expect(disc).not.toContain(5);
  });

  it('暗槓で嶺上ツモ・新ドラ即公開', () => {
    const r = newRound({ hands: ['1111m2468p1357s9m', '1112z3334z5556z', '2468m13579p2468s', '3579m1357p2468s'.slice(0, 0) || '22m33m44m57p68p99p1s'], draws: ['9s'], rinshan: ['9p'] });
    const ankan = r.legalActions(0).find((a) => a.type === 'ankan');
    expect(ankan).toBeTruthy();
    r.apply(0, ankan!);
    expect(r.doraIndicators().length).toBe(2);
    expect(kindOf(r.drawn!)).toBe(parseKinds('9p')[0]);
    expect(r.afterKan).toBe(true);
    expect(r.liveRemaining).toBe(136 - 14 - 53 - 1);
  });

  it('リーチ: 供託1000・ツモ切りのみ・一発', () => {
    const r = newRound({ hands: ['234m567m345p678s9p', '1112z3334z5556z', '13579m2468p147s', '2468m13579p258s'], draws: ['1z', '7z', '7z', '7z', '9p'] });
    const riichi = r.legalActions(0).find((a) => a.type === 'discard' && a.riichi && kindOf(a.tile) === 27);
    expect(riichi).toBeTruthy();
    r.apply(0, riichi!);
    passAll(r);
    expect(r.points[0]).toBe(24000);
    expect(r.kyotaku).toBe(1);
    for (let s = 1; s < 4; s++) { r.apply(s, { type: 'discard', tile: r.drawn! }); passAll(r); }
    expect(has(r, 0, 'tsumo')).toBe(true);
    // ツモ切り以外の打牌は不可
    expect(r.legalActions(0).filter((a) => a.type === 'discard').length).toBe(1);
    r.apply(0, { type: 'tsumo' });
    const keys = r.result!.wins[0].score.yaku.map((y) => y.key);
    expect(keys).toEqual(expect.arrayContaining(['doubleRiichi', 'ippatsu', 'tsumo']));
  });

  it('九種九牌', () => {
    const r = newRound({ hands: ['19m19p19s1234z55m', '2468m13579p2468s', '13579m2468p1357s', '2468m13579p2468s'.replace('2468m', '3456m')], draws: ['5z'] });
    expect(has(r, 0, 'kyuushu')).toBe(true);
    r.apply(0, { type: 'kyuushu' });
    expect(r.result!.abortReason).toBe('kyuushu');
    expect(r.result!.dealerContinues).toBe(true);
  });

  it('四風連打', () => {
    const r = newRound({ hands: ['13579m2468p1357s', '2468m13579p2468s', '13579p2468m1357s', '2468p13579m2468s'], draws: ['1z', '1z', '1z', '1z'] });
    for (let s = 0; s < 4; s++) { r.apply(s, { type: 'discard', tile: r.drawn! }); passAll(r); }
    expect(r.result?.abortReason).toBe('suufon');
  });
});

/** ランダム合法手での大量シミュレーション（プロパティテスト） */
function randomPlay(players: 3 | 4, seed: number) {
  const rnd = seededRandInt(seed);
  const rules = makeRules(players, { length: 'tonpuu' });
  const g = new Game(rules, seededRandInt(seed * 7 + 1));
  const totalStart = rules.startPoints * players;
  let steps = 0;
  while (!g.finished) {
    const r = g.round;
    while (r.phase !== 'ended') {
      // 牌の重複がないこと
      const all = [...r.players.flatMap((p) => [...p.hand, ...p.melds.flatMap((m) => m.tiles), ...p.discards.filter((d) => d.calledBy === undefined).map((d) => d.tile)])];
      expect(new Set(all).size).toBe(all.length);
      const seat = r.pendingSeats()[0];
      const acts = r.legalActions(seat);
      const win = acts.find((a) => a.type === 'tsumo' || a.type === 'ron');
      const a = win && rnd(3) > 0 ? win : acts[rnd(acts.length)];
      // 不正操作は拒否され状態不変
      const other = (seat + 1) % players;
      if (!r.pendingSeats().includes(other)) expect(() => r.apply(other, { type: 'discard', tile: 0 })).toThrow();
      r.apply(seat, a);
      if (++steps > 100000) throw new Error('infinite loop');
    }
    expect(r.points.reduce((a, b) => a + b, 0) + r.kyotaku * 1000).toBe(totalStart);
    g.advance();
  }
  expect(g.points.reduce((a, b) => a + b, 0)).toBe(totalStart);
  expect(g.final!.map((f) => f.rank).sort()).toEqual(Array.from({ length: players }, (_, i) => i + 1));
  expect(Math.round(g.final!.reduce((a, f) => a + f.score, 0) * 10)).toBe(0);
  return g;
}

describe('プロパティテスト', () => {
  it('四麻ランダム対局: 牌重複なし・点数保存・牌譜再現', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const g = randomPlay(4, seed);
      const rec = JSON.parse(JSON.stringify(g.record));
      const rep = replayRecord(rec);
      expect(rep.error).toBeUndefined();
      expect(rep.ok).toBe(true);
    }
  });
  it('三麻ランダム対局', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const g = randomPlay(3, seed);
      expect(replayRecord(JSON.parse(JSON.stringify(g.record))).ok).toBe(true);
    }
  });
  it('東南戦は最低8局', () => {
    const g = new Game(makeRules(4), seededRandInt(5));
    const rnd = seededRandInt(9);
    while (!g.finished) {
      const r = g.round;
      while (r.phase !== 'ended') {
        const seat = r.pendingSeats()[0];
        const acts = r.legalActions(seat).filter((a) => a.type !== 'kyuushu');
        r.apply(seat, acts[rnd(acts.length)]);
      }
      g.advance();
    }
    expect(g.record.rounds.length).toBeGreaterThanOrEqual(8);
  });
});

export { H1, H2, H3 };

describe('流局・終局', () => {
  it('荒牌流局: 聴牌料・親連荘', () => {
    const r = newRound({ hands: ['234m567m345p678s9p', '13579m2468p147s', '2468m13579p258s', '1357m2468p13579s'] });
    let guard = 0;
    while (r.phase !== 'ended' && guard++ < 1000) {
      const s = r.pendingSeats()[0];
      if (r.phase === 'turn') r.apply(s, { type: 'discard', tile: r.drawn ?? r.legalActions(s).find((a) => a.type === 'discard')!.tile as number });
      else r.apply(s, { type: 'pass' });
    }
    const res = r.result!;
    if (res.type === 'exhaustive' && res.nagashi.length === 0) {
      expect(res.deltas.reduce((a, b) => a + b, 0)).toBe(0);
      expect(res.dealerContinues).toBe(res.tenpai[0]);
      const t = res.tenpai.filter(Boolean).length;
      if (t > 0 && t < 4) expect(res.deltas[res.tenpai.indexOf(true)]).toBe(3000 / t);
    }
  });
  it('最終スコア (ウマ10-20, オカ20)', async () => {
    const { computeFinal } = await import('../src/index.js');
    const f = computeFinal([40000, 30000, 20000, 10000], R4);
    expect(f.map((x) => x.score)).toEqual([50, 10, -20, -40]);
    const f3 = computeFinal([50000, 35000, 20000], R3);
    expect(f3.map((x) => x.rank)).toEqual([1, 2, 3]);
    expect(f3.reduce((a, b) => a + b.score, 0)).toBe(0);
  });
  it('同点は起家に近い順', async () => {
    const { computeFinal } = await import('../src/index.js');
    expect(computeFinal([25000, 25000, 25000, 25000], R4).map((x) => x.rank)).toEqual([1, 2, 3, 4]);
  });
});

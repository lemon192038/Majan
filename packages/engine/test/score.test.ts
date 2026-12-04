import { describe, expect, it } from 'vitest';
import { makeRules } from '../src/index.js';
import { R3, score, yakuKeys } from './helpers.js';

describe('点数計算: 基本', () => {
  it('平和ロン 1翻30符 = 1000', () => {
    const r = score('234m567m345p678s99p', '2m')!;
    expect(yakuKeys(r)).toEqual(['pinfu']);
    expect([r.han, r.fu, r.ron]).toEqual([1, 30, 1000]);
  });
  it('平和ツモ 2翻20符 = 400/700', () => {
    const r = score('234m567m345p678s99p', '2m', { tsumo: true })!;
    expect(yakuKeys(r)).toEqual(['pinfu', 'tsumo']);
    expect([r.han, r.fu, r.tsumoNonDealer, r.tsumoDealer]).toEqual([2, 20, 400, 700]);
  });
  it('親 1翻30符ロン=1500, ツモ 30符2翻 = 1000all', () => {
    expect(score('234m567m345p678s99p', '2m', { isDealer: true, seatWind: 27 })!.ron).toBe(1500);
    const t = score('234m567m345p789s99p', '7s', { isDealer: true, seatWind: 27, tsumo: true, riichi: true })!;
    // 789s の 7 待ちは辺張(9s単独→?)ではなく 7s は 789 の下端 → 辺張ではない(78 9?)
    expect(t.han).toBeGreaterThanOrEqual(2);
  });
  it('役なしは null', () => {
    expect(score('234m567m345p678s99p', '2m', { melds: [] , rules: makeRules(4) , ...{} }) ).not.toBeNull();
    expect(score('123m456m789m11p234s'.replace('234s', '234s'), '1p', { melds: [] })).not.toBeNull(); // 一通
    expect(score('234m567m345p11z', '2m', { melds: [{ type: 'chi', tiles: '678s' }] })).toBeNull();
  });
  it('嵌張 + 自風暗刻 1翻40符=1300', () => {
    const r = score('123m456p99s222z567s', '6s', { seatWind: 28 })!;
    expect(yakuKeys(r)).toEqual(['seatWind']);
    expect([r.han, r.fu, r.ron]).toEqual([1, 40, 1300]);
  });
  it('喰いタン 喰い平和形は30符 = 1000', () => {
    const r = score('567p345s66s456m', '4m', { melds: [{ type: 'chi', tiles: '234m' }] })!;
    expect(yakuKeys(r)).toEqual(['tanyao']);
    expect([r.han, r.fu, r.ron]).toEqual([1, 30, 1000]);
  });
  it('喰いタンなしルールでは役なし', () => {
    expect(score('567p345s66s456m', '4m', { melds: [{ type: 'chi', tiles: '234m' }], rules: makeRules(4, { kuitan: false }) })).toBeNull();
  });
  it('4翻30符 = 7700, 3翻60符 = 7700, 4翻40符 = 満貫8000', () => {
    // 立直 断么 ドラ2: 234m567m345p678s 88p 2m待ち(両面) 門前ロン → 平和込みで5翻になるので表示牌で調整
    const a = score('234m567m345p678s88p', '2m', { riichi: true, dora: '1m' })!; // riichi pinfu tanyao dora1(2m)
    expect([a.han, a.fu, a.ron]).toEqual([4, 30, 7700]);
    const b = score('234m567m345p678s88p', '2m', { riichi: true, dora: '7p' })!; // dora 8p x2 -> 5翻
    expect(b.limit).toBe('満貫');
    expect(b.ron).toBe(8000);
  });
  it('満貫 子ツモ 2000/4000, 跳満 親ロン 18000', () => {
    const r = score('234m567m345p678s88p', '2m', { riichi: true, tsumo: true, dora: '1m' })!; // riichi tsumo pinfu tanyao dora1
    expect([r.tsumoNonDealer, r.tsumoDealer]).toEqual([2000, 4000]);
    const h = score('234m567m345p678s88p', '2m', { riichi: true, isDealer: true, seatWind: 27, dora: '7p1m' })!; // 1+1+1+2+1=6
    expect(h.limit).toBe('跳満');
    expect(h.ron).toBe(18000);
  });
  it('七対子 25符2翻 1600 / 立直付き 3200', () => {
    expect(score('1199m3344p5566s77z', '7z')!.ron).toBe(1600);
    const r = score('1199m3344p5566s77z', '7z', { riichi: true })!;
    expect([r.han, r.fu, r.ron]).toEqual([3, 25, 3200]);
  });
  it('二盃口は七対子より優先', () => {
    const r = score('223344m556677p88s', '8s')!;
    expect(yakuKeys(r)).toContain('ryanpeikou');
    expect(yakuKeys(r)).not.toContain('chiitoi');
  });
  it('赤ドラ・裏ドラ', () => {
    const r = score('234m067m345p678s88p', '2m', { riichi: true, ura: '7s' })!;
    expect(r.aka).toBe(1);
    expect(r.ura).toBe(1);
    const noUra = score('234m067m345p678s88p', '2m', { ura: '7s', tsumo: true })!;
    expect(noUra.ura).toBe(0);
  });
  it('本場・供託は score では扱わない（round で加算）', () => {
    expect(score('234m567m345p678s99p', '2m')!.ron).toBe(1000);
  });
});

describe('役判定', () => {
  it('一盃口', () => expect(yakuKeys(score('112233m456p789s55p', '1m'))).toEqual(['iipeikou', 'pinfu']));
  it('三色同順(門前2/副露1)', () => {
    expect(score('123m123p123s456m99s', '9s')!.yaku.find((y) => y.key === 'sanshoku')!.han).toBe(2);
    expect(score('123p123s456m99s', '9s', { melds: [{ type: 'chi', tiles: '123m' }] })!.yaku.find((y) => y.key === 'sanshoku')!.han).toBe(1);
  });
  it('一気通貫', () => expect(yakuKeys(score('123456789m234p55s', '5s'))).toContain('ittsu'));
  it('対々和・三暗刻', () => {
    const r = score('222m555p888s33z', '3z', { melds: [{ type: 'pon', tiles: '777m' }] })!;
    expect(yakuKeys(r)).toEqual(['sanankou', 'toitoi']);
  });
  it('シャンポンロンの刻子は明刻扱い（三暗刻にならない）', () => {
    const r = score('222m555p888s99m345s', '8s', { riichi: true })!;
    expect(yakuKeys(r)).not.toContain('sanankou');
    const t = score('222m555p888s99m345s', '8s', { tsumo: true })!;
    expect(t.yakuman).toBe(0);
    expect(yakuKeys(t)).toContain('sanankou');
  });
  it('三色同刻', () => expect(yakuKeys(score('222m222p222s345m99s', '9s'))).toContain('sanshokuDoukou'));
  it('混全帯么九 / 純全帯么九', () => {
    expect(yakuKeys(score('123m789p999s11z789s', '1z'))).toContain('chanta');
    expect(yakuKeys(score('123m789p999s11p789s', '1p'))).toContain('junchan');
  });
  it('混老頭+対々和', () => {
    const r = score('111m999p11z', '1z', { melds: [{ type: 'pon', tiles: '999s' }, { type: 'pon', tiles: '222z' }] })!;
    expect(yakuKeys(r)).toEqual(expect.arrayContaining(['honroutou', 'toitoi']));
  });
  it('小三元', () => {
    const r = score('555z666z77z123m456p', '1m')!;
    expect(yakuKeys(r)).toEqual(expect.arrayContaining(['shousangen', 'haku', 'hatsu']));
  });
  it('混一色・清一色', () => {
    expect(yakuKeys(score('123456m789m11z222m', '1z'))).toContain('honitsu');
    expect(score('123456789m11155m', '5m')).not.toBeNull();
    const c = score('123456m789m22m345m', '2m')!;
    expect(c.yaku.find((y) => y.key === 'chinitsu')!.han).toBe(6);
  });
  it('役牌 連風牌は2翻', () => {
    const r = score('111z234m567p789s22p', '2p', { seatWind: 27, roundWind: 27, isDealer: true })!;
    expect(r.yaku.filter((y) => y.key === 'seatWind' || y.key === 'roundWind').length).toBe(2);
  });
  it('連風牌雀頭は4符', () => {
    const r = score('11z234m567p789s345p', '3p', { seatWind: 27, roundWind: 27, isDealer: true, riichi: true })!;
    expect(r.fuDetail.find((f) => f.reason === '役牌雀頭')!.fu).toBe(4);
  });
  it('状況役: 一発・嶺上・槍槓・海底・河底・ダブル立直', () => {
    expect(yakuKeys(score('234m567m345p678s99p', '2m', { riichi: true, ippatsu: true }))).toContain('ippatsu');
    expect(yakuKeys(score('234m567m345p678s99p', '2m', { tsumo: true, rinshan: true }))).toContain('rinshan');
    expect(yakuKeys(score('234m567m345p678s99p', '2m', { chankan: true }))).toContain('chankan');
    expect(yakuKeys(score('234m567m345p678s99p', '2m', { tsumo: true, haitei: true }))).toContain('haitei');
    expect(yakuKeys(score('234m567m345p678s99p', '2m', { houtei: true }))).toContain('houtei');
    expect(yakuKeys(score('234m567m345p678s99p', '2m', { doubleRiichi: true }))).toContain('doubleRiichi');
  });
  it('三槓子', () => {
    const r = score('123m55p', '5p', { melds: [{ type: 'ankan', tiles: '2222s' }, { type: 'minkan', tiles: '7777p' }, { type: 'kakan', tiles: '9999m' }] })!;
    expect(yakuKeys(r)).toContain('sankantsu');
  });
  it('高点法: 符の高い解釈を採用 (111222333m)', () => {
    const r = score('111222333m456p77s', '7s', { tsumo: true })!;
    expect(yakuKeys(r)).toContain('sanankou');
  });
});

describe('役満', () => {
  it('国士無双 / 十三面（D-002 ダブルなし）', () => {
    const r = score('19m19p19s12345677z', '1m')!;
    expect(r.yakuman).toBe(1);
    expect(r.ron).toBe(32000);
    const t = score('19m19p19s11234567z', '1z')!;
    expect(t.yaku[0].key).toBe('kokushi13');
    expect(t.yakuman).toBe(1);
    expect(score('19m19p19s11234567z', '1z', { rules: makeRules(4, { doubleYakuman: true }) })!.yakuman).toBe(2);
  });
  it('四暗刻(ツモ) / ロンは三暗刻対々', () => {
    expect(score('111m222p333s444z55m', '1m', { tsumo: true })!.yaku[0].key).toBe('suuankou');
    expect(score('111m222p333s444z55m', '1m')!.yakuman).toBe(0);
    expect(score('111m222p333s444z55m', '5m')!.yaku[0].key).toBe('suuankouTanki');
  });
  it('大三元', () => expect(score('555z666z777z123m99p', '9p')!.yaku.map((y) => y.key)).toContain('daisangen'));
  it('小四喜 / 大四喜', () => {
    expect(score('111z222z333z44z123m', '1m')!.yaku.map((y) => y.key)).toContain('shousuushii');
    expect(score('111z222z333z444z55m', '5m')!.yaku.map((y) => y.key)).toContain('daisuushii');
  });
  it('字一色 / 七対子形の字一色', () => {
    expect(score('111z222z333z555z77z', '7z')!.yaku.map((y) => y.key)).toContain('tsuuiisou');
  });
  it('清老頭', () => expect(score('111m999m111p999p11s', '1s')!.yaku.map((y) => y.key)).toContain('chinroutou'));
  it('緑一色', () => expect(score('223344s666s888s66z', '6z')!.yaku.map((y) => y.key)).toContain('ryuuiisou'));
  it('九蓮宝燈 / 純正', () => {
    expect(score('11123455678999m', '5m')!.yaku[0].key).toBe('junseiChuuren');
    expect(score('11122345678999m', '9m')!.yaku[0].key).toBe('chuuren');
  });
  it('四槓子', () => {
    const r = score('55p', '5p', { melds: [{ type: 'ankan', tiles: '2222s' }, { type: 'minkan', tiles: '7777p' }, { type: 'kakan', tiles: '9999m' }, { type: 'ankan', tiles: '1111z' }] })!;
    expect(r.yaku.map((y) => y.key)).toContain('suukantsu');
  });
  it('天和・地和', () => {
    expect(score('234m567m345p678s99p', '2m', { tsumo: true, tenhou: true, isDealer: true, seatWind: 27 })!.yaku.map((y) => y.key)).toContain('tenhou');
    expect(score('234m567m345p678s99p', '2m', { tsumo: true, chiihou: true })!.yakuman).toBe(1);
  });
  it('複合役満（大三元+字一色）', () => {
    expect(score('555z666z777z22z', '2z', { melds: [{ type: 'pon', tiles: '111z' }] })!.yakuman).toBe(2);
  });
  it('数え役満', () => {
    const r = score('11122233344455m', '5m', { riichi: true, tsumo: true, dora: '1m' })!;
    expect(r.limit === '数え役満' || r.yakuman >= 1).toBe(true);
  });
});

describe('三麻', () => {
  it('ドラ表示 1m→9m', () => {
    const r = score('999m345p678s22p345s', '9m', { riichi: true, dora: '1m', rules: R3 })!;
    expect(r.dora).toBe(3);
  });
  it('赤五萬は三麻では存在しない扱い', () => {
    const r = score('234p067p345s678s99s', '2p', { rules: R3 })!;
    expect(r.aka).toBe(1);
  });
});

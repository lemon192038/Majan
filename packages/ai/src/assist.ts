import {
  RoundView, RuleConfig, TileId, TileKind, countsOf, doraFromIndicator, isDragon, isHonor, isYaochu, kindOf, shanten, waits,
} from '@mc/engine';
import { CandidateEval, GameContext, decide } from './decide.js';
import { allowedFor, threats, visibleCounts } from './eval.js';
import { MAX_LEVEL } from './params.js';

/**
 * 対局アシスト（プレイヤー向けの打牌・目標役の助言）。
 * 入力は自分の席から見える情報（RoundView）のみ。他家手牌・牌山は参照しない（CPU と同じ制約）。
 * 判断は最上位 CPU（バランス型・ゆらぎなし）の評価をそのまま使い、理由は評価値の差から作る。
 */
export interface AssistOption { tile: TileId; kind: TileKind; shanten: number; ukeire: number; text: string }
export interface AssistGoal { name: string; reasons: string[] }
export interface AssistAdvice {
  kind: 'discard' | 'call' | 'win' | 'wait' | 'none';
  headline: string;
  tile?: TileId;
  riichi?: boolean;
  reasons: string[];
  /** 現在の向聴（打牌前 14 枚なら打牌後の最良値） */
  shanten: number;
  ukeireKinds: TileKind[];
  ukeire: number;
  waits?: { kind: TileKind; left: number }[];
  alternatives: AssistOption[];
  goals: AssistGoal[];
  caution?: string;
}

const NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const SUIT = ['萬', '筒', '索'];
const HONOR = ['東', '南', '西', '北', '白', '發', '中'];
export const kindName = (k: TileKind) => (k >= 27 ? HONOR[k - 27] : `${NUM[k % 9]}${SUIT[Math.floor(k / 9)]}`);
const shantenText = (s: number) => (s < 0 ? '和了形' : s === 0 ? '聴牌' : `${s}向聴`);
const listKinds = (ks: TileKind[], max = 6) => ks.slice(0, max).map(kindName).join('・') + (ks.length > max ? ` ほか${ks.length - max}種` : '');

export function assist(view: RoundView, seat: number, rules: RuleConfig, game: GameContext = { allLast: false }): AssistAdvice {
  const me = view.players[seat];
  const hand = me.hand ?? [];
  const acts = view.legalActions;
  const meldsN = me.melds.length;
  const visible = visibleCounts(view, seat);
  const allowed = allowedFor(rules);
  const goals = targetYaku(view, seat, rules);
  const caution = threatText(view, seat);
  const base: AssistAdvice = { kind: 'none', headline: '', reasons: [], shanten: 99, ukeireKinds: [], ukeire: 0, alternatives: [], goals, caution };

  if (!acts.length) {
    // 自分の手番ではない: 手牌の状況だけ説明
    const s = shanten(countsOf(hand.map(kindOf)), meldsN);
    const ws = hand.length % 3 === 1 ? waits(countsOf(hand.map(kindOf)), meldsN, allowed) : [];
    return { ...base, kind: ws.length ? 'wait' : 'none', headline: ws.length ? `聴牌中：${listKinds(ws)}待ち` : `現在 ${shantenText(s)}。他家の手番です`, shanten: s,
      waits: ws.map((k) => ({ kind: k, left: Math.max(0, 4 - visible[k]) })), reasons: ws.length ? ['和了牌が出たらロン、ツモったらツモを押してください。'] : ['次の自分の手番でアシストを押すと打牌の助言を表示します。'] };
  }
  const win = acts.find((a) => a.type === 'tsumo' || a.type === 'ron');
  if (win) return { ...base, kind: 'win', headline: win.type === 'tsumo' ? 'ツモ和了できます！' : 'ロン和了できます！', shanten: -1, reasons: ['和了形が完成し役もあるため、和了を選ぶのが基本です。'] };

  const cpu = { level: MAX_LEVEL, personality: 'balance' as const };
  const d = decide(view, seat, rules, cpu, () => 0.999, game);

  if (view.phase !== 'turn') {
    const a = d.action;
    const t = view.lastDiscard ? kindName(kindOf(view.lastDiscard.tile)) : '';
    const yes = a.type === 'pon' || a.type === 'chi' || a.type === 'minkan';
    const label = a.type === 'pon' ? 'ポン' : a.type === 'chi' ? 'チー' : a.type === 'minkan' ? 'カン' : '';
    return { ...base, kind: 'call', headline: yes ? `${t}を${label}しましょう` : `${t}は鳴かずにスキップしましょう`, shanten: shanten(countsOf(hand.map(kindOf)), meldsN),
      reasons: [...d.reasons.map((r) => r.text + '。'), yes ? '鳴くと門前役（リーチ・平和など）は付かなくなる点に注意。' : '門前を保つとリーチや裏ドラで打点を伸ばせます。'] };
  }

  if (d.action.type === 'kyuushu') return { ...base, kind: 'none', headline: '九種九牌で流局できます', reasons: [d.reasons[0].text + '。国士無双を狙わないなら流すのが無難です。'] };
  if (d.action.type === 'ankan' || d.action.type === 'kakan') return { ...base, kind: 'none', headline: 'カンしましょう', reasons: [d.reasons[0].text + '。ドラが1枚増えます。'] };

  const cands: CandidateEval[] = d.candidates ?? [];
  const pickTile = d.action.type === 'discard' ? d.action.tile : cands[0]?.tile;
  if (pickTile === undefined) return { ...base, headline: '選択肢がありません' };
  const best = cands.find((c) => c.tile === pickTile) ?? cands[0];
  const restOf = (t: TileId) => hand.filter((x) => x !== t);
  const ukeOf = (t: TileId) => {
    const rest = countsOf(restOf(t).map(kindOf)); const s = shanten(rest, meldsN); const out: TileKind[] = [];
    for (let k = 0; k < 34; k++) { if (!allowed(k) || visible[k] >= 4) continue; rest[k]++; if (shanten(rest, meldsN) < s) out.push(k); rest[k]--; }
    return out;
  };
  const bestK = kindOf(pickTile);
  const ukeK = ukeOf(pickTile);
  const reasons: string[] = [];
  const riichi = d.action.type === 'discard' && !!d.action.riichi;
  // 同じ牌種の重複を除いた次点候補
  const seen = new Set([bestK]);
  const others = cands.filter((c) => { const k = kindOf(c.tile); if (seen.has(k)) return false; seen.add(k); return true; });
  if (best) {
    reasons.push(`${kindName(bestK)}を切ると ${shantenText(best.shanten)}${best.shanten > 0 ? `、有効牌は ${ukeK.length}種 ${best.ukeire}枚（${listKinds(ukeK)}）` : ''}。`);
    const next = others[0];
    if (next) {
      if (next.shanten > best.shanten) reasons.push(`${kindName(kindOf(next.tile))}など他の牌を切ると ${shantenText(next.shanten)} に後退します。`);
      else if (next.ukeire < best.ukeire) reasons.push(`次点の${kindName(kindOf(next.tile))}切りより有効牌が ${best.ukeire - next.ukeire}枚多く、聴牌・和了に近づきやすいです。`);
      if (best.danger + 0.05 < next.danger && caution) reasons.push(`リーチ者・仕掛けている相手に対して比較的安全な牌です。`);
      if (best.value > next.value + 0.2) reasons.push('ドラや役になる牌を残して打点を保てます。');
    }
    if (isHonor(bestK) && !reasons.some((r) => r.includes('安全'))) reasons.push(`${kindName(bestK)}は${isDragon(bestK) || bestK === me.seatWind || bestK === 27 + view.roundWind ? '役牌ですが重なっておらず' : '役にならない字牌で'}、順子にならないため早めに整理する牌です。`);
    else if (!isHonor(bestK) && isYaochu(bestK) && best.shanten > 0) reasons.push(`${kindName(bestK)}（端の牌）は使える形が少なく、中央の牌より受け入れが狭い牌です。`);
  }
  for (const r of d.reasons) if (r.code === 'riichi' || r.code === 'dama' || r.code === 'defense') reasons.push(r.text + '。');
  let ws: { kind: TileKind; left: number }[] | undefined;
  if (best && best.shanten === 0) {
    const w = waits(countsOf(restOf(pickTile).map(kindOf)), meldsN, allowed);
    ws = w.map((k) => ({ kind: k, left: Math.max(0, 4 - visible[k]) }));
    const left = ws.reduce((a, b) => a + b.left, 0);
    reasons.push(`聴牌します：${listKinds(w)}待ち（残り約${left}枚）。${left <= 3 ? '残りが少ない待ちです。' : ''}`);
  }
  const alternatives: AssistOption[] = others.slice(0, 2).map((c) => {
    const k = kindOf(c.tile);
    const diff = c.shanten > (best?.shanten ?? 0) ? `向聴が戻る（${shantenText(c.shanten)}）` : `有効牌 ${c.ukeire}枚${c.ukeire === best?.ukeire ? '（同数。どちらでも大差なし）' : ''}`;
    return { tile: c.tile, kind: k, shanten: c.shanten, ukeire: c.ukeire, text: `${kindName(k)}切り：${diff}${c.danger > (best?.danger ?? 0) + 0.05 && caution ? '・危険度が高い' : ''}` };
  });
  return { ...base, kind: 'discard', headline: `${kindName(bestK)}を${riichi ? '切ってリーチ' : '切りましょう'}`, tile: pickTile, riichi, reasons,
    shanten: best?.shanten ?? 99, ukeireKinds: ukeK, ukeire: best?.ukeire ?? 0, waits: ws, alternatives };
}

function threatText(view: RoundView, seat: number): string | undefined {
  const th = threats(view, seat, 2).filter((t) => t.level >= 1);
  if (!th.length) return undefined;
  const who = th.map((t) => (view.players[t.seat].riichi ? 'リーチ者' : '仕掛けている相手')).filter((v, i, a) => a.indexOf(v) === i).join('・');
  return `${who}がいます。聴牌から遠いときは安全な牌（相手の捨て牌と同じ牌など）を優先しましょう。`;
}

/** 手牌から狙える役と、その理由（公開情報＋自分の手牌のみ） */
export function targetYaku(view: RoundView, seat: number, rules: RuleConfig): AssistGoal[] {
  const me = view.players[seat];
  const hand = (me.hand ?? []).map(kindOf);
  const meldKinds = me.melds.map((m) => m.tiles.map(kindOf));
  const open = me.melds.some((m) => m.type !== 'ankan');
  const all = [...hand, ...meldKinds.flat()];
  const c = countsOf(all);
  const hc = countsOf(hand);
  const meldsN = me.melds.length;
  const s = shanten(hc, meldsN);
  const roundWind = 27 + view.roundWind;
  const yakuhaiKinds = [31, 32, 33, me.seatWind, roundWind];
  const out: { g: AssistGoal; score: number }[] = [];
  const add = (name: string, score: number, ...reasons: string[]) => out.push({ g: { name, reasons }, score });

  // 役牌
  for (const k of [...new Set(yakuhaiKinds)]) {
    const label = k >= 31 ? '三元牌' : k === me.seatWind && k === roundWind ? '自風・場風（ダブ）' : k === me.seatWind ? '自風' : '場風';
    if (c[k] >= 3) add(`役牌（${kindName(k)}）`, 100, `${kindName(k)}が3枚そろっているので役が確定しています（${label}）。`);
    else if (hc[k] === 2) add(`役牌（${kindName(k)}）`, 70, `${kindName(k)}が2枚あります（${label}）。もう1枚出たらポンで1翻確定、鳴いても役が付きます。`);
  }
  // 断么九
  const yaoHand = hand.filter(isYaochu).length;
  const yaoMeld = meldKinds.some((m) => m.some(isYaochu));
  if (!yaoMeld && (rules.kuitan || !open) && yaoHand <= 3) add('断么九（タンヤオ）', 80 - yaoHand * 10, yaoHand === 0 ? '么九牌（1・9・字牌）が1枚もありません。このまま2〜8の牌だけで作れば役になります。' : `么九牌（1・9・字牌）が${yaoHand}枚だけです。${listKinds([...new Set(hand.filter(isYaochu))])}を先に切れば2〜8だけの手になり、鳴いても付く役です${rules.kuitan ? '' : '（このルールでは門前のみ）'}。`);
  // 染め手
  for (let su = 0; su < 3; su++) {
    const inSuit = all.filter((k) => !isHonor(k) && Math.floor(k / 9) === su).length;
    const honors = all.filter(isHonor).length;
    const otherSuit = all.length - inSuit - honors;
    if (inSuit >= 8 && otherSuit <= 3) {
      if (honors === 0 && inSuit >= 10) add(`清一色（${SUIT[su]}子）`, 60 + inSuit, `${SUIT[su]}子が${inSuit}枚あります。他の色を切って${SUIT[su]}子だけにすると6翻（鳴いて5翻）の高打点です。`);
      else add(`混一色（${SUIT[su]}子＋字牌）`, 50 + inSuit + honors, `${SUIT[su]}子${inSuit}枚・字牌${honors}枚で、他の色は${otherSuit}枚だけです。${SUIT[su]}子と字牌だけにすると3翻（鳴いて2翻）になります。`);
    }
  }
  // 七対子・対々和
  const pairs = hc.filter((x) => x >= 2).length;
  if (!meldsN && pairs >= 4) add('七対子', 40 + pairs * 8, `対子（同じ牌2枚）が${pairs}組あります。7組そろえれば和了、順子を作りにくい手で有効です。`);
  const trip = c.filter((x) => x >= 3).length + 0;
  if (pairs + meldKinds.filter((m) => m[0] === m[1]).length >= 4 && meldKinds.every((m) => m[0] === m[1]) && trip + pairs >= 4) add('対々和（トイトイ）', 35 + pairs * 6, `対子・刻子が多い形です（対子${pairs}組）。ポンを重ねて全部を刻子にすると2翻です。`);
  // 一気通貫・三色同順
  for (let su = 0; su < 3; su++) {
    const has = (n: number) => c[su * 9 + n] > 0;
    const parts = [0, 3, 6].map((b) => [0, 1, 2].filter((i) => has(b + i)).length);
    const got = parts.reduce((a, b) => a + b, 0);
    if (got >= 7 && parts.every((x) => x >= 2)) {
      const miss = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((n) => !has(n)).map((n) => su * 9 + n);
      add(`一気通貫（${SUIT[su]}子）`, 45 + got * 3, `${SUIT[su]}子の1〜9のうち${got}種類があります${miss.length ? `（足りないのは${listKinds(miss)}）` : ''}。123・456・789 がそろうと2翻（鳴いて1翻）です。`);
    }
  }
  for (let n = 0; n < 7; n++) {
    const per = [0, 1, 2].map((su) => [0, 1, 2].filter((i) => c[su * 9 + n + i] > 0).length);
    const got = per.reduce((a, b) => a + b, 0);
    if (got >= 7 && per.every((x) => x >= 2)) add(`三色同順（${NUM[n]}${NUM[n + 1]}${NUM[n + 2]}）`, 42 + got * 3, `萬子・筒子・索子の${n + 1}${n + 2}${n + 3}がそろいかけています（9枚中${got}種）。3色そろうと2翻（鳴いて1翻）です。`);
  }
  // 国士無双
  const yaoKinds = new Set(hand.filter(isYaochu)).size;
  if (!meldsN && yaoKinds >= 10) add('国士無双（役満）', 90 + yaoKinds, `么九牌が${yaoKinds}種類あります。13種類すべての1・9・字牌をそろえる役満が狙えます。`);
  // 平和
  if (!open && !out.some((o) => o.g.name.startsWith('七対子') && o.score > 70)) {
    const honorPairs = yakuhaiKinds.filter((k) => hc[k] >= 2).length;
    const honors = hand.filter(isHonor).length;
    if (honors <= 2 && honorPairs === 0 && c.filter((x) => x >= 3).length === 0) add('平和（ピンフ）', 30, '刻子がなく数牌中心の手です。順子だけで作り、両面待ちで聴牌すれば1翻（門前のみ）。リーチとの相性も良い役です。');
  }
  // リーチ
  if (!open) add('立直（リーチ）', s <= 1 ? 75 : s === 2 ? 55 : 25, s <= 1 ? `門前で${shantenText(s)}です。聴牌したらリーチすれば役がなくても和了でき、一発・裏ドラも期待できます。` : '門前（鳴いていない）なので、聴牌すればリーチで役を付けられます。役のない手の基本の和了方法です。');
  // ドラ
  const doraKinds = view.doraIndicators.map((ind: number) => doraFromIndicator(ind as TileKind, rules.players === 3));
  const dora = all.reduce((a, k) => a + doraKinds.filter((d: TileKind) => d === k).length, 0);
  if (dora > 0) add(`ドラ ${dora}枚`, 20 + dora, `ドラが${dora}枚あり、和了れば${dora}翻上乗せされます。ドラは切らずに手に残しましょう（ドラは役ではないので、別に役が必要です）。`);
  if (open && !out.some((o) => o.score >= 60 && !o.g.name.startsWith('ドラ'))) add('⚠ 役がない可能性', 200, '鳴いているのでリーチ・平和・門前ツモは付きません。役牌・タンヤオ・染め手など、鳴いても付く役を作らないと和了できません。');
  return out.sort((a, b) => b.score - a.score).slice(0, 3).map((o) => o.g);
}


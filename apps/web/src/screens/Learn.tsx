import { useEffect, useState } from 'preact/hooks';
import { api, call, showToast } from '../api';
import { Tile } from '../components/ui';

interface Lesson { id: string; title: string; body: string[]; tiles?: number[]; quiz: { q: string; choices: string[]; answer: number; explain: string } }

/** 牌種: 萬子0-8 筒子9-17 索子18-26 字牌27-33 */
const LESSONS: Lesson[] = [
  { id: 'tiles', title: '1. 牌の種類', body: ['麻雀牌は萬子・筒子・索子（各1〜9）と字牌（東南西北白發中）の34種×4枚、計136枚です。', '赤ドラとして赤い5の牌が入ります（三人麻雀では2萬〜8萬を使いません）。'], tiles: [0, 4, 8, 9, 13, 17, 18, 22, 26, 27, 28, 29, 30, 31, 32, 33],
    quiz: { q: '字牌に含まれないものは？', choices: ['東', '發', '一萬', '白'], answer: 2, explain: '一萬は萬子（数牌）です。' } },
  { id: 'mentsu', title: '2. 面子と雀頭', body: ['同じ牌3枚を「刻子」、同じ種類の連続した3枚を「順子」と呼び、合わせて面子と言います。', '同じ牌2枚の組を「雀頭（対子）」と呼びます。字牌は順子にできません。'], tiles: [1, 2, 3, 31, 31, 31, 13, 13],
    quiz: { q: '順子になる組み合わせは？', choices: ['東南西', '1筒2筒3筒', '1萬2筒3索', '9萬1萬2萬'], answer: 1, explain: '順子は同じ種類の連続した数牌3枚です。' } },
  { id: 'agari', title: '3. 和了の形', body: ['基本形は「4面子＋1雀頭」の14枚です。', '例外として七対子（対子7組）と国士無双があります。', '和了には1つ以上の「役」が必要です。'],
    quiz: { q: '基本の和了形は？', choices: ['3面子2雀頭', '4面子1雀頭', '5面子', '2面子4雀頭'], answer: 1, explain: '4面子1雀頭が基本形です。' } },
  { id: 'tenpai', title: '4. 聴牌と待ち', body: ['あと1枚で和了できる状態を聴牌と言います。', '両面待ちは2種類で和了でき有利、嵌張・辺張・単騎は1種類です。'], tiles: [2, 3],
    quiz: { q: '三萬四萬の待ちは？', choices: ['二萬・五萬', '四萬のみ', '一萬・六萬', '三萬・四萬'], answer: 0, explain: '両面待ちで二萬と五萬です。' } },
  { id: 'yaku', title: '5. 役', body: ['よく使う役: 立直、門前清自摸和、断幺九（2〜8のみ）、役牌（三元牌・場風・自風の刻子）、平和、一盃口など。', '役がないと聴牌していても和了できません。'],
    quiz: { q: '断幺九に使えない牌は？', choices: ['二萬', '五筒', '九索', '八萬'], answer: 2, explain: '1・9・字牌は使えません。' } },
  { id: 'riichi', title: '6. 立直', body: ['門前で聴牌したら1000点を出して立直できます。1翻の役になります。', '一発・裏ドラのチャンスがありますが、以後は手を変えられません（条件付きで暗槓のみ可）。'],
    quiz: { q: '立直できない状態は？', choices: ['門前で聴牌', 'ポンした後に聴牌', '残り4枚以上で聴牌', '点数1000点以上'], answer: 1, explain: '鳴いていると立直できません。' } },
  { id: 'naki', title: '7. 鳴き', body: ['ポン（他家の捨て牌で刻子）、チー（上家の捨て牌で順子）、カンがあります。', '鳴くと門前役（立直・平和など）が消え、一部の役は翻数が下がります。'],
    quiz: { q: 'チーできる相手は？', choices: ['全員', '上家のみ', '対面のみ', '下家のみ'], answer: 1, explain: 'チーは上家（左）の捨て牌のみです。' } },
  { id: 'dora', title: '8. ドラ', body: ['ドラ表示牌の次の牌がドラです（九→一、北→東、中→白）。', 'ドラは役ではなく、1枚につき1翻加算されます。赤5もドラです。'], tiles: [30],
    quiz: { q: '表示牌が北のときドラは？', choices: ['白', '東', '西', '中'], answer: 1, explain: '風牌は東南西北の順で循環します。' } },
  { id: 'han', title: '9. 翻', body: ['役とドラの翻数を合計します。5翻以上は満貫以上で固定点です。', '満貫(5)・跳満(6-7)・倍満(8-10)・三倍満(11-12)・役満(13〜)。'],
    quiz: { q: '6翻は？', choices: ['満貫', '跳満', '倍満', '三倍満'], answer: 1, explain: '6〜7翻は跳満です。' } },
  { id: 'fu', title: '10. 符', body: ['基本20符に、面子・雀頭・待ち・和了方法で符を加え、10符単位で切り上げます。', '平和ツモは20符、七対子は25符固定です。'],
    quiz: { q: '七対子の符は？', choices: ['20符', '25符', '30符', '40符'], answer: 1, explain: '七対子は25符固定です。' } },
  { id: 'points', title: '11. 点数計算', body: ['子の30符3翻ロンは3900点、親は5800点。', '親は子の1.5倍。ツモは他家で分担して支払います。積み棒は1本300点です。'],
    quiz: { q: '子の満貫ロンは？', choices: ['8000点', '12000点', '7700点', '6000点'], answer: 0, explain: '子の満貫は8000点（親は12000点）。' } },
  { id: 'furiten', title: '12. フリテン', body: ['自分の待ち牌を捨てている場合や、見逃した場合はロンできません（ツモは可）。', '立直後に見逃すと、その局はずっとフリテンです。'],
    quiz: { q: 'フリテンでも可能なのは？', choices: ['ロン', 'ツモ', 'どちらも不可', 'どちらも可'], answer: 1, explain: 'フリテンでもツモ和了は可能です。' } },
  { id: 'ryuukyoku', title: '13. 流局', body: ['牌山がなくなると流局し、聴牌者はノーテン者から合計3000点を受け取ります。', '九種九牌・四風連打・四家立直・四開槓などの途中流局もあります。'],
    quiz: { q: '流局時の聴牌料の合計は？', choices: ['1000点', '1500点', '3000点', '6000点'], answer: 2, explain: '四人麻雀では合計3000点です。' } },
  { id: 'defense', title: '14. 守備', body: ['立直者の現物（すでに捨てた牌）は絶対に安全です。', '筋（4を捨てたら1・7）や字牌の枚数読みで危険度を下げられます。', '勝てない局は降りることも大切です。'],
    quiz: { q: '最も安全なのは？', choices: ['立直者の現物', '筋の牌', '生牌の字牌', 'ドラ'], answer: 0, explain: '現物はその立直者にロンされません。' } },
  { id: 'efficiency', title: '15. 牌効率', body: ['孤立した字牌や端牌から切り、受け入れ（有効牌の枚数）が多い形を残します。', '対局画面の補助表示で有効牌の枚数を確認できます。'],
    quiz: { q: '一般に最初に切りやすいのは？', choices: ['孤立した客風牌', '両面の5', 'ドラ', '雀頭'], answer: 0, explain: '役にならない孤立字牌は不要になりやすい牌です。' } },
  { id: 'practice', title: '16. 実戦へ', body: ['CPU戦の初心者レベルから始め、牌譜分析で振り返りましょう。', '分析の「改善アドバイス」は受け入れ枚数や危険度などの根拠付きで表示されます。'],
    quiz: { q: '対局の振り返りに使える機能は？', choices: ['ガチャ', '牌譜分析', 'ショップ', 'フレンド'], answer: 1, explain: '牌譜・分析画面で全打牌を振り返れます。' } },
];

export function Learn() {
  const [done, setDone] = useState<Set<string>>(new Set());
  const [cur, setCur] = useState<Lesson | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  useEffect(() => { void call(api('/api/learn/progress')).then((r) => r && setDone(new Set(r.map((x: any) => x.lesson_id)))); }, []);
  const answer = async (i: number) => {
    setPick(i);
    if (cur && i === cur.quiz.answer && !done.has(cur.id) && (await call(api('/api/learn/progress', { lessonId: cur.id })))) {
      setDone(new Set([...done, cur.id])); showToast('章をクリアしました');
    }
  };
  if (cur) {
    return (
      <div class="page"><div class="panel">
        <h2>{cur.title}</h2>{cur.body.map((b) => <p>{b}</p>)}
        {cur.tiles && <div class="row" style={{ gap: 2 }}>{cur.tiles.map((k) => <Tile kind={k} size="sm" />)}</div>}
        <h3>確認クイズ</h3><p>{cur.quiz.q}</p>
        <div class="row">{cur.quiz.choices.map((c, i) => <button class={`btn ${pick === i ? (i === cur.quiz.answer ? 'primary' : '') : ''}`} onClick={() => answer(i)}>{c}</button>)}</div>
        {pick !== null && <p class={pick === cur.quiz.answer ? 'ok' : 'err'}>{pick === cur.quiz.answer ? '正解！' : '不正解。'} {cur.quiz.explain}</p>}
        <div class="row" style={{ marginTop: 10 }}><button class="btn" onClick={() => { setCur(null); setPick(null); }}>章一覧へ</button>
          {LESSONS.indexOf(cur) < LESSONS.length - 1 && <button class="btn" onClick={() => { setCur(LESSONS[LESSONS.indexOf(cur) + 1]); setPick(null); }}>次の章</button>}</div>
      </div></div>
    );
  }
  return (
    <div class="page">
      <div class="panel"><h2>麻雀を学ぶ（{done.size}/{LESSONS.length}章クリア）</h2><div class="bar"><i style={{ width: `${(done.size / LESSONS.length) * 100}%` }} /></div></div>
      <div class="grid wide">{LESSONS.map((l) => <button class="panel" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => setCur(l)}><b>{l.title}</b> {done.has(l.id) && <span class="chip ok">クリア</span>}</button>)}</div>
    </div>
  );
}

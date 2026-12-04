import { useEffect, useState } from 'preact/hooks';
import { api, call, refreshMe, sfx, showToast } from '../api';
import { Tile } from '../components/ui';

interface Q { q: string; tiles?: string; choices: string[] }
interface Lesson { id: string; part: number; title: string; goal: string; secs: { h: string; p: string[]; ex?: { t: string; c?: string }[] }[]; quiz: Q[] }
interface Result { correct: boolean; explain: string }

/** '123m 456p 77z' → 牌種の配列（null は区切り）。m=萬子 p=筒子 s=索子 z=字牌(1東…7中) */
function parseTiles(s: string): (number | null)[] {
  const out: (number | null)[] = [];
  for (const grp of s.trim().split(/\s+/)) {
    const m = /^(\d+)([mpsz])$/.exec(grp);
    if (!m) continue;
    if (out.length) out.push(null);
    const base = { m: 0, p: 9, s: 18, z: 27 }[m[2] as 'm' | 'p' | 's' | 'z'];
    for (const d of m[1]) out.push(base + Number(d) - 1);
  }
  return out;
}

function Tiles(p: { t: string }) {
  return <div class="learn-tiles">{parseTiles(p.t).map((k) => (k === null ? <span class="gap" /> : <Tile kind={k} size="sm" />))}</div>;
}

export function Learn() {
  const [data, setData] = useState<{ parts: string[]; lessons: Lesson[]; reward: number } | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [cur, setCur] = useState<Lesson | null>(null);
  const [picks, setPicks] = useState<(number | null)[]>([]);
  const [results, setResults] = useState<Result[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void call(api('/api/learn/lessons')).then((r) => r && setData(r));
    void call(api('/api/learn/progress')).then((r) => r && setDone(new Set(r.map((x: any) => x.lesson_id))));
  }, []);

  const open = (l: Lesson | null) => { setCur(l); setPicks(l ? l.quiz.map(() => null) : []); setResults(null); window.scrollTo(0, 0); };
  const submit = async () => {
    if (!cur || busy || picks.some((x) => x === null)) return;
    setBusy(true);
    const r = await call(api('/api/learn/submit', { lessonId: cur.id, answers: picks }));
    setBusy(false);
    if (!r) return;
    setResults(r.results);
    if (r.cleared) {
      setDone(new Set([...done, cur.id])); sfx('win');
      showToast(r.reward ? `章をクリア！ ${r.reward} CC を獲得しました` : '章をクリアしました');
      if (r.reward) void refreshMe();
    } else showToast('全問正解でクリアです。解説を読んでもう一度挑戦しましょう');
  };

  if (!data) return <div class="page"><p class="muted">読み込み中…</p></div>;
  const lessons = data.lessons;

  if (cur) {
    const idx = lessons.findIndex((l) => l.id === cur.id);
    const next = lessons[idx + 1];
    return (
      <div class="page learn">
        <div class="panel">
          <div class="muted">{data.parts[cur.part]} ／ 第{idx + 1}章</div>
          <h2 style={{ margin: '4px 0' }}>{cur.title}</h2>
          <div class="learn-goal">この章のゴール: {cur.goal}</div>
        </div>
        {cur.secs.map((s) => (
          <div class="panel">
            <h3>{s.h}</h3>
            {s.p.map((t) => <p>{t}</p>)}
            {s.ex?.map((e) => <div class="learn-ex"><Tiles t={e.t} />{e.c && <span class="muted">{e.c}</span>}</div>)}
          </div>
        ))}
        <div class="panel">
          <h3>確認クイズ（全{cur.quiz.length}問・全問正解でクリア{done.has(cur.id) ? '' : `／初回 ${data.reward} CC`}）</h3>
          {cur.quiz.map((q, qi) => (
            <div class="learn-q">
              <p><b>Q{qi + 1}.</b> {q.q}</p>
              {q.tiles && <Tiles t={q.tiles} />}
              <div class="row" style={{ flexWrap: 'wrap' }}>
                {q.choices.map((c, i) => (
                  <button class={`btn ${picks[qi] === i ? 'primary' : ''}`} aria-pressed={picks[qi] === i}
                    onClick={() => { const n = [...picks]; n[qi] = i; setPicks(n); setResults(null); }}>{c}</button>
                ))}
              </div>
              {results && <p class={results[qi].correct ? 'ok' : 'err'}>{results[qi].correct ? '正解！ ' : '不正解。 '}{results[qi].explain}</p>}
            </div>
          ))}
          <div class="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
            <button class="btn primary" disabled={busy || picks.some((x) => x === null)} onClick={submit}>答え合わせ</button>
            <span class="spacer" />
            <button class="btn" onClick={() => open(null)}>章一覧へ</button>
            {next && <button class="btn" onClick={() => open(next)}>次の章へ</button>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div class="page learn">
      <div class="panel">
        <h2>麻雀を学ぶ（{done.size}/{lessons.length}章クリア）</h2>
        <p class="muted">麻雀を初めて知る人から上級者まで、順番に読めば実戦で戦える知識がすべて身につきます。各章の確認クイズに全問正解するとクリア、初回クリアで {data.reward} CC がもらえます。</p>
        <div class="bar"><i style={{ width: `${(done.size / lessons.length) * 100}%` }} /></div>
      </div>
      {data.parts.map((name, pi) => {
        const ls = lessons.filter((l) => l.part === pi);
        if (!ls.length) return null;
        return (
          <div>
            <h3 class="learn-part">{name}（{ls.filter((l) => done.has(l.id)).length}/{ls.length}）</h3>
            <div class="grid wide">
              {ls.map((l) => (
                <button class="panel learn-card" onClick={() => open(l)}>
                  <b>第{lessons.indexOf(l) + 1}章 {l.title}</b> {done.has(l.id) ? <span class="chip ok">クリア</span> : <span class="chip">+{data.reward} CC</span>}
                  <div class="muted" style={{ fontSize: '.85em', marginTop: 4 }}>{l.goal}</div>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

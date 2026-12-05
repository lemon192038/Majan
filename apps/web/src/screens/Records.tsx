import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Round, kindOf } from '@mc/engine';
import { api, call, catalog, me } from '../api';
import { go, route } from '../nav';
import { Chara, Seg, Tile, fmtDate, pct, tileName } from '../components/ui';
import { MeldView, River } from './Game';

const WIND = ['東', '南', '西', '北'];
const MODE: Record<string, string> = { cpu: 'CPU戦', friend: '友人戦', ranked: '段位戦', event: 'イベント戦' };

export function History() {
  const [list, setList] = useState<any[] | null>(null);
  useEffect(() => { void call(api('/api/matches')).then(setList); }, []);
  if (!list) return <div class="page">読み込み中…</div>;
  return (
    <div class="page">
      {list.length === 0 && <div class="panel"><p class="muted">対局履歴はまだありません。</p></div>}
      {list.map((m) => (
        <div class="panel">
          <div class="row"><b>{MODE[m.mode]}</b><span>{m.players === 4 ? '四麻' : '三麻'}{m.length === 'tonpuu' ? '東風' : '東南'}</span><span class="muted">{fmtDate(m.started_at)}</span><span class="spacer" />
            <b class={m.rank === 1 ? 'ok' : ''}>{m.rank}位</b><span>{m.final_points.toLocaleString()}点（{m.final_score > 0 ? '+' : ''}{m.final_score}）</span></div>
          <div class="row muted" style={{ fontSize: 13 }}>{m.seats.map((p: any) => `${p.rank}位 ${p.display_name} ${p.final_points}`).join(' / ')}</div>
          <div class="row" style={{ marginTop: 6 }}><button class="btn small" onClick={() => go(`/replay/${m.id}`)}>牌譜</button><button class="btn small" onClick={() => go(`/replay/${m.id}/analysis`)}>分析</button></div>
        </div>
      ))}
    </div>
  );
}

function buildRound(rec: any, ri: number, steps: number): Round {
  const rr = rec.rounds[ri];
  const r = new Round({ rules: rec.rules, wall: rr.wall, dealer: rr.dealer, roundWind: rr.roundWind, roundNumber: rr.roundNumber, honba: rr.honba, kyotaku: rr.kyotaku, points: rr.points });
  for (let i = 0; i < steps && i < rr.actions.length; i++) r.apply(rr.actions[i].seat, rr.actions[i].action);
  return r;
}

const ACT_JA: Record<string, string> = { discard: '打牌', tsumo: 'ツモ和了', ron: 'ロン', pon: 'ポン', chi: 'チー', minkan: '明槓', ankan: '暗槓', kakan: '加槓', kyuushu: '九種九牌', pass: '見送り' };

export function Replay(p: { id: string }) {
  const showAnalysis = route.value.endsWith('/analysis');
  const [data, setData] = useState<any>(null);
  const [an, setAn] = useState<any>(null);
  const [ri, setRi] = useState(0);
  const [step, setStep] = useState(0);
  const [view, setView] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [tab, setTab] = useState(showAnalysis ? 'summary' : 'replay');
  const timer = useRef<any>(null);
  useEffect(() => {
    void call(api(`/api/replays/${p.id}`)).then((d) => { if (d) { setData(d); setView(d.mySeat); } });
    void call(api(`/api/replays/${p.id}/analysis`)).then(setAn);
  }, [p.id]);
  const rec = data?.record;
  const total = rec ? rec.rounds[ri].actions.length : 0;
  useEffect(() => {
    clearInterval(timer.current);
    if (playing) timer.current = setInterval(() => setStep((s) => { if (s >= total) { setPlaying(false); return s; } return s + 1; }), 700 / speed);
    return () => clearInterval(timer.current);
  }, [playing, speed, ri, total]);
  const round = useMemo(() => (rec ? buildRound(rec, ri, step) : null), [rec, ri, step]);
  if (!data || !round) return <div class="page">読み込み中…</div>;
  const n = rec.rules.players;
  const players = data.players;
  const rr = rec.rounds[ri];
  const lastAct = step > 0 ? rr.actions[step - 1] : null;
  const cpuReason = lastAct && rec.cpuReasons?.find((x: any) => x.round === ri && x.action === step - 1);
  const jump = (r: number, s: number) => { setRi(r); setStep(s); setTab('replay'); setPlaying(false); window.scrollTo(0, 0); };
  const pointsHistory = rec.rounds.map((r: any) => r.points);
  const pos = (s: number) => (s - view + n) % n;
  const order = Array.from({ length: n }, (_, i) => (view + i) % n);

  return (
    <div class="page">
      <div class="row" style={{ marginBottom: 8 }}>
        <Seg value={tab} options={[['replay', '牌譜再生'], ['summary', '総合成績'], ['moments', '重要局面'], ['advice', '改善アドバイス'], ['reviews', '打牌振り返り'], ['compare', '過去との比較']]} onChange={setTab} />
        {!data.verified && <span class="chip err">検証未完了</span>}
      </div>
      {tab === 'replay' && <>
        <div class="panel">
          <div class="row">
            <select value={ri} onChange={(e) => { setRi(Number((e.target as HTMLSelectElement).value)); setStep(0); }}>
              {rec.rounds.map((r: any, i: number) => <option value={i}>{WIND[r.roundWind]}{r.roundNumber + 1}局 {r.honba}本場</option>)}
            </select>
            <button class="btn small" onClick={() => setStep(0)} aria-label="局の最初へ">⏮</button>
            <button class="btn small" onClick={() => setStep(Math.max(0, step - 1))} aria-label="1手戻る">◀</button>
            <button class="btn small" onClick={() => setPlaying(!playing)}>{playing ? '一時停止' : '再生'}</button>
            <button class="btn small" onClick={() => setStep(Math.min(total, step + 1))} aria-label="1手進む">▶</button>
            <button class="btn small" onClick={() => setStep(total)} aria-label="局の最後へ">⏭</button>
            <Seg value={speed} options={[[1, '1x'], [2, '2x'], [4, '4x']]} onChange={setSpeed} />
            <span class="muted">{step}/{total}手</span>
          </div>
          <div class="row" style={{ marginTop: 6 }}>視点: <Seg value={view} options={players.map((pl: any) => [pl.seat, pl.display_name])} onChange={setView} /></div>
          <input type="range" min={0} max={total} value={step} onInput={(e) => setStep(Number((e.target as HTMLInputElement).value))} style={{ width: '100%' }} />
          {lastAct && <p>{players[lastAct.seat].display_name}: {ACT_JA[lastAct.action.type]}{lastAct.action.tile !== undefined ? ` ${tileName(kindOf(lastAct.action.tile))}` : ''}{lastAct.action.riichi ? '（リーチ）' : ''}
            {cpuReason && <span class="muted"> — CPUの判断理由: {cpuReason.reasons.join('・')}</span>}</p>}
          <div class="row muted">ドラ表示: {round.doraIndicators().map((k) => <Tile kind={k} size="xs" />)} 残り{round.liveRemaining}枚 供託{round.kyotaku}</div>
        </div>
        {order.map((s) => {
          const pl = round.players[s];
          return (
            <div class="panel" style={{ padding: 8 }}>
              <div class="row"><b>{WIND[(s - round.dealer + n) % n]} {players[s].display_name}</b><span>{round.points[s].toLocaleString()}</span>{pl.riichi && <span class="riichi-stick" />}{pos(s) === 0 && <span class="chip">視点</span>}</div>
              <div class="row" style={{ gap: 2 }}>{[...pl.hand].sort((a, b) => a - b).map((t) => <Tile id={t} size={pos(s) === 0 ? undefined : 'sm'} players={n} />)}<span style={{ width: 8 }} />{pl.melds.map((m) => <MeldView m={m} size="sm" players={n} seat={s} n={n} />)}</div>
              <River discards={pl.discards} size="xs" players={n} />
            </div>
          );
        })}
        {round.result && <div class="panel"><h3>結果: {round.result.type === 'win' ? round.result.wins.map((w) => `${players[w.seat].display_name} ${w.from === null ? 'ツモ' : 'ロン'} ${w.score.yaku.map((y) => y.name).join('・')} ${w.score.limit ?? `${w.score.fu}符${w.score.han}翻`}`).join(' / ') : round.result.type === 'exhaustive' ? '流局' : '途中流局'}</h3>
          <p>{round.result.deltas.map((d, s) => `${players[s].display_name} ${d > 0 ? '+' : ''}${d}`).join(' / ')}</p></div>}
        <div class="panel"><h3>点数推移</h3><PointsChart history={[...pointsHistory, rec.final?.map((f: any) => f.points) ?? []].filter((x: any) => x.length)} names={players.map((p2: any) => p2.display_name)} /></div>
      </>}
      {tab !== 'replay' && !an && <div class="panel">分析中…</div>}
      {tab === 'summary' && an && <Summary s={an.stats} />}
      {tab === 'moments' && an && <div class="grid wide">
        {an.moments.length === 0 && <p class="muted">抽出された重要局面はありません。</p>}
        {an.moments.map((m: any) => (
          <div class="panel">
            <div class="row"><b>{m.label}</b><span class="muted">{m.junme}巡目</span><span class="spacer" /><button class="btn small" onClick={() => jump(m.round, m.actionIndex)}>再生</button></div>
            <p style={{ color: 'var(--gold2)' }}>{m.reason}</p>
            <div class="row" style={{ gap: 1 }}>{[...m.hand].sort((a: number, b: number) => a - b).map((t: number) => <Tile id={t} size="xs" sel={t === m.discard} players={n} />)}</div>
            {m.discard !== undefined && <p class="muted">選択: 打{tileName(kindOf(m.discard))} ／ 点数 {m.points.join(' / ')}</p>}
          </div>
        ))}
      </div>}
      {tab === 'advice' && an && <div class="panel"><h2>改善アドバイス</h2>
        {an.advice.length === 0 ? <p class="muted">この対局では、根拠のある改善候補は見つかりませんでした。</p> : an.advice.map((a: any) => <div class="panel" style={{ background: '#151a4a' }}><b>{a.round}</b><p>{a.text}</p><p class="muted">根拠: {a.evidence}</p></div>)}
        <p class="muted">アドバイスは受け入れ枚数・向聴数・公開情報からの推定危険度に基づく「候補」です。打点・順位条件など他の判断理由がある場合もあります。</p>
      </div>}
      {tab === 'reviews' && an && <div class="panel"><h2>打牌振り返り（{an.reviews.length}打牌）</h2>
        <p class="muted">有効牌最大の打牌と一致: {an.reviews.filter((r: any) => r.ukeire >= r.bestUkeire && r.shantenAfter <= r.bestShanten).length}/{an.reviews.length}</p>
        <table class="stats"><tr><th>局</th><th>巡</th><th>打牌</th><th>向聴</th><th>有効牌</th><th>候補</th><th>危険度</th></tr>
          {an.reviews.map((r: any) => <tr onClick={() => jump(r.round, 0)}><td>{r.label}</td><td>{r.junme}</td><td><Tile id={r.discard} size="xs" players={n} />{r.riichi ? 'リーチ' : ''}</td><td>{r.shantenAfter}</td><td>{r.ukeire}</td><td>{r.bestTile !== r.discard && kindOf(r.bestTile) !== kindOf(r.discard) ? <>{tileName(kindOf(r.bestTile))}（{r.bestUkeire}）</> : '—'}</td><td>{r.threat ? `${Math.round(r.danger * 100)}%` : '—'}</td></tr>)}
        </table>
      </div>}
      {tab === 'compare' && an && <Compare s={an.stats} players={n} />}
    </div>
  );
}

function PointsChart(p: { history: number[][]; names: string[] }) {
  const w = 600, h = 160;
  const all = p.history.flat();
  const min = Math.min(...all, 0), max = Math.max(...all);
  const colors = ['#f3d77a', '#5ac8ff', '#ff8a9a', '#7de3b0'];
  const x = (i: number) => (i / Math.max(1, p.history.length - 1)) * (w - 20) + 10;
  const y = (v: number) => h - 10 - ((v - min) / Math.max(1, max - min)) * (h - 20);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto' }} role="img" aria-label="点数推移グラフ">
      {p.names.map((_, s) => <polyline fill="none" stroke={colors[s]} stroke-width="2.5" points={p.history.map((pts, i) => `${x(i)},${y(pts[s])}`).join(' ')} />)}
      {p.names.map((nm, s) => <text x={12 + s * 140} y={14} fill={colors[s]} font-size="13">■ {nm}</text>)}
    </svg>
  );
}

function Summary(p: { s: any }) {
  const s = p.s;
  return (
    <div class="panel"><h2>この対局の成績（{s.rounds}局）</h2>
      <table class="stats">
        <tr><td>和了</td><td>{s.wins}回（ツモ{s.tsumo}・ロン{s.ron}）</td><td>和了率</td><td>{pct(s.rounds ? s.wins / s.rounds : null)}</td></tr>
        <tr><td>放銃</td><td>{s.dealIns}回</td><td>放銃率</td><td>{pct(s.rounds ? s.dealIns / s.rounds : null)}</td></tr>
        <tr><td>リーチ</td><td>{s.riichi}回</td><td>副露</td><td>{s.calls}回（{s.callRounds}局）</td></tr>
        <tr><td>最高打点</td><td>{s.maxWin}</td><td>平均打点</td><td>{s.wins ? Math.round(s.winTotal / s.wins) : '—'}</td></tr>
        <tr><td>流局時聴牌</td><td>{s.drawTenpai}/{s.exhaustive}</td><td>親番和了</td><td>{s.dealerWins}/{s.dealerRounds}</td></tr>
        <tr><td>役</td><td colSpan={3}>{Object.entries(s.yaku).map(([k, v]) => `${k}×${v}`).join('、') || '—'}</td></tr>
      </table>
      <p class="muted">1対局の数値は母数が少ないため参考値です。</p>
    </div>
  );
}

function Compare(p: { s: any; players: number }) {
  const [all, setAll] = useState<any>(null);
  useEffect(() => { void call(api(`/api/stats?players=${p.players}`)).then(setAll); }, []);
  if (!all) return <div class="panel">読み込み中…</div>;
  const s = p.s;
  const row = (l: string, cur: number | null, avg: number | null) => <tr><td>{l}</td><td>{pct(cur)}</td><td>{pct(avg)}</td></tr>;
  return (
    <div class="panel"><h2>過去の自分との比較</h2>
      <table class="stats"><tr><th></th><th>この対局</th><th>通算（{all.games}戦・{all.rounds}局）</th></tr>
        {row('和了率', s.rounds ? s.wins / s.rounds : null, all.winRate)}{row('放銃率', s.rounds ? s.dealIns / s.rounds : null, all.dealInRate)}
        {row('リーチ率', s.rounds ? s.riichi / s.rounds : null, all.riichiRate)}{row('副露率', s.rounds ? s.callRounds / s.rounds : null, all.callRate)}
      </table>
    </div>
  );
}

export function Stats() {
  const [players, setPlayers] = useState(4);
  const [mode, setMode] = useState('');
  const [length, setLength] = useState('');
  const [s, setS] = useState<any>(null);
  useEffect(() => { void call(api(`/api/stats?players=${players}${mode ? `&mode=${mode}` : ''}${length ? `&length=${length}` : ''}`)).then(setS); }, [players, mode, length]);
  return (
    <div class="page">
      <div class="row" style={{ marginBottom: 10 }}>
        <Seg value={players} options={[[4, '四麻'], [3, '三麻']]} onChange={setPlayers} />
        <Seg value={mode} options={[['', '全モード'], ['ranked', '段位戦'], ['friend', '友人戦'], ['cpu', 'CPU戦']]} onChange={setMode} />
        <Seg value={length} options={[['', '全形式'], ['tonpuu', '東風'], ['hanchan', '東南']]} onChange={setLength} />
      </div>
      {!s ? <p>読み込み中…</p> : (
        <>
          <div class="panel"><h2>基本成績（{s.games}戦・{s.rounds}局）</h2>
            {s.games < 20 && <p class="muted">対局数が少ないため、数値は参考値です。</p>}
            <table class="stats">
              {s.rankRates.map((r: number | null, i: number) => <tr><td>{i + 1}位率</td><td>{pct(r)}</td><td><div class="bar" style={{ width: 160 }}><i style={{ width: `${(r ?? 0) * 100}%` }} /></div></td></tr>)}
              <tr><td>平均順位</td><td>{s.avgRank?.toFixed(2) ?? '—'}</td><td /></tr>
              <tr><td>平均得点</td><td>{s.avgPoints ? Math.round(s.avgPoints).toLocaleString() : '—'}</td><td /></tr>
            </table>
          </div>
          <div class="panel"><h2>和了・放銃</h2><table class="stats">
            <tr><td>和了率</td><td>{pct(s.winRate)}</td><td>放銃率</td><td>{pct(s.dealInRate)}</td></tr>
            <tr><td>ツモ率</td><td>{pct(s.tsumoRate)}</td><td>ロン率</td><td>{pct(s.ronRate)}</td></tr>
            <tr><td>平均和了打点</td><td>{s.avgWin ? Math.round(s.avgWin) : '—'}</td><td>最高和了打点</td><td>{s.maxWin}</td></tr>
            <tr><td>平均放銃点</td><td>{s.avgDealIn ? Math.round(s.avgDealIn) : '—'}</td><td>平均和了巡目</td><td>{s.avgWinJunme ? s.avgWinJunme.toFixed(1) : '—'}</td></tr>
            <tr><td>流局聴牌率</td><td>{pct(s.drawTenpaiRate)}</td><td>流局ノーテン率</td><td>{pct(s.drawNotenRate)}</td></tr>
            <tr><td>親番和了率</td><td>{pct(s.dealerWinRate)}</td><td>役満</td><td>{s.yakuman}回</td></tr>
          </table></div>
          <div class="panel"><h2>リーチ・副露</h2><table class="stats"><tr><td>リーチ率</td><td>{pct(s.riichiRate)}</td><td>副露率</td><td>{pct(s.callRate)}</td></tr></table></div>
          <div class="panel"><h2>役別和了数</h2><table class="stats">{Object.entries(s.yaku).sort((a: any, b: any) => b[1] - a[1]).map(([k, v]) => <tr><td>{k}</td><td>{v as number}回</td></tr>)}</table></div>
        </>
      )}
    </div>
  );
}

export function Ranking() {
  const [players, setPlayers] = useState(4);
  const [list, setList] = useState<any[] | null>(null);
  useEffect(() => { void call(api(`/api/rankings?players=${players}`)).then(setList); }, [players]);
  return (
    <div class="page">
      <div class="row" style={{ marginBottom: 10 }}><Seg value={players} options={[[4, '四麻'], [3, '三麻']]} onChange={setPlayers} /><span class="muted">シーズン {catalog.value.season}（段位戦のみ）</span></div>
      <div class="panel"><table class="stats"><tr><th>順位</th><th>プレイヤー</th><th>段位</th><th>pt</th><th>対局数</th></tr>
        {(list ?? []).map((r) => <tr style={{ fontWeight: r.public_id === me.value.account.public_id ? 800 : 400 }} onClick={() => go(`/profile/${r.public_id}`)}><td>{r.position}</td><td>{r.display_name}</td><td>{r.tierName}</td><td>{r.points}</td><td>{r.games}</td></tr>)}
      </table>{list?.length === 0 && <p class="muted">まだランキングデータがありません。</p>}</div>
    </div>
  );
}

export { Chara };

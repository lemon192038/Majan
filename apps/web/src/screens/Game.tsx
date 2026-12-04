import { useEffect, useRef, useState } from 'preact/hooks';
import { countsOf, kindOf, waits, shanten } from '@mc/engine';
import { api, call, catalog, me, onWs, settings, sfx, showToast, watchMatch, wsSend, wsStatus, refreshMe } from '../api';
import { go } from '../nav';
import { Chara, Modal, Tile, tileName, isRedTile } from '../components/ui';

const WIND = ['東', '南', '西', '北'];
const ABORT: Record<string, string> = { kyuushu: '九種九牌', suufon: '四風連打', suucha: '四家立直', suukan: '四槓散了', sancha: '三家和' };

type Act = { type: string; tile?: number; riichi?: boolean; kind?: number; tiles?: number[] };

function discardKey(t: number, drawn: number | null, players: number) { return `${kindOf(t)}:${t === drawn ? 'd' : ''}:${isRedTile(t, players) ? 'r' : ''}`; }

export function GameScreen(p: { matchId: string }) {
  const [st, setSt] = useState<any>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [riichiMode, setRiichiMode] = useState(false);
  const [confirm, setConfirm] = useState<Act | null>(null);
  const [choices, setChoices] = useState<{ title: string; acts: Act[] } | null>(null);
  const [bubbles, setBubbles] = useState<{ seat: number | null; text: string; name: string; id: number }[]>([]);
  const [palette, setPalette] = useState(false);
  const [owned, setOwned] = useState<string[]>([]);
  const [rewards, setRewards] = useState<any>(null);
  const [analysis, setAnalysis] = useState<any>(null);
  const [now, setNow] = useState(Date.now());
  const [showResult, setShowResult] = useState(true);
  const offset = useRef(0);
  const touchY = useRef<{ y: number; t: number } | null>(null);
  const sent = useRef(-1);

  useEffect(() => {
    watchMatch(p.matchId);
    void call(api('/api/inventory')).then((r) => r && setOwned(r.items.filter((i: any) => i.item_type === 'stampSet').map((i: any) => i.item_id)));
    const off = onWs((m) => {
      if (m.matchId !== p.matchId) return;
      if (m.t === 'state') {
        offset.current = m.serverTime - Date.now();
        setSt((prev: any) => {
          if (prev && prev.decisionId !== m.decisionId) { setSel(null); setRiichiMode(false); setChoices(null); setConfirm(null); }
          if (prev?.view.phase !== 'ended' && m.view.phase === 'ended') { setShowResult(true); if (m.view.result?.type === 'win') sfx('win'); }
          return m;
        });
      }
      if (m.t === 'chat' && settings.value.showStamps) {
        const cat = catalog.value;
        const text = m.type === 'stamp' ? (cat.stamps.find((s: any) => s.id === m.content)?.emoji ?? '') : m.type === 'phrase' ? cat.phrases.find((x: any) => x.id === m.content)?.text : m.content;
        const id = Math.random();
        setBubbles((b) => [...b, { seat: m.seat, text, name: m.name, id }]);
        setTimeout(() => setBubbles((b) => b.filter((x) => x.id !== id)), 3500);
      }
      if (m.t === 'rewards') { setRewards(m); void refreshMe(); }
      if (m.t === 'error') showToast(m.message);
    });
    const iv = setInterval(() => setNow(Date.now()), 250);
    return () => { off(); clearInterval(iv); watchMatch(null); };
  }, [p.matchId]);

  useEffect(() => {
    if (st?.finished && st.seat !== null && !analysis) {
      const t = setTimeout(() => void api(`/api/replays/${p.matchId}/analysis`).then(setAnalysis).catch(() => {}), 800);
      return () => clearTimeout(t);
    }
  }, [st?.finished]);

  if (!st) return <div class="game"><div style={{ margin: 'auto' }}>{wsStatus.value === 'open' ? '対局に接続しています…' : '通信が切断されました。再接続しています…'}</div></div>;

  const v = st.view;
  const n = st.players.length;
  const self = st.seat ?? 0;
  const isPlayer = st.seat !== null;
  const me_ = v.players[self];
  const legal: Act[] = isPlayer ? v.legalActions : [];
  const players = st.rules.players;
  const send = (a: Act) => {
    if (sent.current === st.decisionId && a.type !== 'discard') return;
    sent.current = st.decisionId;
    wsSend({ t: 'act', matchId: p.matchId, decisionId: st.decisionId, action: a });
    if (a.type === 'discard') sfx('discard'); else if (a.type !== 'pass') sfx('call');
    setSel(null); setRiichiMode(false); setChoices(null);
  };
  const pos = (s: number) => (s - self + n) % n;
  const posName = (s: number) => { const d = pos(s); if (d === 0) return 'bottom'; if (n === 3) return d === 1 ? 'right' : 'left'; return ['bottom', 'right', 'top', 'left'][d]; };

  // ---- 手牌 ----
  const hand: number[] = me_.hand ?? [];
  const drawn: number | null = me_.drawn;
  const sorted = hand.filter((t) => t !== drawn).sort((a, b) => kindOf(a) - kindOf(b) || (isRedTile(a, players) ? -1 : 0));
  const discardActs = legal.filter((a) => a.type === 'discard' && !!a.riichi === riichiMode);
  const canDiscard = (t: number) => discardActs.some((a) => discardKey(a.tile!, drawn, players) === discardKey(t, drawn, players));
  const tryDiscard = (t: number) => {
    if (!canDiscard(t)) return;
    if (riichiMode) {
      const a = { type: 'discard', tile: t, riichi: true };
      if (settings.value.confirmRiichi) setConfirm(a); else send(a);
      return;
    }
    send({ type: 'discard', tile: t });
  };
  const onTileTap = (t: number) => {
    if (!canDiscard(t)) return;
    if (settings.value.tapToDiscard === 'single' || sel === t) tryDiscard(t); else { setSel(t); sfx('tap'); }
  };

  // ---- アシスト（自分の手牌と公開情報のみ） ----
  const assistMode = settings.value.assist;
  const visible = (() => {
    const c = new Array(34).fill(0);
    v.players.forEach((pl: any) => { pl.discards.forEach((d: any) => { if (d.calledBy === undefined) c[kindOf(d.tile)]++; }); pl.melds.forEach((m: any) => m.tiles.forEach((t: number) => c[kindOf(t)]++)); });
    v.doraIndicators.forEach((k: number) => c[k]++);
    hand.forEach((t) => c[kindOf(t)]++);
    return c;
  })();
  const allowed = (k: number) => !(players === 3 && k >= 1 && k <= 7);
  let waitInfo: { k: number; left: number }[] | null = null;
  const tenpaiDiscards = new Set<number>();
  if (isPlayer && assistMode !== 'off' && hand.length % 3 === 1) {
    const ws = waits(countsOf(hand.map(kindOf)), me_.melds.length, allowed);
    if (ws.length) waitInfo = ws.map((k) => ({ k, left: Math.max(0, 4 - visible[k]) }));
  }
  const limitedAssist = st.mode === 'ranked';
  if (isPlayer && !limitedAssist && (assistMode === 'always' || assistMode === 'needed') && hand.length % 3 === 2 && legal.some((a) => a.type === 'discard')) {
    const counts = countsOf(hand.map(kindOf));
    if (assistMode === 'always' || shanten(counts, me_.melds.length) <= 1) {
      for (const t of hand) { const c = counts.slice(); c[kindOf(t)]--; if (shanten(c, me_.melds.length) === 0) tenpaiDiscards.add(kindOf(t)); }
    }
  }
  const selWaits = sel !== null && !limitedAssist && assistMode !== 'off' ? (() => { const r = hand.filter((x) => x !== sel); const ws = waits(countsOf(r.map(kindOf)), me_.melds.length, allowed); return ws.map((k) => ({ k, left: Math.max(0, 4 - visible[k] + (kindOf(sel) === k ? 1 : 0)) })); })() : null;

  // ---- 操作ボタン ----
  const has = (t: string) => legal.some((a) => a.type === t);
  const kanActs = legal.filter((a) => a.type === 'ankan' || a.type === 'kakan' || a.type === 'minkan');
  const ponActs = legal.filter((a) => a.type === 'pon');
  const chiActs = legal.filter((a) => a.type === 'chi');
  const buttons: preact.JSX.Element[] = [];
  if (has('tsumo')) buttons.push(<button class="act tsumo" onClick={() => send({ type: 'tsumo' })}>ツモ</button>);
  if (has('ron')) buttons.push(<button class="act ron" onClick={() => send({ type: 'ron' })}>ロン</button>);
  if (legal.some((a) => a.type === 'discard' && a.riichi)) buttons.push(<button class="act riichi" onClick={() => { setRiichiMode(!riichiMode); setSel(null); }}>{riichiMode ? 'リーチ取消' : 'リーチ'}</button>);
  if (ponActs.length) buttons.push(<button class="act call" onClick={() => (ponActs.length === 1 ? send(ponActs[0]) : setChoices({ title: 'ポン', acts: ponActs }))}>ポン</button>);
  if (chiActs.length) buttons.push(<button class="act call" onClick={() => (chiActs.length === 1 ? send(chiActs[0]) : setChoices({ title: 'チー', acts: chiActs }))}>チー</button>);
  if (kanActs.length) buttons.push(<button class="act call" onClick={() => (kanActs.length === 1 ? send(kanActs[0]) : setChoices({ title: 'カン', acts: kanActs }))}>カン</button>);
  if (has('kyuushu')) buttons.push(<button class="act pass" onClick={() => send({ type: 'kyuushu' })}>九種九牌</button>);
  if (has('pass')) buttons.push(<button class="act pass" onClick={() => send({ type: 'pass' })}>{has('ron') ? '見逃す' : 'スキップ'}</button>);

  const remaining = st.deadline ? Math.max(0, st.deadline - (now + offset.current)) : null;
  const total = v.phase === 'turn' ? 20000 : 10000;

  const seatBlock = (s: number) => {
    const pl = v.players[s];
    const info = st.players[s];
    const d = pos(s);
    const where = posName(s);
    const bubble = bubbles.filter((b) => b.seat === s);
    return (
      <div class={`g-opp ${where}`} style={{ position: 'relative' }}>
        <div class={`pname ${v.turn === s && v.phase !== 'ended' ? 'turn' : ''}`}>
          <Chara id={info.characterId} costumeId={info.costumeId} w={30} h={30} showName={false} />
          <span>{WIND[pl.seatWind - 27]} {info.name}</span>
          <b>{v.points[s].toLocaleString()}</b>
          {pl.riichi && <span class="riichi-stick" aria-label="リーチ" />}
          {!info.connected && <span class="chip err">切断中</span>}
        </div>
        {d !== 0 && <div class="muted" style={{ fontSize: 11 }}>手牌 {pl.handCount}枚</div>}
        {pl.melds.length > 0 && d !== 0 && <div class="melds">{pl.melds.map((m: any) => <MeldView m={m} size="xs" players={players} />)}</div>}
        {d !== 0 && <River discards={pl.discards} size={where === 'top' ? 'sm' : 'xs'} players={players} />}
        {bubble.map((b) => <div class="stamp-bubble" style={{ top: 0 }}>{b.text}<small>{b.name}</small></div>)}
      </div>
    );
  };

  const res = v.result;
  const final = st.finished ? st.final : null;
  return (
    <div class="game" style={{ '--table': catalog.value.cosmetics.find((c: any) => c.id === me.value?.profile.table_id)?.color, '--tile-face': catalog.value.cosmetics.find((c: any) => c.id === me.value?.profile.tile_skin_id)?.color } as any}>
      <div class="g-top">
        <button class="btn small" onClick={() => { if (st.finished || !isPlayer || confirmLeave()) go('/home'); }}>{isPlayer && !st.finished ? '退出' : 'ホーム'}</button>
        <b>{st.roundLabel}</b><span class="muted">供託{v.kyotaku}</span>
        <span class="muted">{st.rules.players === 4 ? '四麻' : '三麻'}{st.rules.length === 'tonpuu' ? '東風' : '東南'} {modeName(st.mode)}</span>
        <span class="spacer" />
        {isPlayer && <button class="btn small" onClick={() => setPalette(true)} aria-label="チャット・スタンプ">💬</button>}
        <span class={`conn ${wsStatus.value === 'open' ? 'on' : 'off'}`}>{wsStatus.value === 'open' ? '接続中' : '再接続中…'}</span>
      </div>
      <div class="g-board">
        {st.players.map((_: any, s: number) => (pos(s) === 0 ? null : seatBlock(s)))}
        <div class="g-center">
          <div class="g-info">
            <div class="row" style={{ justifyContent: 'center', gap: 4 }}>
              <span class="muted">ドラ</span>
              {Array.from({ length: 5 }, (_, i) => (i < v.doraIndicators.length ? <Tile kind={v.doraIndicators[i]} size="sm" /> : <Tile back size="sm" />))}
            </div>
            <div class="muted">残り {v.wallRemaining}枚 ・ {v.honba}本場</div>
          </div>
          <div style={{ overflow: 'auto', minHeight: 0 }}><River discards={me_.discards} size="sm" players={players} /></div>
          <div class="row" style={{ justifyContent: 'center' }}>
            {waitInfo && <span class="assist">待ち: {waitInfo.map((w) => <span><Tile kind={w.k} size="xs" />残{w.left}</span>)}</span>}
            {selWaits && selWaits.length > 0 && <span class="assist">打{tileName(kindOf(sel!))}で聴牌 待ち: {selWaits.map((w) => <span><Tile kind={w.k} size="xs" />残{w.left}</span>)}</span>}
            {riichiMode && <span class="assist">リーチ宣言する牌を選んでください</span>}
          </div>
        </div>
        <div class="portrait-warn">横画面でのプレイを推奨します</div>
      </div>
      <div class="g-self">
        <div>
          <div class="row" style={{ justifyContent: 'center', position: 'relative' }}>
            {seatBlockSelf(st, self, v)}
            {me_.melds.length > 0 && <div class="melds">{me_.melds.map((m: any) => <MeldView m={m} size="sm" players={players} />)}</div>}
            {bubbles.filter((b) => b.seat === self).map((b) => <div class="stamp-bubble" style={{ bottom: 40 }}>{b.text}</div>)}
          </div>
          {remaining !== null && isPlayer && legal.length > 0 && <div class="timer" style={{ width: `${Math.min(100, (remaining / total) * 100)}%` }} />}
          <div class="hand" role="group" aria-label="手牌">
            {isPlayer ? [...sorted, ...(drawn !== null ? [null, drawn] : [])].map((t) => t === null ? <span class="gap" /> : (
              <button aria-label={tileName(kindOf(t))} disabled={!canDiscard(t)}
                onClick={() => onTileTap(t)}
                onTouchStart={(e) => { touchY.current = { y: e.touches[0].clientY, t }; }}
                onTouchEnd={(e) => { const s = touchY.current; touchY.current = null; if (s && s.t === t && s.y - e.changedTouches[0].clientY > 40) { e.preventDefault(); tryDiscard(t); } }}>
                <Tile id={t} sel={sel === t} hint={tenpaiDiscards.has(kindOf(t)) && canDiscard(t)} dim={legal.some((a) => a.type === 'discard') && !canDiscard(t)} aka={st.rules.aka} players={players} />
              </button>
            )) : <span class="muted">観戦中</span>}
          </div>
        </div>
        <div class="actions">{buttons}</div>
      </div>

      {res && showResult && !final && <RoundResult st={st} onClose={() => setShowResult(false)} />}
      {final && <FinalResult st={st} rewards={rewards} analysis={analysis} />}
      {confirm && <Modal title="リーチしますか？" onClose={() => setConfirm(null)}>
        <p>打牌: <Tile id={confirm.tile!} size="sm" players={players} /> でリーチを宣言します（1000点を供託）。</p>
        <div class="row"><button class="btn primary" onClick={() => { send(confirm); setConfirm(null); }}>リーチ</button><button class="btn" onClick={() => setConfirm(null)}>キャンセル</button></div>
      </Modal>}
      {choices && <Modal title={`${choices.title}の選択`} onClose={() => setChoices(null)}>
        <div class="row">{choices.acts.map((a) => (
          <button class="btn" onClick={() => send(a)}>
            {a.tiles ? a.tiles.map((t) => <Tile id={t} size="sm" players={players} />) : a.kind !== undefined ? <Tile kind={a.kind} size="sm" /> : a.tile !== undefined ? <Tile id={a.tile} size="sm" players={players} /> : '大明槓'}
            {' '}{a.type === 'ankan' ? '暗槓' : a.type === 'kakan' ? '加槓' : ''}
          </button>
        ))}</div>
      </Modal>}
      {palette && <Modal title="チャット・スタンプ" onClose={() => setPalette(false)}>
        <div class="row">{catalog.value.stamps.filter((s: any) => owned.includes(s.setId)).map((s: any) => <button class="btn" style={{ fontSize: 26 }} aria-label={s.label} onClick={() => { wsSend({ t: 'chat', matchId: p.matchId, stampId: s.id }); setPalette(false); }}>{s.emoji}</button>)}</div>
        <div class="row" style={{ marginTop: 8 }}>{catalog.value.phrases.map((x: any) => <button class="btn small" onClick={() => { wsSend({ t: 'chat', matchId: p.matchId, phraseId: x.id }); setPalette(false); }}>{x.text}</button>)}</div>
        <p class="muted">スタンプの表示は設定でオフにできます。</p>
      </Modal>}
    </div>
  );
}

function confirmLeave() { return window.confirm('対局を離れますか？ 離席中は時間切れ時に自動でツモ切り・パスが行われます。対局画面にはいつでも復帰できます。'); }
const modeName = (m: string) => ({ cpu: 'CPU戦', friend: '友人戦', ranked: '段位戦', event: 'イベント戦' } as Record<string, string>)[m] ?? m;

function seatBlockSelf(st: any, self: number, v: any) {
  const info = st.players[self];
  const pl = v.players[self];
  return (
    <div class={`pname ${v.turn === self && v.phase !== 'ended' ? 'turn' : ''}`}>
      <span>{WIND[pl.seatWind - 27]} {info.name}</span><b>{v.points[self].toLocaleString()}</b>{pl.riichi && <span class="riichi-stick" />}
    </div>
  );
}

export function River(p: { discards: any[]; size: 'sm' | 'xs'; players: number }) {
  return (
    <div class="river">
      {p.discards.map((d) => <Tile id={d.tile} size={p.size} side={d.riichi} dim={d.calledBy !== undefined} tsumogiri={d.tsumogiri} players={p.players} />)}
    </div>
  );
}

export function MeldView(p: { m: any; size: 'sm' | 'xs'; players: number }) {
  const { m } = p;
  return (
    <span class="meld" aria-label={{ chi: 'チー', pon: 'ポン', minkan: '明槓', ankan: '暗槓', kakan: '加槓' }[m.type as string]}>
      {m.tiles.map((t: number, i: number) => (m.type === 'ankan' && (i === 0 || i === 3) ? <Tile back size={p.size} /> : <Tile id={t} size={p.size} side={t === m.called} players={p.players} />))}
    </span>
  );
}

function RoundResult(p: { st: any; onClose: () => void }) {
  const { st } = p;
  const r = st.view.result;
  const name = (s: number) => st.players[s].name;
  return (
    <div class="overlay" onClick={p.onClose}>
      <div class="result-box" onClick={(e) => e.stopPropagation()}>
        {r.type === 'win' && r.wins.map((w: any) => (
          <div class="panel">
            <h2>{name(w.seat)} {w.from === null ? 'ツモ' : `ロン（${name(w.from)}から）`}</h2>
            <div class="row" style={{ gap: 2 }}>{w.hand.filter((t: number) => t !== w.winTile).sort((a: number, b: number) => a - b).map((t: number) => <Tile id={t} size="sm" players={st.rules.players} />)}<span style={{ width: 8 }} /><Tile id={w.winTile} size="sm" hint players={st.rules.players} />
              {w.melds.map((m: any) => <MeldView m={m} size="xs" players={st.rules.players} />)}</div>
            <table class="stats">{w.score.yaku.map((y: any) => <tr><td>{y.name}</td><td>{y.yakuman ? (y.yakuman > 1 ? `${y.yakuman}倍役満` : '役満') : `${y.han}翻`}</td></tr>)}
              {w.score.dora > 0 && <tr><td>ドラ</td><td>{w.score.dora}翻</td></tr>}{w.score.aka > 0 && <tr><td>赤ドラ</td><td>{w.score.aka}翻</td></tr>}{w.score.ura > 0 && <tr><td>裏ドラ</td><td>{w.score.ura}翻</td></tr>}</table>
            {w.uraIndicators.length > 0 && <div class="row muted">裏ドラ表示: {w.uraIndicators.map((k: number) => <Tile kind={k} size="xs" />)}</div>}
            <h3>{w.score.yakuman ? '' : `${w.score.fu}符 ${w.score.han}翻 `}{w.score.limit ?? ''} {w.from === null ? (w.seat === st.view.dealer ? `${w.score.tsumoDealer}点オール` : `${w.score.tsumoNonDealer}・${w.score.tsumoDealer}点`) : `${w.score.ron}点`}</h3>
          </div>
        ))}
        {r.type === 'exhaustive' && <div class="panel"><h2>流局</h2>
          <p>聴牌: {r.tenpai.map((t: boolean, s: number) => (t ? name(s) : null)).filter(Boolean).join('、') || 'なし'}</p>
          {r.nagashi.length > 0 && <p>流し満貫: {r.nagashi.map(name).join('、')}</p>}
          {r.revealed.map((h: number[] | null, s: number) => h && <div class="row"><span style={{ width: 80 }}>{name(s)}</span>{[...h].sort((a, b) => a - b).map((t) => <Tile id={t} size="xs" players={st.rules.players} />)}</div>)}
        </div>}
        {r.type === 'abortive' && <div class="panel"><h2>途中流局（{ABORT[r.abortReason]}）</h2></div>}
        <table class="stats">{r.deltas.map((d: number, s: number) => <tr><td>{name(s)}</td><td>{st.view.points[s].toLocaleString()}</td><td class={d > 0 ? 'ok' : d < 0 ? 'err' : ''}>{d > 0 ? '+' : ''}{d}</td></tr>)}</table>
        <p class="muted">まもなく次の局が始まります（タップで閉じる）</p>
      </div>
    </div>
  );
}

function FinalResult(p: { st: any; rewards: any; analysis: any }) {
  const { st, rewards, analysis } = p;
  const order = [...st.final].sort((a: any, b: any) => a.rank - b.rank);
  const mySeat = st.seat;
  const s = analysis?.stats;
  const again = async () => {
    const saved = JSON.parse(localStorage.getItem('mc_last_cpu') ?? 'null');
    if (st.mode === 'cpu' && saved) {
      const r = await call(api('/api/matches/cpu', { players: saved.players, length: saved.length, rules: saved.rules, cpus: saved.cpus.slice(0, saved.players - 1) }));
      if (r) go(`/game/${r.matchId}`);
    } else go(st.mode === 'ranked' ? '/play/ranked' : '/play');
  };
  const minutes = Math.max(1, Math.round(((st.endedAt ?? Date.now()) - st.startedAt) / 60000));
  return (
    <div class="overlay">
      <div class="result-box">
        <h2 style={{ color: 'var(--gold2)' }}>対局終了</h2>
        <table class="stats">
          <tr><th>順位</th><th>プレイヤー</th><th>点数</th><th>スコア</th></tr>
          {order.map((f: any) => (
            <tr style={{ fontWeight: f.seat === mySeat ? 800 : 400 }}>
              <td>{f.rank}位</td>
              <td class="row"><Chara id={st.players[f.seat].characterId} w={28} h={28} showName={false} />{st.players[f.seat].name}</td>
              <td>{f.points.toLocaleString()}</td><td>{f.score > 0 ? '+' : ''}{f.score}</td>
            </tr>
          ))}
        </table>
        <p class="muted">対局時間 約{minutes}分 ・ 使用キャラクター {st.players[mySeat ?? 0].name !== undefined ? catalog.value.characters.find((c: any) => c.id === st.players[mySeat ?? 0].characterId)?.name : ''}</p>
        {rewards && <p class="ok">獲得: {rewards.cc} CC{rewards.rankDelta !== undefined ? ` / 段位pt ${rewards.rankDelta > 0 ? '+' : ''}${rewards.rankDelta}${rewards.rankChange === 'up' ? '（昇段！）' : rewards.rankChange === 'down' ? '（降段）' : ''}` : ''}</p>}
        {s && (
          <table class="stats">
            <tr><td>和了</td><td>{s.wins}回（ツモ{s.tsumo}/ロン{s.ron}）</td><td>放銃</td><td>{s.dealIns}回</td></tr>
            <tr><td>リーチ</td><td>{s.riichi}回</td><td>副露</td><td>{s.calls}回</td></tr>
            <tr><td>最高打点</td><td>{s.maxWin}</td><td>平均打点</td><td>{s.wins ? Math.round(s.winTotal / s.wins) : '—'}</td></tr>
            <tr><td>和了率</td><td>{s.rounds ? ((s.wins / s.rounds) * 100).toFixed(1) : 0}%（{s.rounds}局）</td><td>放銃率</td><td>{s.rounds ? ((s.dealIns / s.rounds) * 100).toFixed(1) : 0}%</td></tr>
          </table>
        )}
        <div class="row" style={{ marginTop: 10 }}>
          <button class="btn primary" onClick={again}>もう一局</button>
          {mySeat !== null && <button class="btn" onClick={() => go(`/replay/${st.matchId}`)}>牌譜を見る</button>}
          {mySeat !== null && <button class="btn" onClick={() => go(`/replay/${st.matchId}/analysis`)}>詳細分析</button>}
          <button class="btn" onClick={() => go('/home')}>ホームへ</button>
        </div>
        <div class="row" style={{ marginTop: 8 }}>
          {st.players.map((pl: any, s2: number) => pl.publicId && s2 !== mySeat ? (
            <span class="row"><button class="btn small" onClick={() => go(`/profile/${pl.publicId}`)}>{pl.name}のプロフィール</button>
              <button class="btn small" onClick={async () => { if (await call(api('/api/friends/request', { publicId: pl.publicId }))) showToast('フレンド申請を送りました'); }}>フレンド申請</button></span>
          ) : null)}
        </div>
      </div>
    </div>
  );
}

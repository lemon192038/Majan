import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { countsOf, kindOf, waits, shanten } from '@mc/engine';
import { AssistAdvice, assist } from '@mc/ai';
import { api, call, catalog, me, onWs, settings, sfx, showToast, watchMatch, wsSend, wsStatus, refreshMe, saveSettings } from '../api';
import { go } from '../nav';
import { Chara, CharaArt, Modal, Seg, Tile, tileName, isRedTile } from '../components/ui';
import { meldLayout } from '../game/meldLayout';
import { ActionFxPlayer, playMs } from '../actionfx/ActionFxPlayer';
import { FxCategory, FxDef, meldCategory, resolveFx } from '../actionfx/data';
import { StickView } from '../actionfx/StickView';
import { GameAnim, autoAnim } from '../anim/GameAnim';
import type { AnimAction, AutoAnim } from '../anim/auto';
import { CALL_WORD, PresentEvent, bounce, fxEnabled, flyTile, speedMul, wait } from '../game/presenter';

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
  const [gset, setGset] = useState(false);
  const [box, setBox] = useState({ w: window.innerWidth, h: window.innerHeight - 110 });
  const ro = useRef<ResizeObserver | null>(null);
  const measure = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect();
    if (el) { ro.current = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height })); ro.current.observe(el); }
  }, []);
  const offset = useRef(0);
  const touchY = useRef<{ y: number; t: number } | null>(null);
  const sent = useRef(-1);
  const [assistOpen, setAssistOpen] = useState(false);
  const assistCache = useRef<{ key: string; adv: AssistAdvice | null } | null>(null);
  // ---- 演出（サーバー確定の公開イベントを順に再生。盤面の正は常に state） ----
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [pops, setPops] = useState<{ id: number; seat: number; text: string; kind: string }[]>([]);
  const evSeen = useRef<{ key: string; i: number } | null>(null);
  const queue = useRef<PresentEvent[]>([]);
  const running = useRef(false);
  const feltRef = useRef<HTMLDivElement | null>(null);
  const stRef = useRef<any>(null);
  const unpend = (keys: string[]) => setPending((ps) => { if (!keys.some((k) => ps.has(k))) return ps; const n = new Set(ps); keys.forEach((k) => n.delete(k)); return n; });
  // アクション演出（ポン・チー・カン）: 1つずつ再生（キューで重複防止）。装備は対局開始時のスナップショット
  const [afx, setAfx] = useState<{ id: number; seat: number; where: string; fx: FxDef; mul: number } | null>(null);
  const afxDone = useRef<(() => void) | null>(null);
  // 管理者作成アニメーションの自動挿入（D-064）
  const [ganim, setGanim] = useState<{ id: number; anim: AutoAnim; action: AnimAction } | null>(null);
  const ganimDone = useRef<(() => void) | null>(null);
  const playAuto = (anim: AutoAnim, action: AnimAction) => new Promise<void>((res) => {
    const id = Math.random();
    const end = () => { if (ganimDone.current === end) ganimDone.current = null; setGanim((g) => (g?.id === id ? null : g)); res(); };
    ganimDone.current?.();
    ganimDone.current = end;
    setGanim({ id, anim, action });
  });
  const playAction = async (seat: number, cat: FxCategory, mul: number) => {
    const a = autoAnim(cat as AnimAction, stRef.current?.players?.[seat]?.characterId);
    if (!a) return playStd(seat, cat, mul);
    if (a.auto?.timing === 'replace') return playAuto(a, cat as AnimAction);
    await Promise.all([playAuto(a, cat as AnimAction), playStd(seat, cat, mul)]);
  };
  const playStd = (seat: number, cat: FxCategory, mul: number) => new Promise<void>((res) => {
    const s = stRef.current;
    const fx = resolveFx(s?.players?.[seat]?.fx?.[cat], cat);
    const id = Math.random();
    const end = () => { if (afxDone.current === end) afxDone.current = null; setAfx((a) => (a?.id === id ? null : a)); res(); };
    afxDone.current?.();
    afxDone.current = end;
    setAfx({ id, seat, where: geom(seat).where, fx, mul });
    // 安全装置: 再生が止まっても必ず先へ進む
    setTimeout(end, playMs(fx, mul, afxCallMax()) + 400);
  });
  const popup = (seat: number, text: string, kind: string, mul: number) => {
    const id = Math.random();
    setPops((x) => [...x, { id, seat, text, kind }]);
    setTimeout(() => setPops((x) => x.filter((y) => y.id !== id)), Math.max(450, 1100 * mul));
  };
  const resetFx = () => { afxDone.current?.(); ganimDone.current?.(); queue.current = []; setPending(new Set()); setPops([]); feltRef.current?.querySelectorAll('.fly-tile').forEach((e) => e.remove()); };
  const geom = (seat: number) => {
    const s = stRef.current; const n = s.players.length; const d = (seat - (s.seat ?? 0) + n) % n;
    const where = d === 0 ? 'bottom' : n === 3 ? (d === 1 ? 'right' : 'left') : ['bottom', 'right', 'top', 'left'][d];
    return { where, rot: ({ bottom: 0, right: -90, top: 180, left: 90 } as Record<string, number>)[where] };
  };
  const frame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  const play = async (e: PresentEvent, mul: number) => {
    const felt = feltRef.current;
    const fx = fxEnabled();
    if (e.t === 'discard') {
      const key = `d:${e.seat}:${e.di}`;
      if (e.riichi && fx.riichi) {
        // リーチ演出（装備スキン）。OFF 時は従来のポップアップ
        if (settings.value.afxOn) await playAction(e.seat, 'riichi', mul); else { popup(e.seat, 'リーチ', 'riichi', mul); sfx('call'); }
      }
      await frame();
      const dst = felt?.querySelector(`[data-k="${key}"]`) as HTMLElement | null;
      if (!felt || !dst) { unpend([key]); return; }
      const hand = [...felt.querySelectorAll(`.zone[data-seat="${e.seat}"] .z-hand .tile.stand`)];
      // ツモ切りは右端（ツモ牌の位置）から、手出しは手牌の中から（位置は非公開情報を含まない演出用の乱数）
      const src = hand.length ? (e.tsumogiri ? hand[hand.length - 1] : hand[Math.floor(Math.random() * Math.max(1, hand.length - 1))]) : null;
      const remove = await flyTile(felt, src, dst, geom(e.seat).rot, mul, !e.tsumogiri || e.riichi);
      sfx('discard');
      unpend([key]);
      await frame(); remove(); bounce(dst);
      return;
    }
    if (e.t === 'call') {
      const key = `m:${e.seat}:${e.mi}`;
      if (fx.call && settings.value.afxOn) await playAction(e.seat, meldCategory(e.meld.type), mul);
      else if (fx.call) { popup(e.seat, CALL_WORD[e.meld.type] ?? 'カン', e.meld.type, mul); sfx('call'); }
      await wait(260 * mul);
      await frame();
      const meldEl = document.querySelector(`[data-m="${key}"]`) as HTMLElement | null;
      if (!meldEl || !felt) { unpend([key]); return; }
      // 対象の捨て牌（取得元の河）から副露エリアへ移動
      const called = e.meld.type === 'kakan' ? e.meld.tiles[3] : e.meld.called;
      const dst = (called !== undefined ? meldEl.querySelector(`[data-k="t:${called}"]`) : null) as HTMLElement | null;
      const src = e.meld.from !== undefined && e.meld.called !== undefined && e.meld.type !== 'kakan' ? felt.querySelector(`.zone[data-seat="${e.meld.from}"] .z-river [data-t="${e.meld.called}"]`) : null;
      let remove = () => {};
      if (dst && felt.contains(dst)) remove = await flyTile(felt, src, dst, geom(e.seat).rot, mul * 0.9, true);
      unpend([key]);
      await frame(); remove();
      meldEl.classList.remove('m-in'); void meldEl.offsetWidth; meldEl.classList.add('m-in');
    }
  };
  const runQueue = async () => {
    if (running.current) return;
    running.current = true;
    try {
      while (queue.current.length) {
        const e = queue.current.shift()!;
        try { await play(e, speedMul(queue.current.length)); } catch { /* 演出失敗は盤面に影響しない */ }
      }
    } finally { running.current = false; }
  };
  /** 新しい state のイベントを取り込み、演出対象を「保留（一時非表示）」にしてキューへ */
  const ingest = (m: any) => {
    const v = m.view;
    const key = `${m.matchId}:${v.roundWind}:${v.roundNumber}:${v.honba}`;
    const list: PresentEvent[] = m.ev ?? [];
    const maxI = list.length ? list[list.length - 1].i : -1;
    const seen = evSeen.current;
    if (!seen) { evSeen.current = { key, i: maxI }; return; }
    if (seen.key !== key) { resetFx(); evSeen.current = { key, i: -1 }; }
    const fresh = list.filter((e) => e.i > evSeen.current!.i);
    evSeen.current!.i = Math.max(evSeen.current!.i, maxI);
    if (!fresh.length) return;
    if (v.phase === 'ended' || m.finished || document.hidden) { if (v.phase === 'ended' || m.finished) resetFx(); return; }
    const fx = fxEnabled();
    const keys: string[] = [];
    for (const e of fresh) {
      if (e.t === 'discard' && e.seat !== m.seat && fx.discard) { keys.push(`d:${e.seat}:${e.di}`); queue.current.push(e); }
      else if (e.t === 'discard' && e.riichi && fx.riichi) queue.current.push({ ...e, di: -1 });
      else if (e.t === 'call' && fx.call) { keys.push(`m:${e.seat}:${e.mi}`); queue.current.push(e); }
    }
    if (keys.length) setPending((ps) => { const n = new Set(ps); keys.forEach((k) => n.add(k)); return n; });
    void runQueue();
  };

  useEffect(() => {
    watchMatch(p.matchId);
    void call(api('/api/inventory')).then((r) => r && setOwned(r.items.filter((i: any) => i.item_type === 'stampSet').map((i: any) => i.item_id)));
    const off = onWs((m) => {
      if (m.matchId !== p.matchId) return;
      if (m.t === 'state') {
        offset.current = m.serverTime - Date.now();
        stRef.current = m;
        ingest(m);
        setSt((prev: any) => {
          if (prev && prev.decisionId !== m.decisionId) { setSel(null); setRiichiMode(false); setChoices(null); setConfirm(null); }
          if (prev?.view.phase !== 'ended' && m.view.phase === 'ended') setShowResult(true);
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
  // アシストボタン（自分の手牌・公開情報のみ。段位戦では無効）
  const assistOk = isPlayer && settings.value.assistButton && !limitedAssist && !st.finished;
  let adv: AssistAdvice | null = null;
  if (assistOk && assistOpen) {
    const key = `${st.decisionId}:${v.turn}:${v.phase}:${hand.join(',')}:${legal.length}`;
    if (assistCache.current?.key !== key) { try { assistCache.current = { key, adv: assist(v, self, st.rules) }; } catch { assistCache.current = { key, adv: null }; } }
    adv = assistCache.current.adv;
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
  const secs = remaining !== null && isPlayer && legal.length > 0 ? Math.ceil(remaining / 1000) : null;

  // ---- 3D卓のサイズ（卓は 20 牌幅の正方形） ----
  const S = Math.max(240, Math.min(box.w * 0.8, box.h * 1.1));
  const tw = S / 20;
  const ROT: Record<string, number> = { bottom: 0, right: -90, top: 180, left: 90 };
  /** 回転した席でも牌の厚みが画面手前に見えるよう、影の向きを補正 */
  const SXY: Record<string, [number, number]> = { bottom: [0, 1], right: [-1, 0], top: [0, -1], left: [1, 0] };
  const selfMeldTiles = me_.melds.reduce((x: number, m: any) => x + m.tiles.length, 0);
  const handW = Math.min(58, (window.innerWidth - 40) / (hand.length + 1 + selfMeldTiles * 0.75 + me_.melds.length * 0.3 + 0.5));

  const zone = (s: number) => {
    const pl = v.players[s];
    const where = posName(s);
    return (
      <div class="zone" data-seat={s} style={{ transform: `rotate(${ROT[where]}deg)`, '--sx': SXY[where][0], '--sy': SXY[where][1] } as any}>
        <div class={`z-label ${v.turn === s && v.phase !== 'ended' ? 'turn' : ''}`}><span class={`z-wind ${s === v.dealer ? 'dealer' : ''}`}>{WIND[pl.seatWind - 27]}</span><b>{v.points[s]}</b></div>
        {pl.riichi && <StickView skin={resolveFx(st.players[s]?.fx?.stick, 'stick').stick} class="z-stick" label="リーチ棒" />}
        <div class="z-river"><River discards={pl.discards} players={players} seat={s} pending={pending} /></div>
        {pos(s) !== 0 && <div class="z-hand">
          {Array.from({ length: pl.handCount }, (_, i) => <span class={`tile stand ${i === pl.handCount - 1 && v.turn === s && v.phase === 'turn' && pl.handCount % 3 === 2 ? 'drawn' : ''}`} />)}
          {pl.melds.length > 0 && <span class="z-melds">{pl.melds.map((m: any, mi: number) => <MeldView m={m} players={players} seat={s} n={n} mkey={`m:${s}:${mi}`} pending={pending.has(`m:${s}:${mi}`)} />)}</span>}
        </div>}
      </div>
    );
  };
  const portrait = (s: number) => {
    const info = st.players[s];
    const pl = v.players[s];
    const where = posName(s);
    const style = where === 'top' ? { top: 8, left: `calc(50% + ${S * 0.3}px)` } : where === 'left' ? { left: 10, top: '32%' } : where === 'right' ? { right: 10, top: '32%' } : { left: 10, bottom: 10 };
    return (
      <div class={`portrait ${where} ${v.turn === s && v.phase !== 'ended' ? 'turn' : ''}`} style={style}>
        <Chara id={info.characterId} costumeId={info.costumeId} w={64} h={64} showName={false} />
        <div class="p-name">{info.name}</div>
        {pl.riichi && <div class="p-riichi">リーチ</div>}
        {!info.connected && <span class="chip err">切断中</span>}
        {bubbles.filter((x) => x.seat === s).map((x) => <div class="stamp-bubble" style={{ top: -10, left: 70 }}>{x.text}<small>{x.name}</small></div>)}
      </div>
    );
  };

  const res = v.result;
  const final = st.finished ? st.final : null;
  return (
    <div class={`game ${fxEnabled().anim ? '' : 'fx-off'} fx-${settings.value.fxSpeed}`} style={{ '--table': catalog.value.cosmetics.find((c: any) => c.id === me.value?.profile.table_id)?.color, '--tile-face': catalog.value.cosmetics.find((c: any) => c.id === me.value?.profile.tile_skin_id)?.color } as any}>
      <div class="g-table" ref={measure}>
        <div class="felt-wrap" ref={feltRef} style={{ width: S, height: S, '--tile-w': `${tw}px`, '--tw0': `${tw}px` } as any}>
          <div class="felt" />
          <div class="c-box"><div class="c-round">{String(st.roundLabel).split(' ')[0]}</div><div class="c-left">余 {v.wallRemaining}</div></div>
          {st.players.map((_: any, s: number) => zone(s))}
        </div>
        {st.players.map((_: any, s: number) => portrait(s))}
        {ganim && <GameAnim key={ganim.id} anim={ganim.anim} action={ganim.action} onDone={() => ganimDone.current?.()} />}
        {afx && <ActionFxPlayer key={afx.id} fx={afx.fx} mode="seat" pos={afx.where} mul={afx.mul} maxMs={afxCallMax()} name={stRef.current?.players?.[afx.seat]?.name} onDone={() => afxDone.current?.()} />}
        {pops.map((x) => <div class={`call-pop ${posName(x.seat)} k-${x.kind}`} key={x.id} role="status">{x.text}</div>)}
        <div class="hud-l">
          <div class="row" style={{ gap: 2 }}>{Array.from({ length: 5 }, (_, i) => (i < v.doraIndicators.length ? <Tile kind={v.doraIndicators[i]} /> : <Tile back />))}</div>
          <div class="hud-cnt"><span><i class="stk" />×{v.honba}</span><span><i class="stk k" />×{v.kyotaku}</span></div>
          <div class="hud-mode">{modeName(st.mode)}・{st.rules.players === 4 ? '四人' : '三人'}{st.rules.length === 'tonpuu' ? '東風' : '東南'}</div>
        </div>
        <div class="hud-r">
          {isPlayer && <button class="btn small" onClick={() => setPalette(true)} aria-label="チャット・スタンプ">💬</button>}
          <button class="btn small" onClick={() => setGset(true)}>設定</button>
          <button class="btn small" onClick={() => { if (st.finished || !isPlayer || confirmLeave()) go('/home'); }}>{isPlayer && !st.finished ? '退出' : 'ホーム'}</button>
          {wsStatus.value !== 'open' && <span class="conn off">再接続中…</span>}
        </div>
        <div class="assist-bar">
          {waitInfo && <span class="assist">待ち: {waitInfo.map((w) => <span><Tile kind={w.k} />残{w.left}</span>)}</span>}
          {selWaits && selWaits.length > 0 && <span class="assist">打{tileName(kindOf(sel!))}で聴牌 待ち: {selWaits.map((w) => <span><Tile kind={w.k} />残{w.left}</span>)}</span>}
          {riichiMode && <span class="assist">リーチ宣言する牌を選んでください</span>}
        </div>
        <div class="g-float">
          {secs !== null && <span class={`countdown ${secs <= 5 ? 'low' : ''}`} aria-label={`残り${secs}秒`}>{secs}</span>}
          <div class="actions">{buttons}{assistOk && <button class={`act assist-btn ${assistOpen ? 'on' : ''}`} aria-pressed={assistOpen} onClick={() => setAssistOpen(!assistOpen)}>💡 アシスト</button>}</div>
        </div>
        {adv && <AssistPanel adv={adv} players={players} onClose={() => setAssistOpen(false)} />}
        <div class="portrait-warn">横画面でのプレイを推奨します</div>
      </div>
      <div class="g-self" style={{ '--tile-w': `${handW}px`, '--hand-w': `${handW}px` } as any}>
        <div class="hand" role="group" aria-label="手牌">
          {isPlayer ? [...sorted, ...(drawn !== null ? [null, drawn] : [])].map((t) => t === null ? <span class="gap" /> : (
            <button aria-label={tileName(kindOf(t))} disabled={!canDiscard(t)}
              onClick={() => onTileTap(t)}
              onTouchStart={(e) => { touchY.current = { y: e.touches[0].clientY, t }; }}
              onTouchEnd={(e) => { const s = touchY.current; touchY.current = null; if (s && s.t === t && s.y - e.changedTouches[0].clientY > 40) { e.preventDefault(); tryDiscard(t); } }}>
              <Tile id={t} sel={sel === t} hint={tenpaiDiscards.has(kindOf(t)) && canDiscard(t)} dim={legal.some((a) => a.type === 'discard') && !canDiscard(t)} aka={st.rules.aka} players={players} cls={adv?.tile === t ? 'assist-pick' : ''} />
            </button>
          )) : <span class="muted">観戦中</span>}
          {me_.melds.length > 0 && <span class="self-melds">{me_.melds.map((m: any, mi: number) => <MeldView m={m} players={players} seat={self} n={n} mkey={`m:${self}:${mi}`} pending={pending.has(`m:${self}:${mi}`)} />)}</span>}
        </div>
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
      {gset && <Modal title="対局設定" onClose={() => setGset(false)}>
        <div class="row" style={{ marginBottom: 8 }}>打牌操作 <Seg value={settings.value.tapToDiscard} options={[['double', 'タップ2回'], ['single', 'タップ1回']]} onChange={(x) => saveSettings({ tapToDiscard: x })} /></div>
        <div class="row" style={{ marginBottom: 8 }}>アシストボタン <Seg value={settings.value.assistButton ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(x) => { saveSettings({ assistButton: x === 1 }); if (x === 1 && st.mode !== 'ranked') setAssistOpen(true); }} />{st.mode === 'ranked' && <span class="muted">（段位戦では使用不可）</span>}</div>
        <div class="row" style={{ marginBottom: 8 }}>補助表示 <Seg value={settings.value.assist} options={[['always', '常に'], ['needed', '必要時'], ['riichi', 'リーチ時'], ['off', 'OFF']]} onChange={(x) => saveSettings({ assist: x })} /></div>
        <div class="row" style={{ marginBottom: 8 }}>リーチ確認 <Seg value={settings.value.confirmRiichi ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(x) => saveSettings({ confirmRiichi: x === 1 })} /></div>
        <div class="row" style={{ marginBottom: 8 }}>スタンプ表示 <Seg value={settings.value.showStamps ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(x) => saveSettings({ showStamps: x === 1 })} /></div>
        <div class="row" style={{ marginBottom: 8 }}>CPU打牌演出 <Seg value={settings.value.fxCpuDiscard ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(x) => saveSettings({ fxCpuDiscard: x === 1 })} /></div>
        <div class="row" style={{ marginBottom: 8 }}>CPU鳴き演出 <Seg value={settings.value.fxCpuCall ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(x) => saveSettings({ fxCpuCall: x === 1 })} /></div>
        <div class="row" style={{ marginBottom: 8 }}>リーチ演出 <Seg value={settings.value.fxRiichi ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(x) => saveSettings({ fxRiichi: x === 1 })} /></div>
        <div class="row" style={{ marginBottom: 8 }}>アニメーション <Seg value={settings.value.fxAnim ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(x) => saveSettings({ fxAnim: x === 1 })} /></div>
        <div class="row" style={{ marginBottom: 8 }}>演出速度 <Seg value={settings.value.fxSpeed} options={[['normal', '標準'], ['fast', '高速'], ['fastest', '最速']]} onChange={(x) => saveSettings({ fxSpeed: x })} /></div>
        <div class="row" style={{ marginBottom: 8 }}>アクション演出 <Seg value={settings.value.afxOn ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(x) => saveSettings({ afxOn: x === 1 })} /></div>
        <div class="row" style={{ marginBottom: 8 }}>軽量モード <Seg value={settings.value.afxLight ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(x) => saveSettings({ afxLight: x === 1 })} /></div>
        <div class="row">効果音 <input type="range" min={0} max={1} step={0.05} value={settings.value.volume} onInput={(e) => saveSettings({ volume: Number((e.target as HTMLInputElement).value) })} /></div>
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

export function River(p: { discards: any[]; size?: 'sm' | 'xs'; players: number; seat?: number; pending?: Set<string> }) {
  return (
    <div class="river">
      {p.discards.map((d, i) => {
        const k = p.seat !== undefined ? `d:${p.seat}:${i}` : undefined;
        return <span class="rv" data-t={d.tile}><Tile id={d.tile} size={p.size} side={d.riichi} dim={d.calledBy !== undefined} tsumogiri={d.tsumogiri} players={p.players} dk={k} cls={k && p.pending?.has(k) ? 'pending' : ''} /></span>;
      })}
    </div>
  );
}

/** 副露表示。鳴いた牌は横向きで取得元を表す（上家=左・対面=中・下家=右）。加槓は重ね、暗槓は両端を伏せる */
export function MeldView(p: { m: any; size?: 'sm' | 'xs'; players: number; seat?: number; n?: number; mkey?: string; pending?: boolean }) {
  const { m } = p;
  const slots = p.seat !== undefined && p.n ? meldLayout(m, p.seat, p.n)
    : m.tiles.map((t: number, i: number) => ({ tile: t, side: t === m.called, back: m.type === 'ankan' && (i === 0 || i === 3) }));
  // 加槓の演出中は追加牌のみ保留、その他は副露全体を保留
  const hideAll = p.pending && m.type !== 'kakan';
  return (
    <span class={`meld ${hideAll ? 'pending' : ''}`} data-m={p.mkey} data-type={m.type} aria-label={{ chi: 'チー', pon: 'ポン', minkan: '明槓', ankan: '暗槓', kakan: '加槓' }[m.type as string]}>
      {slots.map((x: any) => x.back ? <Tile back size={p.size} dk={`t:${x.tile}`} />
        : x.stacked !== undefined ? <span class="kstack"><Tile id={x.tile} size={p.size} side players={p.players} dk={`t:${x.tile}`} /><Tile id={x.stacked} size={p.size} side players={p.players} dk={`t:${x.stacked}`} cls={`kk-add ${p.pending ? "pending" : ""}`} /></span>
          : <Tile id={x.tile} size={p.size} side={x.side} players={p.players} dk={`t:${x.tile}`} />)}
    </span>
  );
}

/** 鳴き演出の最大再生時間（対局テンポ維持） */
const AFX_CALL_MAX_DEFAULT = 1500;
const afxCallMax = () => Number(catalog.value?.config?.fx?.afxCallMaxMs) || AFX_CALL_MAX_DEFAULT;

const LIMIT_RANK: Record<string, number> = { '満貫': 1, '跳満': 2, '倍満': 3, '三倍満': 4, '数え役満': 5, '役満': 5 };

/** 和了時のカットイン演出（ロン／ツモ） */
function WinCutin(p: { st: any; w: any; onDone: () => void }) {
  const { st, w } = p;
  const info = st.players[w.seat];
  const ron = w.from !== null;
  // 自動挿入アニメーション（役満級は「特殊役」を優先）
  const [auto] = useState(() => {
    const special = (LIMIT_RANK[w.score?.limit] ?? 0) >= 5 ? autoAnim('special', info.characterId) : null;
    const action: AnimAction = special ? 'special' : ron ? 'ron' : 'tsumo';
    const anim = special ?? autoAnim(action, info.characterId);
    return anim ? { anim, action } : null;
  });
  const left = useRef(auto && auto.anim.auto?.timing !== 'replace' ? 2 : 1);
  const finish = () => { if (--left.current === 0) p.onDone(); };
  if (auto?.anim.auto?.timing === 'replace') return <GameAnim anim={auto.anim} action={auto.action} onDone={p.onDone} />;
  if (auto) return <><WinStd {...p} onDone={finish} /><GameAnim anim={auto.anim} action={auto.action} onDone={finish} /></>;
  return <WinStd {...p} />;
}

function WinStd(p: { st: any; w: any; onDone: () => void }) {
  const { st, w } = p;
  const info = st.players[w.seat];
  const ron = w.from !== null;
  if (settings.value.afxOn) {
    const cat = ron ? 'ron' : 'tsumo';
    const fx = resolveFx(info.fx?.[cat], cat);
    return (
      <div class="afx-win" onClick={p.onDone}>
        <ActionFxPlayer fx={fx} mode="full" mul={speedMul(0)} maxMs={3200} charId={info.characterId} name={info.name} onDone={p.onDone} />
      </div>
    );
  }
  return <PlainCutin {...p} />;
}

function PlainCutin(p: { st: any; w: any; onDone: () => void }) {
  const { st, w } = p;
  const info = st.players[w.seat];
  const ron = w.from !== null;
  useEffect(() => { sfx('win'); const t = setTimeout(p.onDone, 1800); return () => clearTimeout(t); }, []);
  return (
    <div class={`cutin ${ron ? 'ron' : 'tsumo'}`} onClick={p.onDone} role="alert" aria-label={`${info.name} ${ron ? 'ロン' : 'ツモ'}`}>
      <div class="ci-rays" /><div class="ci-flash" />
      <div class="ci-band"><CharaArt id={info.characterId} class="ci-art" /></div>
      <div class="ci-word">{ron ? 'ロン' : 'ツモ'}</div>
      <div class="ci-name">{info.name}</div>
    </div>
  );
}

function handValue(w: any, st: any) {
  if (w.from !== null) return w.score.ron;
  const n = st.rules.players;
  return w.seat === st.view.dealer ? w.score.tsumoDealer * (n - 1) : w.score.tsumoDealer + w.score.tsumoNonDealer * (n - 2);
}

function RoundResult(p: { st: any; onClose: () => void }) {
  const { st } = p;
  const r = st.view.result;
  const v = st.view;
  const players = st.rules.players;
  const name = (s: number) => st.players[s].name;
  const wins: any[] = r.type === 'win' ? r.wins : [];
  const [idx, setIdx] = useState(0);
  const [cut, setCut] = useState(wins.length > 0 && !settings.value.reduceMotion);
  const next = () => { if (idx + 1 < wins.length) { setIdx(idx + 1); setCut(!settings.value.reduceMotion); } else p.onClose(); };
  const deltas = (
    <div class="wr-deltas">{r.deltas.map((d: number, s: number) => (
      <div class="wr-d"><span class="nm">{name(s)}</span><b>{v.points[s].toLocaleString()}</b><span class={d > 0 ? 'ok' : d < 0 ? 'err' : 'muted'}>{d > 0 ? '+' : ''}{d.toLocaleString()}</span></div>))}</div>
  );
  if (wins.length) {
    const w = wins[idx];
    if (cut) return <WinCutin key={idx} st={st} w={w} onDone={() => setCut(false)} />;
    const info = st.players[w.seat];
    const rank = w.score.limit ? (LIMIT_RANK[w.score.limit] ?? 6) : 0;
    const big = w.score.yakuman > 0 || rank >= 5;
    const doras = Array.from({ length: 5 }, (_, i) => (i < v.doraIndicators.length ? <Tile kind={v.doraIndicators[i]} size="sm" /> : <Tile back size="sm" />));
    const uras = Array.from({ length: 5 }, (_, i) => (i < w.uraIndicators.length ? <Tile kind={w.uraIndicators[i]} size="sm" /> : <Tile back size="sm" />));
    return (
      <div class="win-result" onClick={(e) => e.stopPropagation()}>
        <div class="wr-bg" />
        <div class="wr-left"><CharaArt id={info.characterId} class="wr-art" /><div class="wr-plate">{info.name}</div></div>
        <div class="wr-main">
          <div class="wr-hand">
            {w.hand.filter((t: number) => t !== w.winTile).sort((a: number, b: number) => a - b).map((t: number) => <Tile id={t} players={players} />)}
            {w.melds.map((m: any) => <MeldView m={m} players={players} seat={w.seat} n={st.players.length} />)}
            <span class="wr-gap" /><Tile id={w.winTile} hint players={players} />
            <span class={`wr-kind ${w.from === null ? 'tsumo' : 'ron'}`}>{[...(w.from === null ? 'ツモ' : 'ロン')].map((ch) => <span>{ch}</span>)}</span>
          </div>
          <div class="wr-dora"><span class="lbl">ドラ</span>{doras}<span class="lbl" style={{ marginLeft: 18 }}>裏ドラ</span>{uras}</div>
          <div class="wr-body">
            <ul class="wr-yaku">
              {w.score.yaku.map((y: any, i: number) => <li style={{ animationDelay: `${0.25 + i * 0.12}s` }}><span>{y.name}</span><b>{y.yakuman ? (y.yakuman > 1 ? `${y.yakuman}倍役満` : '役満') : `${y.han}翻`}</b></li>)}
              {w.score.dora > 0 && <li><span>ドラ</span><b>{w.score.dora}翻</b></li>}
              {w.score.aka > 0 && <li><span>赤ドラ</span><b>{w.score.aka}翻</b></li>}
              {w.score.ura > 0 && <li><span>裏ドラ</span><b>{w.score.ura}翻</b></li>}
            </ul>
            <div class={`wr-stamp r${rank}`}>{w.score.yakuman ? '役満' : w.score.limit ? w.score.limit.replace('数え役満', '役満') : <>{w.score.han}<small>翻</small><br />{w.score.fu}<small>符</small></>}</div>
          </div>
          <div class="wr-from muted">{w.from === null ? (w.seat === v.dealer ? `${w.score.tsumoDealer.toLocaleString()}点オール` : `${w.score.tsumoNonDealer.toLocaleString()}・${w.score.tsumoDealer.toLocaleString()}点`) : `${name(w.from)} から`}</div>
          <div class="wr-points"><b>{handValue(w, st).toLocaleString()}</b><span>点</span></div>
          {deltas}
        </div>
        {(big || rank >= 3) && <div class={`wr-title ${big ? 'big' : ''}`}>{w.score.limit}</div>}
        <button class="btn primary wr-ok" onClick={next}>確認{wins.length > 1 ? `（${idx + 1}/${wins.length}）` : ''}</button>
      </div>
    );
  }
  return (
    <div class="overlay" onClick={p.onClose}>
      <div class="result-box" onClick={(e) => e.stopPropagation()}>
        {r.type === 'exhaustive' && <div class="panel"><h2>流局</h2>
          <p>聴牌: {r.tenpai.map((t: boolean, s: number) => (t ? name(s) : null)).filter(Boolean).join('、') || 'なし'}</p>
          {r.nagashi.length > 0 && <p>流し満貫: {r.nagashi.map(name).join('、')}</p>}
          {r.revealed.map((h: number[] | null, s: number) => h && <div class="row"><span style={{ width: 80 }}>{name(s)}</span>{[...h].sort((a, b) => a - b).map((t) => <Tile id={t} size="xs" players={players} />)}</div>)}
        </div>}
        {r.type === 'abortive' && <div class="panel"><h2>途中流局（{ABORT[r.abortReason]}）</h2></div>}
        {deltas}
        <div class="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}><button class="btn primary" onClick={p.onClose}>確認</button></div>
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
        <div class="final-hero">
          <CharaArt id={st.players[order[0].seat].characterId} class="fh-art" />
          <div class="fh-text">
            <div class="fh-top">{order[0].seat === mySeat ? '勝利！' : '対局終了'}</div>
            <div class="fh-name">1位 {st.players[order[0].seat].name}</div>
            <div class="fh-pts">{order[0].points.toLocaleString()}点</div>
          </div>
        </div>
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

/** アシストの解説パネル（推奨打牌・理由・目標役） */
function AssistPanel(p: { adv: AssistAdvice; players: number; onClose: () => void }) {
  const a = p.adv;
  return (
    <div class="assist-panel" role="dialog" aria-label="アシスト">
      <div class="ap-head">
        <b>💡 {a.tile !== undefined && <Tile id={a.tile} size="sm" players={p.players} />} {a.headline}</b>
        <button class="btn small" onClick={p.onClose} aria-label="閉じる">✕</button>
      </div>
      <div class="ap-body">
        {a.reasons.length > 0 && <section><h4>なぜ？</h4><ul>{a.reasons.map((r) => <li>{r}</li>)}</ul></section>}
        {a.waits && a.waits.length > 0 && <section class="ap-waits">待ち: {a.waits.map((w) => <span><Tile kind={w.kind} size="xs" />残{w.left}</span>)}</section>}
        {a.alternatives.length > 0 && <section><h4>他の候補</h4><ul class="ap-alt">{a.alternatives.map((o) => <li><Tile id={o.tile} size="xs" players={p.players} /> {o.text}</li>)}</ul></section>}
        {a.goals.length > 0 && <section><h4>目指す役</h4>{a.goals.map((g, i) => <div class="ap-goal"><b>{i === 0 ? '◎' : '○'} {g.name}</b><p>{g.reasons.join(' ')}</p></div>)}</section>}
        {a.caution && <p class="ap-caution">⚠ {a.caution}</p>}
        <p class="muted ap-note">自分の手牌と公開情報だけから計算した助言です。最終判断はあなた次第！</p>
      </div>
    </div>
  );
}

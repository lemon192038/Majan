import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { settings } from '../api';
import { GachaAssetManager } from './GachaAssetManager';
import { GachaAudioManager as audio } from './GachaAudioManager';
import { CharacterMovieManager } from './CharacterMovieManager';
import { GachaResultManager, NetworkLost } from './GachaResultManager';
import { Plan, Step, buildPlan, stepMs } from './GachaSequence';
import { GachaSkipController } from './GachaSkipController';
import { RARITY_FX, rarityVars } from './RarityEffectManager';
import { ActionFxPlayer } from '../actionfx/ActionFxPlayer';
import { fxGet } from '../actionfx/data';
import { StickView } from '../actionfx/StickView';
import { Particles } from './particles';
import { PullRequest, PullResponse, Quality, RANK, Rarity, RevealItem } from './types';
import { AnimPlayer, type AnimDef } from '../anim/AnimPlayer';
import { GACHA_ANIM_MAX, gachaAnims } from './customAnims';
import { preloadAnimVideos } from '../anim/videoCache';

/** 演出品質の決定（設定 > 自動判定）。「演出を減らす」が ON なら low */
export function resolveQuality(): Quality {
  const s = settings.value as any;
  if (s.reduceMotion) return 'low';
  if (s.gachaQuality && s.gachaQuality !== 'auto') return s.gachaQuality;
  const cores = navigator.hardwareConcurrency || 4;
  const touch = 'ontouchend' in document;
  return touch || cores <= 4 ? 'mid' : 'high';
}

const PRE: Step[] = [{ k: 'intro' }, { k: 'space' }, { k: 'circle' }];
const NEUTRAL = '#bcd0ff';
const STARS: Record<Rarity, number> = { N: 1, R: 2, SR: 3, SSR: 4, UR: 5, LR: 6 };

function Typewriter(p: { text: string; ms?: number }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    const t = setInterval(() => setN((x) => (x >= p.text.length ? (clearInterval(t), x) : x + 1)), p.ms ?? 55);
    return () => clearInterval(t);
  }, [p.text]);
  return <span>{p.text.slice(0, n)}</span>;
}

function MagicCircle() {
  const hex = [0, 1, 2, 3, 4, 5].map((i) => { const a = (Math.PI / 3) * i - Math.PI / 2; return `${Math.cos(a) * 62},${Math.sin(a) * 62}`; });
  return (
    <svg class="g-circle-svg" viewBox="-100 -100 200 200" aria-hidden="true">
      <defs><path id="g-rp" d="M -78 0 A 78 78 0 1 1 78 0 A 78 78 0 1 1 -78 0" /><path id="g-rp2" d="M -40 0 A 40 40 0 1 0 40 0 A 40 40 0 1 0 -40 0" /></defs>
      <g class="ring r1"><circle r="95" /><circle r="89" class="dash" /><circle r="70" /></g>
      <g class="ring r2"><text><textPath href="#g-rp">✦ 東 ✧ 南 ✦ 西 ✧ 北 ✦ 白 ✧ 發 ✦ 中 ✧ ᚠᚢᚦᚨᚱᚲ ✦ 一 ✧ 九 ✦ 星 ✧ 天 ✦ 運 ✧ 召 ✦ 喚 ✧</textPath></text></g>
      <g class="ring r3"><polygon points={`${hex[0]} ${hex[2]} ${hex[4]}`} /><polygon points={`${hex[1]} ${hex[3]} ${hex[5]}`} /><circle r="62" class="dash" /></g>
      <g class="ring r4"><text class="small"><textPath href="#g-rp2">◆ CHRONICLE ◆ SUMMON ◆ CHRONICLE ◆ SUMMON </textPath></text><circle r="30" /><circle r="12" /></g>
    </svg>
  );
}

/** アクション演出の獲得演出: 獲得した演出そのものを共通プレイヤーで再生 */
function FxReveal(p: { it: RevealItem }) {
  const fx = fxGet(p.it.fxId);
  const r = p.it.rarity;
  return (
    <div class={`mv mv-r-${r} afx-reveal`} style={rarityVars(r) as any}>
      <div class="afx-reveal-stage">{fx && (fx.category === 'stick' ? <div class="stick-stage"><StickView skin={fx.stick} class="drop" label={fx.name} /></div> : <ActionFxPlayer fx={fx} mode="preview" loop />)}</div>
      <div class="mv-plate">
        <div class="mv-stars">{'★'.repeat(STARS[r])}</div>
        <div class="mv-rar">{r}</div>
        <div class="mv-name">{p.it.name}</div>
        <div class="mv-sub">{p.it.sub}</div>
        {p.it.isNew ? <div class="mv-new">NEW</div> : <div class="mv-dup">所持済み → 演出P +{p.it.points}</div>}
      </div>
    </div>
  );
}

/** 管理者作成アニメーションの再生（開始・登場・結果前）。アイテムの登場ではレアリティと名前を重ねる */
function CustomStep(p: { anim: AnimDef; it: RevealItem | null; pt: string; onDone: () => void }) {
  const vol = (settings.value as any).volume ?? 0.6;
  const r = p.it?.rarity;
  return (
    <div class={`g-custom ${r ? `mv-r-${r}` : ''}`} style={r ? rarityVars(r) as any : undefined}>
      <AnimPlayer anim={p.anim} sound={vol > 0} volume={vol} maxMs={GACHA_ANIM_MAX} onDone={p.onDone} class="g-custom-stage" />
      {p.it && <div class="mv-plate">
        <div class="mv-stars">{'★'.repeat(STARS[p.it.rarity])}</div>
        <div class="mv-rar">{p.it.rarity}</div>
        <div class="mv-name">{p.it.name}</div>
        {p.it.sub && <div class="mv-sub">「{p.it.sub}」</div>}
        {p.it.isNew ? <div class="mv-new">NEW</div> : <div class="mv-dup">所持済み → {p.pt} +{p.it.points}</div>}
      </div>}
    </div>
  );
}

function Movie(p: { it: RevealItem; art: boolean; cat: any; pt: string; lite?: boolean }) {
  const ch = p.cat.characters.find((c: any) => c.id === p.it.charId) ?? { name: p.it.name, world: p.it.world };
  const def = CharacterMovieManager.get(p.it.charId, ch);
  const bg = CharacterMovieManager.bg(def);
  const r = p.it.rarity;
  return (
    <div class={`mv mv-r-${r} mv-cam-${def.cam}${p.lite ? ' mv-lite' : ''}`} style={{ '--cc': def.color, ...rarityVars(r) } as any}>
      <div class="mv-world" style={{ background: bg.bg }} />
      {bg.orb && <div class="mv-orb" style={{ left: `${bg.orb.x}%`, top: `${bg.orb.y}%`, width: `${bg.orb.s}vmin`, height: `${bg.orb.s}vmin`, background: bg.orb.c, boxShadow: `0 0 8vmin ${bg.orb.c}` }} />}
      <div class="mv-rays" />
      <div class="mv-aura" />
      <div class={`mv-chara m-${def.motion}`}>
        {p.art ? <img src={GachaAssetManager.url(p.it.charId)} alt={p.it.name} draggable={false} />
          : <div class="mv-fallback"><span>{p.it.attribute}</span></div>}
      </div>
      <div class="mv-plate">
        <div class="mv-stars">{'★'.repeat(STARS[r])}</div>
        <div class="mv-rar">{r}</div>
        <div class="mv-name">{p.it.name}</div>
        {p.it.sub && <div class="mv-sub">「{p.it.sub}」</div>}
        <div class="mv-meta">{p.it.world} ／ {p.it.attribute}</div>
        {p.it.isNew ? <div class="mv-new">NEW</div> : <div class="mv-dup">所持済み → {p.pt} +{p.it.points}</div>}
      </div>
      {!p.lite && <div class="mv-line"><Typewriter text={`「${def.line}」`} /></div>}
    </div>
  );
}

export function GachaController(props: { req: PullRequest; cat: any; onSettled?: (r: PullResponse) => void; onClose: () => void }) {
  // テスト抽選では保存前の設定（演出指定など）を優先して使う
  const p = useMemo(() => (props.req.test ? { ...props, cat: { ...props.cat, banners: [props.req.test, ...(props.cat?.banners ?? [])] } } : props), []);
  const quality = useMemo(resolveQuality, []);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [items, setItems] = useState<RevealItem[]>([]);
  const [art, setArt] = useState<Map<string, boolean>>(new Map());
  const [idx, setIdx] = useState(0);
  const [error, setError] = useState<{ msg: string; net: boolean } | null>(null);
  const [promoted, setPromoted] = useState(false);
  const [confirmOn, setConfirmOn] = useState(false);
  const [skipWait, setSkipWait] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fx = useRef<Particles | null>(null);
  const planRef = useRef<Plan | null>(null);
  const itemsRef = useRef<RevealItem[]>([]);
  const animsRef = useRef<Map<string, AnimDef>>(new Map());
  const hold = useRef(false);
  const timers = useRef<number[]>([]);
  const running = useRef(false);
  const steps = plan?.steps ?? PRE;
  // 重複時のポイント名（D-085: 専用交換ポイントのあるガチャはその名前）
  const bx = (p.cat?.bannerExchanges ?? []).find((x: any) => x.bannerId === p.req.bannerId);
  const ptOf = (it: RevealItem | undefined) => (it?.kind === 'actionfx' ? '演出P' : bx?.name ?? '交換P');
  const step = steps[Math.min(idx, steps.length - 1)];
  const resultIdx = () => (planRef.current ? planRef.current.steps.length - 1 : -1);

  const later = (ms: number, f: () => void) => { timers.current.push(window.setTimeout(f, ms)); };
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };

  const skipCtl = useMemo(() => new GachaSkipController(
    () => {
      if (!planRef.current) return;
      setIdx((i) => Math.min(i + 1, resultIdx()));
    },
    () => {
      clearTimers(); audio.stopAll(); fx.current?.clear();
      if (planRef.current) setIdx(resultIdx()); else setSkipWait(true);
    },
  ), []);

  // 抽選（サーバー確定）。演出はこの結果だけに従う
  const run = async () => {
    if (running.current) return;
    running.current = true;
    setError(null);
    try {
      const r = await GachaResultManager.execute(p.req);
      const its = GachaResultManager.toReveal(r.results, p.cat);
      const a = await GachaAssetManager.preload(its.filter((x) => x.charId).map((x) => x.charId), 3500);
      const ga = gachaAnims(p.cat, p.req.bannerId);
      const pl = buildPlan(its, p.req.key, { start: ga.start, result: ga.result, item: ga.item });
      animsRef.current = new Map(((p.cat?.animations ?? []) as AnimDef[]).map((a) => [a.id ?? '', a]));
      // 動画を含む演出は結果確定時点で先読みを始める（D-077）
      void preloadAnimVideos(pl.steps.filter((x) => x.k === 'custom').map((x) => animsRef.current.get((x as any).id)), 60000);
      itemsRef.current = its; planRef.current = pl;
      setArt(a); setItems(its); setRecovered(!!r.recovered); setPlan(pl);
      p.onSettled?.(r);
    } catch (e) {
      clearTimers(); audio.stopAll();
      setError({ msg: (e as Error).message, net: e instanceof NetworkLost });
    } finally { running.current = false; }
  };

  useEffect(() => {
    document.body.classList.add('gacha-open');
    try { if (canvas.current) fx.current = new Particles(canvas.current, quality); } catch { fx.current = null; }
    const onResize = () => fx.current?.resize();
    window.addEventListener('resize', onResize);
    // 開始・結果前の演出は抽選の通信と並行して先読み（D-077）
    { const ga = gachaAnims(p.cat, p.req.bannerId); void preloadAnimVideos([ga.start, ga.result], 60000); }
    void run();
    return () => {
      document.body.classList.remove('gacha-open');
      window.removeEventListener('resize', onResize);
      clearTimers(); audio.stopAll(); fx.current?.destroy(); fx.current = null;
    };
  }, []);

  // 結果到着: 待機中なら収束へ、スキップ要求済みなら結果へ
  useEffect(() => {
    if (!plan) return;
    if (skipCtl.isSkipped) { setSkipWait(false); setIdx(plan.steps.length - 1); return; }
    if (hold.current) { hold.current = false; setIdx(PRE.length); }
  }, [plan]);

  const nextStep = () => {
    if (!planRef.current && idx >= PRE.length - 1) { hold.current = true; return; }
    setIdx((i) => Math.min(i + 1, resultIdx() >= 0 ? resultIdx() : PRE.length - 1));
  };
  // ステップ開始時の演出（idx の変化時だけ実行＝二重再生しない）
  useEffect(() => {
    const pl = planRef.current, its = itemsRef.current, P = fx.current;
    const s = step;
    clearTimers();
    setConfirmOn(false);
    const top = pl?.top ?? 'N';
    const tfx = RARITY_FX[top];
    switch (s.k) {
      case 'intro': audio.startDrone(); break;
      case 'space': if (P) { P.starsOn = true; P.warp = 0.8; later(900, () => { if (P) P.warp = 0.05; }); } audio.whoosh(p.req.count); break;
      case 'circle': audio.circle(); break;
      case 'converge': {
        if (!pl) break;
        const ms = stepMs(s, pl, its, quality);
        setPromoted(!pl.promote);
        P?.converge(RARITY_FX[pl.shown].color, tfx.particles, RARITY_FX[pl.shown].rainbow, ms * 0.8);
        audio.rise(ms / 1000, top);
        if (pl.promote) later(ms * 0.55, () => { setPromoted(true); audio.promote(top); P?.burst(tfx.color, 60, tfx.rainbow, undefined, undefined, 0.6); });
        if (pl.confirm) later(ms * 0.72, () => setConfirmOn(true));
        break;
      }
      case 'transcend': audio.impact('LR'); audio.chime('LR'); P?.burst('#ffffff', 200, false, undefined, undefined, 1.6); break;
      case 'burst':
        audio.stopDrone(); audio.impact(top); audio.chime(top);
        if (P) { P.starsOn = false; P.burst(tfx.color, tfx.particles, tfx.rainbow); }
        break;
      case 'show':
      case 'flip': {
        const it = its[s.i]; const r = it.rarity;
        if (s.k === 'show') { skipCtl.guard(400); if (P) { P.clear(); P.starsOn = false; } }
        audio.flip(r); if (RANK[r] >= RANK.SR) audio.chime(r);
        if (RANK[r] >= RANK.SR) P?.burst(RARITY_FX[r].color, 50, RARITY_FX[r].rainbow, undefined, undefined, 0.7);
        break;
      }
      case 'movie': {
        const it = its[s.i]; const r = it.rarity;
        skipCtl.guard(600);
        if (it.kind === 'actionfx') { P?.clear(); if (P) P.starsOn = false; audio.impact(r); break; }
        const ch = p.cat.characters.find((c: any) => c.id === it.charId) ?? { name: it.name, world: it.world };
        const def = CharacterMovieManager.get(it.charId, ch);
        if (P) { P.clear(); P.starsOn = false; P.ambient(def.fx, def.color); P.burst(RARITY_FX[r].color, RARITY_FX[r].particles, RARITY_FX[r].rainbow); }
        audio.impact(r); audio.chime(r); audio.motif(def.motif ?? []);
        later(700, () => audio.voice(def.line, def.voice[0], def.voice[1]));
        break;
      }
      case 'custom': {
        skipCtl.guard(600);
        audio.stopDrone();
        if (P) { P.clear(); P.starsOn = false; }
        if (s.i !== undefined) audio.impact(its[s.i].rarity);
        break;
      }
      case 'result':
        audio.stopDrone();
        if (P) { P.clear(); P.starsOn = true; P.warp = 0; if (RANK[top] >= RANK.SSR) P.ambient('stars', tfx.color); }
        GachaResultManager.clear();
        break;
    }
    // 自動進行（管理者作成アニメーションは再生終了で進む＝動画の読み込み待ちで途中に切れない。安全のため上限あり）
    if (s.k === 'result') return;
    const ms = pl ? stepMs(s, pl, its, quality) : stepMs(s, { promote: false, confirm: null, hidden: null } as any, its, quality);
    if (ms <= 0 && s.k !== 'custom') return; // 立ち絵・登場ムービーはタップで次へ（D-086）
    later(s.k === 'custom' ? ms + 20000 : ms, nextStep);
  }, [idx, epoch]);

  const close = () => { clearTimers(); audio.stopAll(); p.onClose(); };

  const top = plan?.top ?? 'N';
  const gc = !plan || step.k === 'intro' || step.k === 'space' || step.k === 'circle' ? NEUTRAL : RARITY_FX[promoted ? top : plan.shown].color;
  const rainbow = plan && (promoted ? RARITY_FX[top].rainbow : RARITY_FX[plan.shown].rainbow);
  const ten = p.req.count === 10;
  const flipped = step.k === 'flip' || step.k === 'show' || step.k === 'movie' || (step.k === 'custom' && step.i !== undefined) ? (step as any).i + 1 : step.k === 'result' ? items.length : 0;
  const showCards = ten && step.k === 'flip';
  const cam = step.k === 'space' ? 'cam-dolly' : step.k === 'converge' ? (RANK[top] >= RANK.SSR && promoted ? 'cam-push cam-shake' : 'cam-push') : step.k === 'transcend' ? 'cam-transcend' : step.k === 'burst' && RANK[top] >= RANK.SR ? 'cam-shake' : '';
  const shownR: Rarity = plan ? (promoted ? top : plan.shown) : 'N';

  return (
    <div class={`gacha-ov q-${quality} st-${step.k}`} style={{ '--gc': gc, ...rarityVars(shownR) } as any} onClick={() => skipCtl.tap()} role="dialog" aria-label="募集演出">
      <div class={`g-cam ${cam}`}>
        <div class={`g-space ${step.k !== 'intro' ? 'on' : ''}`} />
        {plan && (step.k === 'converge' || step.k === 'burst' || step.k === 'transcend') && <div class={`g-glow ${rainbow ? 'rainbow' : ''}`} />}
        <canvas ref={canvas} class="g-canvas" />
        {(step.k === 'circle' || step.k === 'converge' || step.k === 'space') && (
          <div class={`g-circle ${step.k === 'converge' ? 'up' : ''} ${step.k === 'space' ? 'pre' : ''} ${rainbow ? 'rainbow' : ''}`}><MagicCircle /></div>
        )}
        {step.k === 'space' && <div class="g-meteors">{Array.from({ length: p.req.count }, (_, i) => <i style={{ '--i': i, '--n': p.req.count } as any} />)}</div>}
        {step.k === 'converge' && <div class={`g-orbs ${rainbow ? 'rainbow' : ''}`}>{Array.from({ length: p.req.count }, (_, i) => <i style={{ '--i': i, '--n': p.req.count } as any} />)}<b class="core" /></div>}
        {plan?.hidden === 'blackcat' && step.k === 'circle' && <div class="g-cat" aria-hidden="true">🐈‍⬛</div>}
        {plan?.hidden === 'starfall' && step.k === 'converge' && <><div class="g-starfall">{Array.from({ length: 24 }, (_, i) => <i style={{ '--i': i } as any} />)}</div><div class="g-hidden-text">✦ 星降りの奇跡 ✦</div></>}
        {step.k === 'transcend' && <div class={`g-transcend ${plan?.hidden === 'eclipse' ? 'eclipse' : ''}`}>
          <svg class="g-cracks" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M50 50 L12 8 M50 50 L88 14 M50 50 L95 62 M50 50 L70 96 M50 50 L22 90 M50 50 L4 55 M30 28 L18 34 M72 30 L84 40 M66 74 L80 78" /></svg>
          {plan?.hidden === 'eclipse' && <div class="g-eclipse" />}
          <div class="g-tr-text">{plan?.hidden === 'eclipse' ? '日蝕 ― 超越の刻 ―' : '― 超 越 ―'}</div>
        </div>}
        {step.k === 'burst' && <div class={`g-flash ${RARITY_FX[top].rainbow ? 'rainbow' : ''}`} />}
        {showCards && (
          <div class="g-cards">{items.map((it, i) => (
            <div class={`g-card r-${it.rarity} ${i < flipped ? 'open' : ''} ${i === flipped - 1 ? 'now' : ''}`} style={rarityVars(it.rarity) as any}>
              <div class="back"><span>✦</span></div>
              <div class="front">
                {it.kind === 'actionfx' ? <div class="fb fxi">{it.attribute}</div> : art.get(it.charId) ? <img src={GachaAssetManager.url(it.charId)} alt="" draggable={false} /> : <div class="fb">{it.attribute}</div>}
                <b class="cr">{it.rarity}</b>{it.isNew && <b class="cn">NEW</b>}
              </div>
            </div>
          ))}</div>
        )}
        {step.k === 'custom' && animsRef.current.get(step.id) && <CustomStep key={idx} anim={animsRef.current.get(step.id)!} it={step.i !== undefined ? items[step.i] : null} pt={ptOf(step.i !== undefined ? items[step.i] : undefined)} onDone={nextStep} />}
        {(step.k === 'movie' || step.k === 'show') && (items[step.i].kind === 'actionfx'
          ? <FxReveal key={idx} it={items[step.i]} />
          : <Movie key={idx} it={items[step.i]} art={!!art.get(items[step.i].charId)} cat={p.cat} pt={ptOf(items[step.i])} lite={step.k === 'show'} />)}
        {ten && flipped > 0 && step.k !== 'result' && <div class="g-count">{flipped} / {items.length}</div>}
        {(step.k === 'show' || step.k === 'movie') && <div class="g-tapnext">タップで次へ</div>}
      </div>
      {confirmOn && plan?.confirm && <div class={`g-confirm c-${plan.confirm}`}>{plan.confirm} 確定！</div>}
      {skipWait && <div class="g-wait">結果を受信中…</div>}
      {!plan && step.k === 'circle' && <div class="g-wait soft">召喚中…</div>}
      {step.k === 'result' && plan && (
        <div class="g-result" onClick={(e) => e.stopPropagation()}>
          <h2>{p.req.test ? '【テスト抽選】' : ''}募集結果{recovered ? '（前回の結果を復元）' : ''}</h2>
          <div class={`g-rlist n${items.length}`}>{items.map((it, i) => (
            <div class={`g-ritem r-${it.rarity}`} style={{ ...rarityVars(it.rarity), '--d': i } as any}>
              <div class="pic">{it.kind === 'actionfx' ? <div class="fb fxi">{it.attribute}</div> : art.get(it.charId) ? <img src={GachaAssetManager.url(it.charId)} alt="" draggable={false} /> : <div class="fb">{it.attribute}</div>}</div>
              <b class="cr">{it.rarity}</b>
              <div class="nm">{it.name}{it.sub && <small>「{it.sub}」</small>}</div>
              <div class="st">{it.isNew ? <span class="chip ok">NEW</span> : <span class="muted">{ptOf(it)} +{it.points}</span>}</div>
            </div>
          ))}</div>
          <p class="muted">最高レアリティ: <b style={{ color: RARITY_FX[top].color }}>{top}</b> ／ NEW {items.filter((x) => x.isNew).length}{items[0]?.kind === 'actionfx' ? '種' : '体'} ／ {ptOf(items[0])} +{items.reduce((a, x) => a + x.points, 0)}</p>
          <button class="btn primary" style={{ width: '100%' }} onClick={close}>閉じる</button>
        </div>
      )}
      {error && <div class="g-errwrap" onClick={(e) => e.stopPropagation()}>
        <div class="panel g-errbox">
          {error.net ? <>
            <h3>通信が切断されました</h3>
            <p>募集はサーバー側で保護されています。再接続すると確定済みの結果をそのまま表示します（再抽選や二重のCC消費はありません。サーバーに届いていなかった場合は、このとき1回だけ処理されます）。</p>
            <div class="row"><button class="btn primary" onClick={() => { audio.unlock(); hold.current = false; setEpoch((e) => e + 1); setIdx(0); void run(); }}>再接続して結果を表示</button><button class="btn" onClick={close}>あとで確認</button></div>
          </> : <>
            <h3>募集できませんでした</h3><p>{error.msg}</p><button class="btn" onClick={close}>閉じる</button>
          </>}
        </div>
      </div>}
      {p.req.test && <div class="g-testmark">テスト抽選（CC・所持品は変わりません）</div>}
      {step.k !== 'result' && !error && <button class="g-skip" onClick={(e) => { e.stopPropagation(); skipCtl.skipAll(); }}>スキップ ≫</button>}
    </div>
  );
}

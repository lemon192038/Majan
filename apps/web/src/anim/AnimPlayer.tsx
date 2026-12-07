import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { acquireVideoSrc, animVideoIds, preloadAnimVideos } from './videoCache';

/**
 * 管理者が作成したアニメーション（D-061）の共通プレイヤー。管理画面のプレビューとゲーム内の両方で使う。
 * 各レイヤーの見た目は時刻 t から純粋関数で計算するため、一時停止・再生位置変更（シーク）にそのまま対応できる。
 */
export interface AnimLayer {
  id: string; type: 'image' | 'text' | 'effect' | 'sound' | 'video'; name: string; asset: string | null; text: string; effect: string | null; color: string;
  start: number; end: number; fadeIn: number; fadeOut: number; x: number; y: number; w: number;
  scaleFrom: number; scaleTo: number; rotateFrom: number; rotateTo: number; opacity: number;
  move: string; dx: number; dy: number; ease: string; glow: string | null; glowSize: number; shake: number; volume: number; hidden: boolean;
  /** 動画のみ（ガチャ演出, D-073） */
  loop?: boolean;
}
export interface AnimDef {
  id?: string; name: string; dur: number; bgColor: string; bg: string | null; bgm: string | null; bgmVolume: number; shake: number; layers: AnimLayer[];
  logo?: string | null; main?: string | null; thumb?: string | null;
  kind?: 'gacha' | 'mahjong';
  /** 麻雀演出のアイテム設定（表示位置 D-075） */
  item?: { display?: 'full' | 'seat' } | null;
}
export const KIND_JA: Record<string, string> = { gacha: '🎰 ガチャ演出', mahjong: '🀄 麻雀演出' };
export const assetUrl = (id: string | null | undefined) => (id ? `/api/assets/${id}` : '');

const EASE: Record<string, (p: number) => number> = {
  linear: (p) => p,
  easeIn: (p) => p * p * p,
  easeOut: (p) => 1 - (1 - p) ** 3,
  easeInOut: (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2),
  back: (p) => { const c = 1.70158; return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2; },
  bounce: (p) => { const n = 7.5625, d = 2.75; if (p < 1 / d) return n * p * p; if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75; if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375; return n * (p -= 2.625 / d) * p + 0.984375; },
};

/** 時刻 t（ms）でのレイヤーの状態。表示範囲外なら null */
export function layerState(l: AnimLayer, t: number) {
  if (l.hidden || l.type === 'sound' || t < l.start || t > l.end) return null;
  const span = Math.max(1, l.end - l.start);
  const local = t - l.start;
  const p = (EASE[l.ease] ?? EASE.easeOut)(Math.min(1, local / span));
  let a = l.opacity;
  if (l.fadeIn > 0 && local < l.fadeIn) a *= local / l.fadeIn;
  if (l.fadeOut > 0 && l.end - t < l.fadeOut) a *= Math.max(0, (l.end - t) / l.fadeOut);
  let ox = 0, oy = 0, sm = 1;
  const mx = Math.abs(l.dx) || 60, my = Math.abs(l.dy) || 60;
  switch (l.move) {
    case 'left': ox = -mx * (1 - p); break;
    case 'right': ox = mx * (1 - p); break;
    case 'up': oy = my * (1 - p); break;
    case 'down': oy = -my * (1 - p); break;
    case 'zoomIn': sm = 0.2 + 0.8 * p; break;
    case 'zoomOut': sm = 2.2 - 1.2 * p; break;
    case 'custom': ox = l.dx * p; oy = l.dy * p; break;
  }
  if (l.shake > 0) { ox += Math.sin(t / 23) * l.shake * 0.1; oy += Math.cos(t / 29) * l.shake * 0.1; }
  const scale = (l.scaleFrom + (l.scaleTo - l.scaleFrom) * p) * sm;
  const rot = l.rotateFrom + (l.rotateTo - l.rotateFrom) * p;
  return { a: Math.max(0, Math.min(1, a)), x: l.x + ox, y: l.y + oy, scale, rot, p };
}

/** 再生待ちの判定に使う動画の状態（D-077） */
export interface VidState { v: HTMLVideoElement; busy: () => boolean }
/**
 * 動画素材（D-073）。プレイヤーの時刻 t に合わせて再生位置を同期（一時停止・シーク対応）。iOS は音付き自動再生を拒否する場合があるため、失敗時は消音で再生。
 * D-077: 先読み済みの Blob URL で再生し、映像が用意できるまでは非表示（黒画面を出さない）。出番の1.5秒前に消音で一瞬再生して準備（つなぎ目の引っかかり対策）。
 * 再生できる状態になるまでプレイヤー全体の時刻を止めてもらう（reg で通知）。
 */
function VideoLayer(p: { l: AnimLayer; t: number; playing: boolean; sound: boolean; volume: number; style: Record<string, string>; reg?: (id: string, s: VidState | null) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const lastSeek = useRef(0);
  /** play() の開始待ち（音付きは開始に時間がかかる。その間に毎フレーム play()/シークを繰り返すとカクつく） */
  const starting = useRef(false);
  const primed = useRef(false);
  const priming = useRef(false);
  const [shown, setShown] = useState(false);
  const { l } = p;
  const src = useMemo(() => acquireVideoSrc(l.asset ?? ''), [l.asset]);
  useEffect(() => () => src.release(), [src]);
  const muted = !p.sound || l.volume === 0;
  const active = !l.hidden && p.t >= l.start && p.t <= l.end;
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const vol = Math.max(0, Math.min(1, l.volume * p.volume));
    if (Math.abs(v.volume - vol) > 0.001) v.volume = vol;
    const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null;
    const local = Math.max(0, (p.t - l.start) / 1000);
    const target = d ? (l.loop ? local % d : Math.min(local, d)) : local;
    const live = active && p.playing;
    p.reg?.(l.id, live ? { v, busy: () => starting.current || priming.current } : null);
    if (!live) {
      // 出番の直前（1.5秒前）に消音で一瞬再生して、デコーダーと最初の映像を準備しておく
      if (p.playing && !l.hidden && !primed.current && p.t < l.start && p.t >= l.start - 1500) {
        primed.current = true; priming.current = true; v.muted = true;
        v.play().then(() => v.pause(), () => {}).finally(() => { try { v.currentTime = 0; } catch { /* 読込中 */ } v.muted = muted; priming.current = false; });
        return;
      }
      if (priming.current) return;
      if (!v.paused) v.pause();
      if (active && Math.abs(v.currentTime - target) > 0.05) { try { v.currentTime = target; } catch { /* メタデータ未読込 */ } }
      return;
    }
    // 再生中の位置合わせは大きくずれた時だけ（音付き再生は開始が遅れやすく、小さなずれで毎回シークすると音と映像がカクつく）。
    // 読み込み中はシークしない（さらに遅れるため）。直前のシークから1.5秒は様子を見る
    if (starting.current || priming.current) return;
    const now = performance.now();
    const diff = Math.abs(v.currentTime - target);
    const drift = d && l.loop ? Math.min(diff, d - diff) : diff; // 繰り返し再生の継ぎ目はずれとみなさない
    if (v.paused) { if (Math.abs(v.currentTime - target) > 0.25 && v.readyState >= 1) { try { v.currentTime = target; lastSeek.current = now; } catch { /* 読込中 */ } } }
    else if (drift > 1.2 && v.readyState >= 3 && !v.seeking && now - lastSeek.current > 1500) { try { v.currentTime = target; lastSeek.current = now; } catch { /* 読込中 */ } }
    if (v.paused && !(d && !l.loop && local >= d)) {
      starting.current = true;
      v.muted = muted;
      v.play().catch((e) => { if ((e as DOMException)?.name !== 'NotAllowedError') return; v.muted = true; return v.play().catch(() => {}); }).finally(() => { starting.current = false; });
    }
  }, [p.t, p.playing, active]);
  useEffect(() => () => { ref.current?.pause(); p.reg?.(l.id, null); }, []);
  const show = () => { if ((ref.current?.readyState ?? 0) >= 2) setShown(true); };
  return <video ref={ref} class="ap-layer ap-img ap-video" src={src.src} muted={muted} playsInline preload="auto" loop={!!l.loop} disablePictureInPicture
    onLoadedData={show} onSeeked={show} onPlaying={show} onCanPlay={show}
    style={{ ...p.style, width: `${l.w}%`, ...(shown ? {} : { opacity: '0' }) }} />;
}

function Layer(p: { l: AnimLayer; t: number; playing?: boolean; sound?: boolean; volume?: number; reg?: (id: string, s: VidState | null) => void }) {
  const { l } = p;
  const s = layerState(l, p.t);
  const style: Record<string, string> = {
    left: `${50 + (s?.x ?? l.x)}%`, top: `${50 + (s?.y ?? l.y)}%`,
    opacity: String(s?.a ?? 0), visibility: s ? 'visible' : 'hidden',
    transform: `translate(-50%, -50%) scale(${s?.scale ?? 1}) rotate(${s?.rot ?? 0}deg)`,
  };
  if (l.glow) style.filter = `drop-shadow(0 0 ${l.glowSize}px ${l.glow}) drop-shadow(0 0 ${Math.round(l.glowSize / 2)}px ${l.glow})`;
  if (l.type === 'video') return <VideoLayer l={l} t={p.t} playing={p.playing ?? true} sound={!!p.sound} volume={p.volume ?? 1} style={style} reg={p.reg} />;
  if (l.type === 'image') return <img class="ap-layer ap-img" src={assetUrl(l.asset)} alt="" draggable={false} style={{ ...style, width: `${l.w}%` }} />;
  if (l.type === 'text') return <div class="ap-layer ap-text" style={{ ...style, color: l.color, fontSize: `${l.w / 5}cqw` }}>{l.text}</div>;
  if (l.type === 'effect') return <div class={`ap-layer ap-fx fx-${l.effect}`} style={{ ...style, left: '50%', top: '50%', width: '100%', height: '100%', '--c': l.color, '--p': String(s?.p ?? 0) } as any} />;
  return null;
}

export interface PlayerControl { playing: boolean; seek?: { t: number; k: number } }
/**
 * プレイヤー本体。control を渡すと外部から再生/一時停止/シークを操作でき、onTime で現在時刻を通知する。
 * 渡さない場合は自動再生（loop 指定で繰り返し）。
 */
export function AnimPlayer(p: { anim: AnimDef; control?: PlayerControl; loop?: boolean; sound?: boolean; volume?: number; onTime?: (t: number) => void; onDone?: () => void; class?: string; maxMs?: number }) {
  const [t, setT] = useState(0);
  // D-077: 動画は再生前に先読みする（読み込み中は「読み込み中」表示。最大10秒で打ち切り、残りは通常配信）
  const hasVideo = useMemo(() => animVideoIds([p.anim]).length > 0, [p.anim]);
  const [loaded, setLoaded] = useState(!hasVideo);
  useEffect(() => { if (!hasVideo) { setLoaded(true); return; } let on = true; void preloadAnimVideos([p.anim]).then(() => on && setLoaded(true)); return () => { on = false; }; }, [p.anim]);
  /** 再生中の動画（まだ再生できない動画があれば全体の時刻を止めて同期を保つ。1本につき最大8秒） */
  const vids = useRef(new Map<string, VidState>());
  const stall = useRef(0);
  const reg = (id: string, st: VidState | null) => { if (st) vids.current.set(id, st); else vids.current.delete(id); };
  const ref = useRef({ t: 0, last: 0, raf: 0, played: new Set<string>(), bgm: null as HTMLAudioElement | null, audios: [] as HTMLAudioElement[] });
  const playing = (p.control ? p.control.playing : true) && loaded;
  const dur = Math.max(1, Math.min(p.anim.dur, p.maxMs ?? Infinity));

  const stopAudio = () => { const r = ref.current; r.bgm?.pause(); r.bgm = null; r.audios.forEach((a) => a.pause()); r.audios = []; };
  const sounds = (from: number, to: number) => {
    const r = ref.current;
    if (!p.sound) return;
    if (p.anim.bgm && from <= 0 && to >= 0 && !r.bgm) { const a = new Audio(assetUrl(p.anim.bgm)); a.volume = p.anim.bgmVolume * (p.volume ?? 1); void a.play().catch(() => {}); r.bgm = a; }
    for (const l of p.anim.layers) {
      if (l.type !== 'sound' || l.hidden || !l.asset || r.played.has(l.id)) continue;
      if (l.start >= from && l.start <= to) { r.played.add(l.id); const a = new Audio(assetUrl(l.asset)); a.volume = l.volume * (p.volume ?? 1); void a.play().catch(() => {}); r.audios.push(a); }
    }
  };
  // シーク
  useEffect(() => {
    if (!p.control?.seek) return;
    const r = ref.current;
    r.t = Math.max(0, Math.min(dur, p.control.seek.t));
    r.played = new Set(p.anim.layers.filter((l) => l.start < r.t).map((l) => l.id));
    stopAudio();
    setT(r.t); p.onTime?.(r.t);
  }, [p.control?.seek?.k]);
  // 再生ループ
  useEffect(() => {
    const r = ref.current;
    if (!playing) { stopAudio(); return; }
    if (r.t >= dur) { r.t = 0; r.played.clear(); }
    r.last = performance.now();
    const tick = (now: number) => {
      const waiting = [...vids.current.values()].some((x) => x.busy() || (x.v.readyState < 3 && !x.v.ended && !x.v.error));
      if (waiting && stall.current < 8000) { stall.current += now - r.last; r.last = now; r.raf = requestAnimationFrame(tick); return; }
      if (!waiting) stall.current = 0;
      const prev = r.t;
      r.t = Math.min(dur, r.t + (now - r.last));
      r.last = now;
      sounds(prev === 0 ? -1 : prev, r.t);
      setT(r.t); p.onTime?.(r.t);
      if (r.t >= dur) {
        if (p.loop) { r.t = 0; r.played.clear(); stopAudio(); r.raf = requestAnimationFrame(tick); return; }
        stopAudio(); p.onDone?.(); return;
      }
      r.raf = requestAnimationFrame(tick);
    };
    r.raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(r.raf);
  }, [playing, p.anim, p.loop]);
  useEffect(() => () => { cancelAnimationFrame(ref.current.raf); stopAudio(); }, []);

  const sh = p.anim.shake > 0 && t < Math.min(dur, 600) ? `translate(${Math.sin(t / 17) * p.anim.shake * 0.15}%, ${Math.cos(t / 21) * p.anim.shake * 0.15}%)` : undefined;
  return (
    <div class={`ap-stage ${p.class ?? ''}`} style={{ background: p.anim.bgColor }} role="img" aria-label={p.anim.name}>
      {!loaded && <div class="ap-loading" role="status">読み込み中…</div>}
      <div class="ap-cam" style={{ transform: sh }}>
        {p.anim.bg && <img class="ap-bg" src={assetUrl(p.anim.bg)} alt="" draggable={false} />}
        {loaded && p.anim.layers.map((l) => <Layer key={l.id} l={l} t={t} playing={playing} sound={p.sound} volume={p.volume} reg={reg} />)}
      </div>
    </div>
  );
}

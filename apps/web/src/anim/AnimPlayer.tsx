import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { acquireVideoSrc, preloadAnimVideos } from './videoCache';
import { audioCtx, audioReady, loadAudio, mixdown, schedule, type Cue } from './animAudio';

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
/** プレイヤーと動画レイヤーの共有状態 */
interface Shared { reg: (id: string, s: VidState | null) => void; pres: Map<string, boolean>; wa: boolean; own: Set<string> }
/**
 * 動画素材（D-073）。プレイヤーの時刻 t に合わせて再生位置を同期（一時停止・シーク対応）。
 * D-077: 先読み済みの Blob URL で再生し、映像が用意できるまでは非表示（黒画面を出さない）。出番の1.5秒前に消音で一瞬再生して準備。
 * D-079: 音は Web Audio 側で鳴らし動画は消音で再生（wa）。ずれは再生速度の微調整で吸収し、シークは大きくずれた時だけ。
 * 最初の映像が実際に表示されたら pres に記録（前の動画はそれまで最後のコマを表示し続ける＝つなぎ目で画面が途切れない）。
 */
function VideoLayer(p: { l: AnimLayer; t: number; playing: boolean; sound: boolean; volume: number; style: Record<string, string>; sh?: Shared }) {
  const ref = useRef<HTMLVideoElement>(null);
  const lastSeek = useRef(0);
  /** play() の開始待ち（その間に毎フレーム play()/シークを繰り返すとカクつく） */
  const starting = useRef(false);
  const primed = useRef(false);
  const priming = useRef(false);
  /** 再生開始直後に一度だけ位置を合わせる（開始の遅れ分） */
  const fix = useRef(false);
  const [shown, setShown] = useState(false);
  const { l } = p;
  const src = useMemo(() => acquireVideoSrc(l.asset ?? ''), [l.asset]);
  useEffect(() => () => src.release(), [src]);
  const own = !!p.sh && (!p.sh.wa || p.sh.own.has(l.id)); // 動画自身の音を使う（Web Audio が使えない・この動画の音声を読めなかった時）
  const muted = !own ? true : !p.sound || l.volume === 0;
  const active = !l.hidden && p.t >= l.start && p.t <= l.end;
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const vol = Math.max(0, Math.min(1, l.volume * p.volume));
    if (own && Math.abs(v.volume - vol) > 0.001) v.volume = vol;
    const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null;
    const local = Math.max(0, (p.t - l.start) / 1000);
    const target = d ? (l.loop ? local % d : Math.min(local, d)) : local;
    const live = active && p.playing;
    p.sh?.reg(l.id, live ? { v, busy: () => starting.current || priming.current } : null);
    if (!active) p.sh?.pres.set(l.id, false);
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
    if (starting.current || priming.current) return;
    const now = performance.now();
    if (fix.current && !v.paused) { fix.current = false; if (!own && Math.abs(v.currentTime - target) > 0.05 && !(d && !l.loop && local >= d)) { try { v.currentTime = Math.min(target + 0.02, d ?? target + 0.02); lastSeek.current = now; } catch { /* 読込中 */ } } }
    const ad = Math.abs(v.currentTime - target);
    const drift = d && l.loop ? Math.min(ad, d - ad) : ad; // 繰り返し再生の継ぎ目はずれとみなさない
    const ended = !!d && !l.loop && local >= d;
    if (v.paused) { if (ad > 0.1 && v.readyState >= 1) { try { v.currentTime = target; lastSeek.current = now; } catch { /* 読込中 */ } } }
    else if (drift > (own ? 1.2 : 0.15) && v.readyState >= 3 && !v.seeking && now - lastSeek.current > 1500) { try { v.currentTime = target; lastSeek.current = now; } catch { /* 読込中 */ } }
    if (v.paused && !ended) {
      starting.current = true;
      v.muted = muted;
      v.play().catch((e) => { if ((e as DOMException)?.name !== 'NotAllowedError') return; v.muted = true; return v.play().catch(() => {}); }).finally(() => { starting.current = false; fix.current = true; });
    }
  }, [p.t, p.playing, active]);
  useEffect(() => () => { ref.current?.pause(); p.sh?.reg(l.id, null); p.sh?.pres.set(l.id, false); }, []);
  const show = () => { if ((ref.current?.readyState ?? 0) >= 2) setShown(true); };
  const playingEv = () => {
    show();
    const v = ref.current as any;
    const mark = () => p.sh?.pres.set(l.id, true);
    if (v?.requestVideoFrameCallback) v.requestVideoFrameCallback(mark); else setTimeout(mark, 60);
  };
  return <video ref={ref} class="ap-layer ap-img ap-video" src={src.src} muted={muted} playsInline preload="auto" loop={!!l.loop} disablePictureInPicture
    onLoadedData={show} onSeeked={show} onPlaying={playingEv} onCanPlay={show}
    style={{ ...p.style, width: `${l.w}%`, ...(shown ? {} : { opacity: '0' }) }} />;
}

function Layer(p: { l: AnimLayer; t: number; playing?: boolean; sound?: boolean; volume?: number; sh?: Shared; hold?: boolean }) {
  const { l } = p;
  // hold=次の動画が映るまで最後のコマを表示し続ける
  const s = layerState(l, p.hold ? l.end : p.t);
  const style: Record<string, string> = {
    left: `${50 + (s?.x ?? l.x)}%`, top: `${50 + (s?.y ?? l.y)}%`,
    opacity: String(s?.a ?? 0), visibility: s ? 'visible' : 'hidden',
    transform: `translate(-50%, -50%) scale(${s?.scale ?? 1}) rotate(${s?.rot ?? 0}deg)`,
  };
  if (l.glow) style.filter = `drop-shadow(0 0 ${l.glowSize}px ${l.glow}) drop-shadow(0 0 ${Math.round(l.glowSize / 2)}px ${l.glow})`;
  if (l.type === 'video') return <VideoLayer l={l} t={p.t} playing={p.playing ?? true} sound={!!p.sound} volume={p.volume ?? 1} style={style} sh={p.sh} />;
  if (l.type === 'image') return <img class="ap-layer ap-img" src={assetUrl(l.asset)} alt="" draggable={false} style={{ ...style, width: `${l.w}%` }} />;
  if (l.type === 'text') return <div class="ap-layer ap-text" style={{ ...style, color: l.color, fontSize: `${l.w / 5}cqw` }}>{l.text}</div>;
  if (l.type === 'effect') return <div class={`ap-layer ap-fx fx-${l.effect}`} style={{ ...style, left: '50%', top: '50%', width: '100%', height: '100%', '--c': l.color, '--p': String(s?.p ?? 0) } as any} />;
  return null;
}

export interface PlayerControl { playing: boolean; seek?: { t: number; k: number } }
/** 読み込む素材（動画・音・画像） */
function assetsOf(a: AnimDef) {
  const vis = a.layers.filter((l) => !l.hidden && l.asset);
  return {
    videos: [...new Set(vis.filter((l) => l.type === 'video').map((l) => l.asset as string))],
    sounds: [...new Set([...vis.filter((l) => l.type === 'sound').map((l) => l.asset as string), ...(a.bgm ? [a.bgm] : [])])],
    images: [...new Set([...vis.filter((l) => l.type === 'image').map((l) => l.asset as string), ...(a.bg ? [a.bg] : [])])],
  };
}
/**
 * プレイヤー本体。control を渡すと外部から再生/一時停止/シークを操作でき、onTime で現在時刻を通知する。
 * 渡さない場合は自動再生（loop 指定で繰り返し）。
 * D-079: 再生前にすべての素材（動画・音・画像）を読み込む。音は Web Audio で正確な時刻に予約し、その時計をタイムラインの基準にする（音と映像がずれない）。
 */
export function AnimPlayer(p: { anim: AnimDef; control?: PlayerControl; loop?: boolean; sound?: boolean; volume?: number; onTime?: (t: number) => void; onDone?: () => void; class?: string; maxMs?: number }) {
  const [t, setT] = useState(0);
  const assets = useMemo(() => assetsOf(p.anim), [p.anim]);
  const akey = [...assets.videos, '|', ...assets.sounds, '|', ...assets.images].join(',');
  const bufs = useRef(new Map<string, AudioBuffer | null>());
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null);
  const [loaded, setLoaded] = useState(!assets.videos.length && !assets.sounds.length && !assets.images.length);
  useEffect(() => {
    let on = true;
    const total = assets.videos.length * 2 + assets.sounds.length + assets.images.length;
    if (!total) { setLoaded(true); return; }
    let done = 0;
    const tick = () => { done++; if (on) setProg({ done, total }); };
    setProg({ done: 0, total });
    const img = (id: string) => new Promise<void>((res) => { const i = new Image(); i.onload = () => { void (i.decode?.() ?? Promise.resolve()).catch(() => {}).finally(() => res()); }; i.onerror = () => res(); i.src = assetUrl(id); });
    const aud = async (id: string) => { bufs.current.set(id, await loadAudio(id)); };
    const all = Promise.all([
      ...assets.videos.map((id) => preloadAnimVideos([{ ...p.anim, layers: p.anim.layers.filter((l) => l.asset === id) }]).then(tick).then(() => aud(id)).then(tick)),
      ...assets.sounds.map((id) => aud(id).then(tick)),
      ...assets.images.map((id) => img(id).then(tick)),
    ]);
    // すべて読み込んでから再生（上限2分。超えたら読めた分で再生）
    void Promise.race([all, new Promise((r) => setTimeout(r, 120000))]).then(() => { if (on) { setLoaded(true); setProg(null); } });
    return () => { on = false; };
  }, [akey]);

  /** 再生中の動画（まだ再生できない動画があれば全体の時刻を止めて同期を保つ。1本につき最大8秒） */
  const vids = useRef(new Map<string, VidState>());
  const pres = useRef(new Map<string, boolean>());
  const stall = useRef(0);
  const reg = (id: string, st: VidState | null) => { if (st) vids.current.set(id, st); else vids.current.delete(id); };
  const ref = useRef({ t: 0, last: 0, raf: 0, played: new Set<string>(), bgm: null as HTMLAudioElement | null, audios: [] as HTMLAudioElement[], sched: null as null | { stop: () => void; at: number }, t0: 0 });
  const playing = (p.control ? p.control.playing : true) && loaded;
  const dur = Math.max(1, Math.min(p.anim.dur, p.maxMs ?? Infinity));
  /** Web Audio で鳴らすか（音あり・タップで有効化済み）。使えない時は従来どおり動画・音声要素で鳴らす */
  const wa = !!p.sound && (p.volume ?? 1) > 0 && audioReady();
  // 音声を読めなかった動画（形式非対応・音声なし）は、その動画自身の音で鳴らす
  const ownKey = loaded ? p.anim.layers.filter((l) => l.type === 'video' && l.asset && !bufs.current.get(l.asset)).map((l) => l.id).join(',') : '';
  const sh = useMemo<Shared>(() => ({ reg, pres: pres.current, wa, own: new Set(ownKey ? ownKey.split(',') : []) }), [wa, ownKey]);
  const vidLayers = p.anim.layers.filter((l) => l.type === 'video' && !l.hidden && l.asset);
  const info = !p.sound ? '' : !wa ? '音: 動画ごとに再生（画面をタップすると「まとめて再生」に切り替わります）' : `音: まとめて再生${vidLayers.length ? `（動画の音声 ${vidLayers.length - sh.own.size}/${vidLayers.length} 本を1本に結合${sh.own.size ? `・${sh.own.size}本は読めず動画の音で再生` : ''}）` : ''}`;

  const cues = (): Cue[] => {
    const out: Cue[] = [];
    const b = (id: string | null) => (id ? bufs.current.get(id) ?? null : null);
    for (const l of p.anim.layers) {
      if (l.hidden || !l.asset) continue;
      const buf = b(l.asset);
      if (!buf) continue;
      if (l.type === 'video') {
        // 動画の音声は動画の長さまで。次の動画（音声あり）が始まったらそちらへ引き継ぐ（重なりで二重に聞こえない）
        const next = p.anim.layers.filter((o) => o.type === 'video' && !o.hidden && o.asset && o.start > l.start && b(o.asset)).reduce((m, o) => Math.min(m, o.start), Infinity);
        out.push({ id: l.id, buf, start: l.start, end: Math.min(l.end, next, l.loop ? Infinity : l.start + buf.duration * 1000), vol: l.volume, loop: !!l.loop });
      }
      if (l.type === 'sound') out.push({ id: l.id, buf, start: l.start, end: l.start + buf.duration * 1000, vol: l.volume, loop: false });
    }
    const bg = b(p.anim.bgm);
    if (bg) out.push({ id: 'bgm', buf: bg, start: 0, end: Math.min(dur, bg.duration * 1000), vol: p.anim.bgmVolume, loop: false });
    return out;
  };
  const stopAudio = () => { const r = ref.current; r.bgm?.pause(); r.bgm = null; r.audios.forEach((a) => a.pause()); r.audios = []; r.sched?.stop(); r.sched = null; };
  /** 従来方式（Web Audio が使えない時） */
  const sounds = (from: number, to: number) => {
    const r = ref.current;
    if (!p.sound || wa) return;
    if (p.anim.bgm && from <= 0 && to >= 0 && !r.bgm) { const a = new Audio(assetUrl(p.anim.bgm)); a.volume = p.anim.bgmVolume * (p.volume ?? 1); void a.play().catch(() => {}); r.bgm = a; }
    for (const l of p.anim.layers) {
      if (l.type !== 'sound' || l.hidden || !l.asset || r.played.has(l.id)) continue;
      if (l.start >= from && l.start <= to) { r.played.add(l.id); const a = new Audio(assetUrl(l.asset)); a.volume = l.volume * (p.volume ?? 1); void a.play().catch(() => {}); r.audios.push(a); }
    }
  };
  /** 現在時刻から音を予約し、音の時計をタイムラインの基準にする */
  const mix = useRef<{ key: string; buf: AudioBuffer | null }>({ key: '', buf: null });
  const startClock = () => {
    const r = ref.current; r.sched?.stop(); r.sched = null; r.t0 = r.t;
    if (!wa) return;
    // 音は一度だけ1本にまとめ、その1本を動画と並行して流す（D-080）
    const key = `${akey}|${dur}|${p.anim.bgmVolume}|${p.anim.layers.map((l) => `${l.id}:${l.start}:${l.end}:${l.volume}:${l.hidden ? 1 : 0}:${l.loop ? 1 : 0}`).join(',')}`;
    if (mix.current.key !== key) mix.current = { key, buf: mixdown(cues(), dur) };
    const m = mix.current.buf;
    if (m) r.sched = schedule([{ id: 'mix', buf: m, start: 0, end: dur, vol: 1, loop: false }], r.t, p.volume ?? 1);
  };
  // シーク
  useEffect(() => {
    if (!p.control?.seek) return;
    const r = ref.current;
    r.t = Math.max(0, Math.min(dur, p.control.seek.t));
    r.played = new Set(p.anim.layers.filter((l) => l.start < r.t).map((l) => l.id));
    stopAudio();
    if (playing) { startClock(); r.last = performance.now(); }
    setT(r.t); p.onTime?.(r.t);
  }, [p.control?.seek?.k]);
  // 再生ループ
  useEffect(() => {
    const r = ref.current;
    if (!playing) { stopAudio(); return; }
    if (r.t >= dur) { r.t = 0; r.played.clear(); }
    r.last = performance.now();
    // 開始時は、映っているべき動画の最初の映像が出るまで（最大3秒）待ってから音と時計を動かす
    let stalled = true;
    const begin = performance.now();
    const tick = (now: number) => {
      if (!r.sched && stalled && wa && now - begin < 3000 && [...vids.current.entries()].some(([id, x]) => !x.v.error && !pres.current.get(id))) { r.last = now; r.raf = requestAnimationFrame(tick); return; }
      // 音をまとめて流している時は音を止めない（映像が追いつくまで前の動画の最後のコマを表示）。それ以外は映像の準備を待つ
      const waiting = !r.sched && [...vids.current.values()].some((x) => x.busy() || (x.v.readyState < 3 && !x.v.ended && !x.v.error));
      if (waiting && stall.current < 8000) {
        if (!stalled) { stalled = true; r.sched?.stop(); r.sched = null; }
        stall.current += now - r.last; r.last = now; r.raf = requestAnimationFrame(tick); return;
      }
      if (!waiting) stall.current = 0;
      if (stalled) { stalled = false; startClock(); }
      const prev = r.t;
      const c = audioCtx();
      // 実際に聞こえる位置（出力の遅れを差し引く）を基準にする
      if (r.sched && c && c.state === 'running') r.t = Math.min(dur, r.t0 + Math.max(0, c.currentTime - r.sched.at - ((c as any).outputLatency ?? 0) - (c.baseLatency ?? 0)) * 1000);
      else { r.t = Math.min(dur, r.t + (now - r.last)); if (r.sched) { r.sched.stop(); r.sched = null; } } // 音が中断された（着信等）時は画面の時計で続行
      r.last = now;
      sounds(prev === 0 ? -1 : prev, r.t);
      setT(r.t); p.onTime?.(r.t);
      if (r.t >= dur) {
        if (p.loop) { r.t = 0; r.played.clear(); stopAudio(); startClock(); r.raf = requestAnimationFrame(tick); return; }
        stopAudio(); p.onDone?.(); return;
      }
      r.raf = requestAnimationFrame(tick);
    };
    r.raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(r.raf); r.sched?.stop(); r.sched = null; };
  }, [playing, p.anim, p.loop, wa]);
  useEffect(() => () => { cancelAnimationFrame(ref.current.raf); stopAudio(); }, []);

  // つなぎ目: 次の動画（0.3秒以内に始まるものを含む）の映像がまだ出ていない間は、直前に終わった動画の最後のコマを表示し続ける
  // （動画と動画の間に数十ms の隙間があっても背景が一瞬見えない）
  const pending = p.anim.layers.some((l) => l.type === 'video' && !l.hidden && t >= l.start - 300 && t <= l.end && !pres.current.get(l.id));
  const holdOf = (l: AnimLayer) => pending && l.type === 'video' && !l.hidden && t > l.end && t <= l.end + 2000;
  const shk = p.anim.shake > 0 && t < Math.min(dur, 600) ? `translate(${Math.sin(t / 17) * p.anim.shake * 0.15}%, ${Math.cos(t / 21) * p.anim.shake * 0.15}%)` : undefined;
  return (
    <div class={`ap-stage ${p.class ?? ''}`} style={{ background: p.anim.bgColor }} role="img" aria-label={p.anim.name}>
      {p.control && loaded && info && <div class="ap-ainfo">{info}</div>}
      {!loaded && <div class="ap-loading" role="status">読み込み中…{prog && prog.total > 1 ? ` ${Math.floor((prog.done / prog.total) * 100)}%` : ''}</div>}
      <div class="ap-cam" style={{ transform: shk }}>
        {p.anim.bg && <img class="ap-bg" src={assetUrl(p.anim.bg)} alt="" draggable={false} />}
        {loaded && p.anim.layers.map((l) => <Layer key={l.id} l={l} t={t} playing={playing} sound={p.sound} volume={p.volume} sh={sh} hold={holdOf(l)} />)}
      </div>
    </div>
  );
}

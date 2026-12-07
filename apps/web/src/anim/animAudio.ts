import { blobOf } from './videoCache';

/**
 * アニメーションの音（BGM・効果音・動画の音声）を Web Audio でまとめて鳴らす（D-079）。
 * - 音は事前に読み込み・デコードし、タイムラインの時刻に合わせて正確な時刻で開始する（動画のつなぎ目で音が途切れない）。
 * - 動画そのものは消音で再生する（iPad で音付き動画の開始が遅れる問題を避ける）。
 * - iPad Safari は操作（タップ）の中でしか音を出せないため、最初のタップで AudioContext を有効化する。
 */
let ctx: AudioContext | null = null;
export function audioCtx(): AudioContext | null {
  if (ctx) return ctx;
  try { const C = window.AudioContext || (window as any).webkitAudioContext; ctx = C ? new C() : null; } catch { ctx = null; }
  return ctx;
}
/** 音を出せる状態か（タップで有効化済み） */
export const audioReady = () => !!ctx && ctx.state === 'running';
function unlock() {
  const c = audioCtx();
  if (!c) return;
  if (c.state !== 'running') void c.resume().catch(() => {});
  try { const b = c.createBuffer(1, 1, 22050); const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } catch { /* 無音 */ }
}
if (typeof window !== 'undefined') {
  const on = () => { unlock(); if (audioReady()) for (const e of ['pointerdown', 'touchend', 'click', 'keydown']) window.removeEventListener(e, on, true); };
  for (const e of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(e, on, true);
}

const buffers = new Map<string, Promise<AudioBuffer | null>>();
/** 素材の音声をデコード（動画は先読み済みの本体を使う）。音声が無い・非対応なら null */
export function loadAudio(id: string): Promise<AudioBuffer | null> {
  const hit = buffers.get(id);
  if (hit) return hit;
  const p = (async () => {
    const c = audioCtx();
    if (!c) return null;
    try {
      const b = await blobOf(id);
      const ab = b ? await b.arrayBuffer() : await (await fetch(`/api/assets/${id}`)).arrayBuffer();
      return await new Promise<AudioBuffer | null>((res) => {
        try { const r = c.decodeAudioData(ab, (x) => res(x), () => res(null)); if (r && typeof (r as Promise<AudioBuffer>).catch === 'function') (r as Promise<AudioBuffer>).catch(() => res(null)); } catch { res(null); }
      });
    } catch { return null; }
  })();
  buffers.set(id, p);
  if (buffers.size > 40) { const k = buffers.keys().next().value; if (k) buffers.delete(k); }
  return p;
}
/**
 * 全部の音を1本の音声にまとめる（D-080: 一度だけ作り、1つの音源として最初から最後まで流す＝つなぎ目で音が途切れない）。
 * 各音は開始時刻に配置し、end で打ち切る。音量は合成時に反映。
 */
export function mixdown(cues: Cue[], durMs: number): AudioBuffer | null {
  const c = audioCtx();
  if (!c || !cues.length) return null;
  const rate = c.sampleRate;
  const len = Math.max(1, Math.ceil((durMs / 1000) * rate));
  let out: AudioBuffer;
  try { out = c.createBuffer(2, len, rate); } catch { return null; }
  const L = out.getChannelData(0), R = out.getChannelData(1);
  for (const q of cues) {
    if (q.vol <= 0) continue;
    // 素材の標本化周波数が違う場合は最近傍で変換（短い効果音・動画音声には十分）
    const k = q.buf.sampleRate / rate;
    const s0 = Math.max(0, Math.round((q.start / 1000) * rate));
    const s1 = Math.min(len, Math.round((q.end / 1000) * rate));
    const a = q.buf.getChannelData(0), b = q.buf.numberOfChannels > 1 ? q.buf.getChannelData(1) : a;
    const n = a.length;
    for (let i = s0; i < s1; i++) {
      let j = Math.floor((i - s0) * k);
      if (j >= n) { if (!q.loop) break; j %= n; }
      L[i] += a[j] * q.vol; R[i] += b[j] * q.vol;
    }
  }
  return out;
}

/** 再生予定の音 */
export interface Cue { id: string; buf: AudioBuffer; start: number; end: number; vol: number; loop: boolean }
/** タイムライン時刻 t（ms）から各音を予約。返り値の stop で全停止 */
export function schedule(cues: Cue[], t: number, master: number): { stop: () => void; at: number } {
  const c = audioCtx()!;
  const at = c.currentTime + 0.05;
  const nodes: AudioBufferSourceNode[] = [];
  for (const q of cues) {
    if (q.end <= t || q.vol <= 0) continue;
    const delay = Math.max(0, q.start - t) / 1000;
    let offset = Math.max(0, t - q.start) / 1000;
    const len = (q.end - Math.max(q.start, t)) / 1000;
    if (q.loop) offset %= q.buf.duration; else if (offset >= q.buf.duration) continue;
    try {
      const s = c.createBufferSource(); s.buffer = q.buf; s.loop = q.loop;
      const g = c.createGain(); g.gain.value = Math.min(1, q.vol * master);
      s.connect(g); g.connect(c.destination);
      s.start(at + delay, offset, q.loop ? undefined : Math.max(0, Math.min(len, q.buf.duration - offset)));
      if (q.loop) s.stop(at + delay + len);
      nodes.push(s);
    } catch { /* 個別の失敗は無視 */ }
  }
  return { at, stop: () => nodes.forEach((s) => { try { s.stop(); } catch { /* 停止済み */ } }) };
}

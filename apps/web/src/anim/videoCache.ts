import type { AnimDef } from './AnimPlayer';

/**
 * 動画素材の先読み（D-077）。再生前に動画を端末のメモリへ読み込み（Blob URL）、
 * 再生中の通信待ち（冒頭の黒画面・次の動画でのフリーズ）を無くす。
 * 大きすぎる動画（ONE_MAX 超）は先読みせず通常の配信（部分取得）で再生する。
 * D-079: 全演出で「すべての動画を読み込んでから再生」する（上限2分）。
 */
const ONE_MAX = 64 * 1048576;
const CAP = 192 * 1048576;
interface Entry { p: Promise<void>; url: string | null; blob: Blob | null; size: number; used: number; refs: number }
const cache = new Map<string, Entry>();
const net = (id: string) => `/api/assets/${id}`;

function evict() {
  let total = [...cache.values()].reduce((s, e) => s + e.size, 0);
  const old = [...cache.entries()].filter(([, e]) => e.url && e.refs === 0).sort((a, b) => a[1].used - b[1].used);
  for (const [id, e] of old) {
    if (total <= CAP) break;
    URL.revokeObjectURL(e.url!); total -= e.size; cache.delete(id);
  }
}

/** 1本を先読み。失敗・大きすぎる場合は通常配信にフォールバック（エラーにしない） */
export function preloadVideo(id: string): Promise<void> {
  const hit = cache.get(id);
  if (hit) { hit.used = Date.now(); return hit.p; }
  const e: Entry = { p: Promise.resolve(), url: null, blob: null, size: 0, used: Date.now(), refs: 0 };
  e.p = (async () => {
    try {
      const ac = new AbortController();
      const r = await fetch(net(id), { signal: ac.signal });
      const len = Number(r.headers.get('content-length') ?? 0);
      if (!r.ok || len > ONE_MAX) { ac.abort(); return; }
      const b = await r.blob();
      if (b.size > ONE_MAX) return;
      e.url = URL.createObjectURL(b); e.blob = b; e.size = b.size;
      evict();
    } catch { /* 通常配信で再生 */ }
  })();
  cache.set(id, e);
  return e.p;
}

export const animVideoIds = (anims: (AnimDef | null | undefined)[]) =>
  [...new Set(anims.flatMap((a) => (a?.layers ?? []).filter((l) => l.type === 'video' && !l.hidden && l.asset).map((l) => l.asset as string)))];

/** アニメーション内の動画をすべて先読み（timeoutMs で打ち切り、残りは読み込みを続ける） */
export function preloadAnimVideos(anims: (AnimDef | null | undefined)[], timeoutMs = 120000): Promise<void> {
  const ids = animVideoIds(anims);
  if (!ids.length) return Promise.resolve();
  return Promise.race([Promise.all(ids.map(preloadVideo)).then(() => {}), new Promise<void>((r) => setTimeout(r, timeoutMs))]);
}

/** 先読み済みの動画本体（音声のデコードに使う） */
export async function blobOf(id: string): Promise<Blob | null> { const e = cache.get(id); if (!e) return null; await e.p; return e.blob; }

/** 再生に使う URL（先読み済みなら Blob URL）。使用中は破棄しない */
export function acquireVideoSrc(id: string): { src: string; release: () => void } {
  const e = cache.get(id);
  if (!e?.url) return { src: net(id), release: () => {} };
  e.refs++; e.used = Date.now();
  let done = false;
  return { src: e.url, release: () => { if (!done) { done = true; e.refs--; } } };
}

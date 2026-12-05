import { artUrl, hasArt } from '../components/ui';

/** 立ち絵の事前読み込み。失敗・タイムアウト時は代替演出（シルエット＋属性紋章）を使う */
const cache = new Map<string, Promise<boolean>>();

function load(url: string, timeoutMs: number): Promise<boolean> {
  const hit = cache.get(url);
  if (hit) return hit;
  const p = new Promise<boolean>((resolve) => {
    const img = new Image();
    const t = setTimeout(() => resolve(false), timeoutMs);
    img.onload = () => {
      clearTimeout(t);
      // decode() で描画時のカクつきを防ぐ（非対応ブラウザは onload で十分）
      (img.decode ? img.decode().catch(() => undefined) : Promise.resolve()).then(() => resolve(true));
    };
    img.onerror = () => { clearTimeout(t); resolve(false); };
    img.src = url;
  });
  cache.set(url, p);
  // 失敗はキャッシュしない（次回再試行）
  void p.then((ok) => { if (!ok) cache.delete(url); });
  return p;
}

export const GachaAssetManager = {
  /** キャラID → 読み込み成否 */
  async preload(charIds: string[], timeoutMs = 4000): Promise<Map<string, boolean>> {
    const ids = [...new Set(charIds)];
    const out = new Map<string, boolean>();
    await Promise.all(ids.map(async (id) => out.set(id, hasArt(id) ? await load(artUrl(id), timeoutMs) : false)));
    return out;
  },
  url: (id: string) => artUrl(id),
};

/**
 * 画面の拡大を防ぐ（D-082）。iPad Safari は viewport の user-scalable=no を無視するため、
 * ・CSS touch-action: manipulation（ダブルタップ拡大を無効化。タップ・連打・スクロールはそのまま）
 * ・Safari 独自のピンチ操作イベント（gesture*）と2本指の移動を打ち消す
 * ・viewport の maximum-scale=1（入力欄を触った時の自動拡大を防ぐ）
 * で拡大させない。
 */
if (typeof document !== 'undefined') {
  const stop = (e: Event) => { if (e.cancelable) e.preventDefault(); };
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, stop, { passive: false });
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || ((e as any).scale !== undefined && (e as any).scale !== 1)) stop(e); }, { passive: false });
  document.addEventListener('dblclick', stop, { passive: false });
}
export {};

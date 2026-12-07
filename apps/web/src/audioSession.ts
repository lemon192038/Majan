/**
 * 音声の再開管理（D-081）。iPad Safari では他のタブ・アプリが音を使うと Web Audio が中断（suspended / interrupted）され、
 * 自動では戻らない。すべての AudioContext をここに登録し、タップのたび・画面に戻った時に再開する。
 * Safari 17+ では音声セッションを「再生」にして、消音モードや他アプリの音に負けないようにする。
 */
const ctxs = new Set<AudioContext>();
const silent = (c: AudioContext) => { try { const b = c.createBuffer(1, 1, 22050); const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } catch { /* 無音 */ } };
function setSession() { try { const as = (navigator as any).audioSession; if (as && as.type !== 'playback') as.type = 'playback'; } catch { /* 非対応 */ } }
/** すべての音声を再開（タップの中で呼ぶと確実） */
export function resumeAudio() {
  setSession();
  for (const c of ctxs) {
    if (c.state === 'closed') { ctxs.delete(c); continue; }
    if (c.state !== 'running') { void c.resume().catch(() => {}); silent(c); }
  }
}
/** AudioContext を登録（中断されたら次の操作で再開する） */
export function registerAudio(c: AudioContext) {
  if (ctxs.has(c)) return c;
  ctxs.add(c);
  c.addEventListener?.('statechange', () => { if (c.state !== 'running' && c.state !== 'closed' && document.visibilityState === 'visible') void c.resume().catch(() => {}); });
  return c;
}
if (typeof window !== 'undefined') {
  for (const e of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(e, resumeAudio, true);
  const back = () => { if (document.visibilityState === 'visible') resumeAudio(); };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('pageshow', back);
  window.addEventListener('focus', back);
}

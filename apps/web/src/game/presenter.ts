import { settings } from '../api';

/**
 * 対局演出（表示専用）。サーバーで確定した公開イベントを順番に再生する。
 * 盤面の真の状態はサーバーの state。演出は「新しく来た捨て牌・副露を一瞬隠し、飛ばしてから表示する」だけで、
 * 対局の進行・結果には一切関与しない（演出が失敗・OFFでも盤面は常に正しい状態に収束する）。
 */
export type PresentEvent =
  | { i: number; t: 'draw'; seat: number; rinshan: boolean }
  | { i: number; t: 'discard'; seat: number; tile: number; riichi: boolean; tsumogiri: boolean; di: number }
  | { i: number; t: 'riichi'; seat: number }
  | { i: number; t: 'dora' }
  | { i: number; t: 'call'; seat: number; meld: { type: string; tiles: number[]; called?: number; from?: number }; mi: number };

/** 指示書のイベント名への対応（ログ・デバッグ用） */
export function eventName(e: PresentEvent): string {
  switch (e.t) {
    case 'draw': return 'PLAYER_DRAW';
    case 'discard': return e.tsumogiri ? 'PLAYER_TSUMOGIRI' : 'PLAYER_DISCARD';
    case 'riichi': return 'PLAYER_RIICHI';
    case 'dora': return 'DORA';
    case 'call': return ({ chi: 'PLAYER_CHI', pon: 'PLAYER_PON', minkan: 'PLAYER_DAIMINKAN', ankan: 'PLAYER_ANKAN', kakan: 'PLAYER_KAKAN' } as Record<string, string>)[e.meld.type] ?? 'PLAYER_CALL';
  }
}

export const CALL_WORD: Record<string, string> = { chi: 'チー', pon: 'ポン', minkan: 'カン', ankan: 'カン', kakan: 'カン' };

export function fxEnabled() {
  const s = settings.value;
  const anim = s.fxAnim && !s.reduceMotion;
  return { discard: anim && s.fxCpuDiscard, call: anim && s.fxCpuCall, riichi: anim && s.fxRiichi, anim };
}

/** 演出速度の倍率。滞留（イベントが溜まった）時はさらに短縮して必ず追いつく */
export function speedMul(backlog: number) {
  const base = { normal: 1, fast: 0.6, fastest: 0.3 }[settings.value.fxSpeed] ?? 1;
  return backlog > 2 ? base * 0.35 : backlog > 0 ? base * 0.7 : base;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function centerIn(el: Element, box: DOMRect) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top, w: r.width, h: r.height };
}

/**
 * 牌を src から dst へ飛ばす（dst の牌要素を複製して使用）。
 * 卓（felt）基準の座標で動かすため、回転した席でも正しい河へ向かう。
 */
export async function flyTile(felt: HTMLElement, src: Element | null, dst: HTMLElement, rot: number, mul: number, emphasize: boolean) {
  const box = felt.getBoundingClientRect();
  const to = centerIn(dst, box);
  const from = src ? centerIn(src, box) : { x: to.x, y: to.y, w: 0, h: 0 };
  const wrap = document.createElement('div');
  wrap.className = 'fly-tile';
  const clone = dst.cloneNode(true) as HTMLElement;
  clone.classList.remove('pending', 'land');
  wrap.appendChild(clone);
  // 回転した席の牌は、卓の向きに合わせて回転させる
  const zone = dst.closest('.zone') as HTMLElement | null;
  if (zone) { wrap.style.setProperty('--sx', zone.style.getPropertyValue('--sx')); wrap.style.setProperty('--sy', zone.style.getPropertyValue('--sy')); }
  felt.appendChild(wrap);
  const w = wrap.offsetWidth, h = wrap.offsetHeight;
  // 浮き上がる方向＝河の方向
  const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1;
  const lift = Math.max(6, (from.h || h) * 0.45);
  const lx = from.x + (dx / len) * lift, ly = from.y + (dy / len) * lift;
  const tf = (x: number, y: number, s: number) => `translate(${x - w / 2}px, ${y - h / 2}px) rotate(${rot}deg) scale(${s})`;
  const liftMs = 120 * mul, flyMs = 280 * mul, landMs = 130 * mul;
  const total = liftMs + flyMs + landMs;
  try {
    const a = wrap.animate([
      { transform: tf(from.x, from.y, 1), offset: 0, filter: 'none' },
      { transform: tf(lx, ly, 1.22), offset: liftMs / total, filter: emphasize ? 'drop-shadow(0 0 6px #ffe680) brightness(1.15)' : 'brightness(1.1)' },
      { transform: tf(to.x, to.y - 2, 1.08), offset: (liftMs + flyMs) / total, filter: 'none', easing: 'ease-out' },
      { transform: tf(to.x, to.y, 0.92), offset: (liftMs + flyMs + landMs * 0.5) / total },
      { transform: tf(to.x, to.y, 1), offset: 1 },
    ], { duration: total, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
    await Promise.race([a.finished, wait(total + 400)]);
  } catch { /* Web Animations 非対応は即時表示 */ }
  return () => wrap.remove();
}

/** 着地後の小さな弾み */
export function bounce(el: Element | null) {
  if (!el) return;
  el.classList.remove('land');
  void (el as HTMLElement).offsetWidth;
  el.classList.add('land');
  el.addEventListener('animationend', () => el.classList.remove('land'), { once: true });
}

export { wait };

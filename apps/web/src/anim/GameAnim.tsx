import { useEffect, useRef } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { settings } from '../api';
import { AnimPlayer, type AnimDef } from './AnimPlayer';

/**
 * 管理者作成アニメーション（麻雀演出アイテム, D-070）を対局中に全画面オーバーレイで1回再生する。
 * 最大時間（対局テンポ）で打ち切り、タップでも飛ばせる。
 */
export function GameAnim(p: { anim: AnimDef; maxMs: number; onDone: () => void }) {
  const done = useRef(false);
  const end = () => { if (!done.current) { done.current = true; p.onDone(); } };
  useEffect(() => { const t = setTimeout(end, Math.min(p.anim.dur, p.maxMs) + 300); return () => clearTimeout(t); }, []);
  const vol = settings.value.volume;
  // 卓（3D変形）の内側だと重なり順が崩れるため body 直下へ描画
  return createPortal(
    <div class="ga-overlay" onClick={end} role="presentation">
      <AnimPlayer anim={p.anim} sound={vol > 0} volume={vol} onDone={end} class="ga-stage" />
    </div>,
    document.body,
  );
}

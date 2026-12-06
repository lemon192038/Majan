import { useEffect, useRef } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { catalog, settings } from '../api';
import { AnimPlayer } from './AnimPlayer';
import { AUTO_MAX_MS, pickAuto, type AnimAction, type AutoAnim } from './auto';

/** 対局中に再生する管理者作成アニメーションを選ぶ（演出OFF・視差効果を減らす設定では再生しない） */
export function autoAnim(action: AnimAction, charId: string | null | undefined): AutoAnim | null {
  if (!settings.value.afxOn || settings.value.reduceMotion) return null;
  return pickAuto(catalog.value?.animations as AutoAnim[] | undefined, action, charId);
}

/** 全画面オーバーレイで1回再生。最大時間で打ち切り、タップで飛ばせる */
export function GameAnim(p: { anim: AutoAnim; action: AnimAction; onDone: () => void }) {
  const done = useRef(false);
  const end = () => { if (!done.current) { done.current = true; p.onDone(); } };
  useEffect(() => { const t = setTimeout(end, Math.min(p.anim.dur, AUTO_MAX_MS[p.action]) + 300); return () => clearTimeout(t); }, []);
  const vol = settings.value.volume;
  // 卓（3D変形）の内側だと重なり順が崩れるため body 直下へ描画
  return createPortal(
    <div class="ga-overlay" onClick={end} role="presentation">
      <AnimPlayer anim={p.anim} sound={vol > 0} volume={vol} onDone={end} class="ga-stage" />
    </div>,
    document.body,
  );
}

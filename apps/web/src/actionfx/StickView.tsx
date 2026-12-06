import type { StickSkin } from './data';
import { fxLight } from './data';

/** 供託棒（リーチ棒）のスキン描画。見た目だけで対局には影響しない */
export const STD_STICK: StickSkin = { pat: 'plain', body: ['#ffffff', '#f2f2f2'], mark: '#e0182b', anim: 'none' };

export function stickBg(k: StickSkin): string {
  const [a, b] = k.body;
  switch (k.pat) {
    case 'stripes': return `repeating-linear-gradient(90deg, ${a} 0 7%, ${b} 7% 14%)`;
    case 'dots': return `radial-gradient(circle, ${b} 0 26%, transparent 30%) 0 50% / 8% 100% repeat-x, ${a}`;
    case 'wood': return `repeating-linear-gradient(93deg, ${a} 0 2.5%, ${b} 3.5% 5%, ${a} 7%)`;
    case 'check': return `repeating-conic-gradient(${a} 0 25%, ${b} 0 50%) 0 0 / 6% 50%`;
    case 'marble': return `radial-gradient(ellipse at 22% 30%, ${b} 0 6%, transparent 22%), radial-gradient(ellipse at 68% 75%, ${b} 0 5%, transparent 20%), linear-gradient(100deg, ${a}, ${b}55 45%, ${a} 60%, ${b}55)`;
    case 'wave': return `repeating-radial-gradient(circle at 50% 140%, ${a} 0 3px, ${b} 3px 5px, ${a} 5px 7px)`;
    case 'circuit': return `linear-gradient(90deg, transparent 46%, ${b} 47% 53%, transparent 54%) 0 0 / 9% 100%, linear-gradient(0deg, transparent 42%, ${b}aa 44% 56%, transparent 58%), ${a}`;
    case 'gold': return `linear-gradient(180deg, ${a}, ${b} 40%, #ffffff 50%, ${b} 60%, ${a})`;
    case 'crystal': return `linear-gradient(115deg, ${a} 0 18%, #ffffffdd 21%, ${b} 28% 58%, #ffffffbb 61%, ${a} 70%, ${b})`;
    case 'flame': return `radial-gradient(ellipse at 30% 100%, ${a} 0 20%, transparent 50%), radial-gradient(ellipse at 75% 100%, ${a} 0 18%, transparent 48%), linear-gradient(0deg, ${b}, ${a})`;
    case 'galaxy': return `radial-gradient(circle at 15% 40%, #fff 0 1px, transparent 2px), radial-gradient(circle at 38% 70%, #fff 0 1px, transparent 2px), radial-gradient(circle at 62% 30%, #ffe680 0 1px, transparent 2px), radial-gradient(circle at 86% 60%, #fff 0 1px, transparent 2px), linear-gradient(90deg, ${a}, ${b} 50%, ${a})`;
    case 'scale': return `radial-gradient(circle at 50% 0, ${b} 0 36%, ${a} 40% 58%, transparent 62%) 0 0 / 7% 100%, ${a}`;
    case 'brick': return `linear-gradient(0deg, transparent 46%, ${b} 46% 54%, transparent 54%), linear-gradient(90deg, transparent 0 10.5%, ${b} 10.5% 12%, transparent 12%) 0 0 / 22% 50%, linear-gradient(90deg, transparent 0 21.5%, ${b} 21.5% 23%, transparent 23%) 0 100% / 22% 50% repeat-x, ${a}`;
    case 'bone': return `radial-gradient(circle at 4% 30%, ${a} 0 9%, transparent 10%), radial-gradient(circle at 4% 70%, ${a} 0 9%, transparent 10%), radial-gradient(circle at 96% 30%, ${a} 0 9%, transparent 10%), radial-gradient(circle at 96% 70%, ${a} 0 9%, transparent 10%), linear-gradient(180deg, ${b}, ${a} 30% 70%, ${b})`;
    case 'rainbow': return 'linear-gradient(90deg, #ff4a4a, #ffb84a, #fff04a, #4ad86a, #4a8aff, #a04aff)';
    default: return `linear-gradient(180deg, ${a}, ${b})`;
  }
}

/** 漢字1文字の記号（中・發・東など）は牌風の札で描く */
const KANJI = /^[\u4e00-\u9fff]$/;

export function StickView(p: { skin?: StickSkin | null; class?: string; label?: string }) {
  const k = p.skin && p.skin.body ? p.skin : STD_STICK;
  const anim = fxLight() ? 'none' : k.anim;
  return (
    <span class={`stick-skin pat-${k.pat} an-${anim} ${k.g ? 'has-g' : ''} ${p.class ?? ''}`} aria-label={p.label ?? 'リーチ棒'} role="img"
      style={{ background: stickBg(k), '--mk': k.mark, '--glow': k.glow ?? 'transparent' } as any}>
      {anim !== 'none' && <span class="sk-clip"><i class="sk-fx" /></span>}
      {k.deco && <i class={`sk-deco d-${k.deco}`} aria-hidden="true"><b>🪽</b><b>🪽</b></i>}
      <i class={`sk-mark ${k.g && KANJI.test(k.g) ? 'kanji' : ''}`}>{k.g ? <b>{k.g}</b> : null}</i>
    </span>
  );
}

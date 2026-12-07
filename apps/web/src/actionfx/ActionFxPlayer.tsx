import { Component, ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { catalog, refreshCatalogSoon, settings } from '../api';
import { AnimPlayer, type AnimDef } from '../anim/AnimPlayer';
import { GameAnim } from '../anim/GameAnim';
import { CharaArt } from '../components/ui';
import { GachaAudioManager as audio } from '../gacha/GachaAudioManager';
import { resolveQuality } from '../gacha/GachaController';
import { FxKind, Particles } from '../gacha/particles';
import { FX_WORD, FxDef, FxPart, fxLight } from './data';

/**
 * 麻雀アクション演出の共通プレイヤー。対局・図鑑プレビュー・ガチャ結果のすべてがこのコンポーネントで再生する。
 * レシピ（データ）を CSS/SVG 部品 + Canvas 粒子 + 合成音に変換するだけで、対局ロジックには関与しない。
 *
 * mode: seat = 対局中の鳴き（席の近くに小さく） / full = 和了（画面全体） / preview = 図鑑・ガチャ（枠内）
 */
export interface PlayerProps {
  fx: FxDef;
  mode: 'seat' | 'full' | 'preview';
  /** 席位置（seat モード） */
  pos?: string;
  /** 速度倍率（1=標準。小さいほど短い） */
  mul?: number;
  /** 再生時間の上限(ms)。対局テンポを守るため */
  maxMs?: number;
  name?: string;
  charId?: string;
  /** 指定時は表示文字を差し替え（例: カテゴリ名の代わりに演出名） */
  word?: string;
  loop?: boolean;
  sound?: boolean;
  onDone?: () => void;
}

const FX_KINDS = new Set(['petals', 'snow', 'sparks', 'embers', 'bubbles', 'leaves', 'feathers', 'stars', 'binary', 'gears', 'notes', 'rose', 'light', 'shadow', 'rainbow', 'wind', 'clock', 'cards', 'confetti', 'moon']);

export function playMs(fx: FxDef, mul = 1, maxMs = Infinity) { return Math.max(350, Math.min(fx.recipe.dur * mul, maxMs)); }

function Inner(p: PlayerProps) {
  const r = p.fx.recipe;
  const light = fxLight();
  const ms = playMs(p.fx, p.mul ?? 1, p.maxMs);
  const k = ms / r.dur; // 時間の縮尺（部品の開始遅延にも適用）
  const canvas = useRef<HTMLCanvasElement>(null);
  const done = useRef(false);
  const finish = () => { if (done.current) return; done.current = true; p.onDone?.(); };
  const parts = light ? r.parts.slice(0, 2) : r.parts;

  useEffect(() => {
    done.current = false;
    let P: Particles | null = null;
    const timers: number[] = [];
    try {
      if (!light && r.pt && canvas.current) {
        P = new Particles(canvas.current, p.mode === 'seat' ? 'low' : resolveQuality());
        const n = Math.round((r.pt.n ?? 60) * (p.mode === 'seat' ? 0.5 : 1));
        const c = r.pt.c ?? p.fx.color;
        if (r.pt.k === 'burst') timers.push(window.setTimeout(() => P?.burst(c, n, !!r.pt?.rainbow), 120 * k));
        else if (r.pt.k === 'converge') P.converge(c, n, !!r.pt.rainbow, ms * 0.6);
        else if (FX_KINDS.has(r.pt.k)) { P.ambient(r.pt.k as FxKind, c); timers.push(window.setTimeout(() => P?.burst(c, Math.round(n / 3), !!r.pt?.rainbow, undefined, undefined, 0.6), 200 * k)); }
      }
    } catch { P = null; }
    if (p.sound !== false) {
      try { audio.actionFx(r.sfx.k, r.sfx.notes ?? [], p.fx.rarity === 'UR' || p.fx.rarity === 'LR'); } catch { /* 無音で継続 */ }
      if (r.voice && !light && settings.value.voice > 0) timers.push(window.setTimeout(() => audio.voice(r.voice!, 1, 1.1), 150 * k));
    }
    if (!p.loop) timers.push(window.setTimeout(finish, ms));
    return () => { timers.forEach(clearTimeout); P?.destroy(); };
  }, [p.fx.id, p.loop]);

  const word = p.word ?? FX_WORD[p.fx.category];
  const bgStyle = r.bg.k === 'none' || !r.bg.c.length ? undefined
    : r.bg.k === 'radial' ? `radial-gradient(circle at 50% 50%, ${r.bg.c.join(', ')})`
    : r.bg.k === 'conic' ? `conic-gradient(from 0deg, ${r.bg.c.join(', ')})`
    : r.bg.k === 'stripes' ? `repeating-linear-gradient(115deg, ${r.bg.c[0]} 0 18px, ${r.bg.c[1] ?? 'transparent'} 18px 36px)`
    : r.bg.k === 'vignette' ? `radial-gradient(circle at 50% 50%, ${r.bg.c[1] ?? 'transparent'} 0%, ${r.bg.c[0]} 75%)`
    : `linear-gradient(160deg, ${r.bg.c.join(', ')})`;
  const cut = r.cut && !light && p.charId && p.mode !== 'seat';
  return (
    <div class={`afx afx-${p.mode} ${p.pos ? `pos-${p.pos}` : ''} r-${p.fx.rarity} ${light ? 'light' : ''} ${p.loop ? 'loop' : ''}`}
      style={{ '--d': `${ms}ms`, '--c': p.fx.color, '--wf': r.word.fill, '--ws': r.word.stroke, '--wg': r.word.glow } as any}
      onClick={(e) => { if (p.mode !== 'preview') { e.stopPropagation(); finish(); } }}
      role="status" aria-label={`${p.name ? p.name + ' ' : ''}${word}（${p.fx.name}）`} data-fx={p.fx.id}>
      <div class={`afx-cam ${!light && r.cam ? `cam-${r.cam}` : ''}`}>
        {bgStyle && <div class={`afx-bg ${r.bg.a ? `a-${r.bg.a}` : ''}`} style={{ background: bgStyle }} />}
        {parts.map((pt, i) => <Part key={i} pt={pt} k={k} />)}
        {!light && r.pt && <canvas ref={canvas} class="afx-canvas" />}
        {cut && <div class="afx-cut"><CharaArt id={p.charId!} class="afx-art" /></div>}
        <div class={`afx-word f-${r.word.f} m-${r.word.m}`}>{word}</div>
        {p.name && p.mode === 'full' && <div class="afx-name">{p.name}</div>}
      </div>
    </div>
  );
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** 再利用可能な演出部品 */
function Part(p: { pt: FxPart; k: number }) {
  const { pt } = p;
  const st = { '--pc': pt.c, '--pc2': pt.c2 ?? pt.c, '--at': `${Math.round((pt.at ?? 0) * p.k)}ms` } as any;
  const cls = `afx-part afx-${pt.p} ${pt.m ? `m-${pt.m}` : ''}`;
  const n = Math.max(1, Math.min(pt.n ?? 1, 24));
  switch (pt.p) {
    case 'rings': return <div class={cls} style={st}>{range(n).map((i) => <i style={{ '--i': i } as any} />)}</div>;
    case 'rays': return <div class={cls} style={st}>{range(12).map((i) => <i style={{ '--i': i } as any} />)}</div>;
    case 'glyph': return <div class={cls} style={st}><span>{pt.g ?? '✦'}</span></div>;
    case 'slash': case 'lightning': case 'meteor': case 'shards': case 'gear':
      return <div class={cls} style={st}>{range(n).map((i) => <i style={{ '--i': i, '--n': n } as any}>{pt.p === 'gear' ? '⚙' : null}</i>)}</div>;
    case 'circle': return (
      <div class={cls} style={st}>
        <svg viewBox="-100 -100 200 200" aria-hidden="true">
          <circle r="92" /><circle r="80" class="dash" /><polygon points="0,-80 69.3,40 -69.3,40" /><polygon points="0,80 69.3,-40 -69.3,-40" /><circle r="40" />
        </svg>
      </div>);
    case 'clock': return (
      <div class={cls} style={st}>
        <svg viewBox="-100 -100 200 200" aria-hidden="true">
          <circle r="90" />{range(12).map((i) => <line x1="0" y1="-82" x2="0" y2="-70" transform={`rotate(${i * 30})`} />)}
          <line class="hh" x1="0" y1="0" x2="0" y2="-45" /><line class="mh" x1="0" y1="0" x2="0" y2="-68" />
        </svg>
      </div>);
    case 'hexes': return <div class={cls} style={st}>{range(7).map((i) => <i style={{ '--i': i } as any} />)}</div>;
    case 'crack': return (
      <div class={cls} style={st}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M50 50 L14 10 M50 50 L86 16 M50 50 L94 60 M50 50 L68 94 M50 50 L24 88 M50 50 L6 52 M32 30 L20 36 M70 32 L82 40" /></svg>
      </div>);
    case 'wall': return (
      <div class={cls} style={st}>
        <svg viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden="true">
          <path class="wl" d="M0 100 V40 h16 v-10 h14 v10 h20 v-10 h14 v10 h20 v-10 h14 v10 h22 V18 h30 v22 h20 v-10 h14 v10 h20 v-10 h14 v10 h20 v-10 h14 v10 h24 V22 h30 v18 h18 v-10 h14 v10 h20 v-10 h14 v10 h16 V100 Z" />
          {range(9).map((i) => <line x1="0" y1={52 + i * 6} x2="400" y2={52 + i * 6} />)}
        </svg>
      </div>);
    case 'giant': return (
      <div class={cls} style={st}>
        <svg viewBox="0 0 200 160" aria-hidden="true">
          <path class="gb" d="M14 160 C18 118 34 98 60 90 C66 72 70 52 84 40 C88 22 100 14 112 16 C128 18 136 32 134 48 C146 58 150 76 146 90 C170 98 184 120 188 160 Z" />
          <path class="gc" d="M78 64 l10 6 M120 62 l-8 8 M70 104 l16 10 l-6 14 M138 108 l-12 12" />
          <ellipse class="ge" cx="96" cy="44" rx="6" ry="3.2" /><ellipse class="ge" cx="120" cy="44" rx="6" ry="3.2" />
        </svg>
      </div>);
    case 'smoke': return <div class={cls} style={st}>{range(Math.max(n, 6)).map((i) => <i style={{ '--i': i, '--n': Math.max(n, 6) } as any} />)}</div>;
    default: return <div class={cls} style={st} />;
  }
}

/** 演出の描画エラーは標準表示に影響させない（その場で終了扱い） */
class Safe extends Component<{ onError: () => void; children: ComponentChildren }, { err: boolean }> {
  override state = { err: false };
  override componentDidCatch() { this.setState({ err: true }); this.props.onError(); }
  override render() { return this.state.err ? null : this.props.children; }
}

export function ActionFxPlayer(p: PlayerProps) {
  const key = useMemo(() => Math.random(), [p.fx.id]);
  // 管理者作成の麻雀演出（D-070）: 軽量モードでも作成したアニメーションを再生する（所持アイテムそのものの見た目のため）。
  // カタログが古くアニメーションが無い場合は再取得し、届くまでの間だけ所属名の文字演出で代替
  const anim = p.fx.anim ? (catalog.value?.animations as AnimDef[] | undefined)?.find((a) => a.id === p.fx.anim) : undefined;
  if (p.fx.anim && !anim) refreshCatalogSoon();
  if (anim) return <Safe onError={() => p.onDone?.()}><AnimFx key={key} {...p} anim={anim} /></Safe>;
  return <Safe onError={() => p.onDone?.()}><Inner key={key} {...p} /></Safe>;
}

function AnimFx(p: PlayerProps & { anim: AnimDef }) {
  const vol = settings.value.volume;
  if (p.mode === 'preview') return <div class="afx-anim"><AnimPlayer anim={p.anim} loop={p.loop} sound={p.sound !== false && vol > 0} volume={vol} onDone={p.onDone} /></div>;
  return <GameAnim anim={p.anim} maxMs={p.maxMs ?? p.anim.dur} pos={p.pos} onDone={() => p.onDone?.()} />;
}

/** アイコン（図鑑・装備・ガチャ結果） */
export function FxIcon(p: { fx: FxDef; locked?: boolean; size?: number }) {
  const s = p.size ?? 56;
  return (
    <div class={`afx-icon r-${p.fx.rarity} ${p.locked ? 'locked' : ''}`} style={{ '--c': p.fx.color, width: `${s}px`, height: `${s}px`, fontSize: `${s * 0.5}px` } as any} aria-label={p.locked ? '未所持' : p.fx.name}>
      <span>{p.fx.icon}</span>{p.locked && <b class="lk">🔒</b>}
    </div>
  );
}

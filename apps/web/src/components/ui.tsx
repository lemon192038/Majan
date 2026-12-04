import { ComponentChildren } from 'preact';
import { TileId, kindOf, numOf, suitOf } from '@mc/engine';
import { charById, costumeById } from '../api';

const SUIT = ['m', 'p', 's', 'z'];
const SUIT_JA = ['萬', '筒', '索'];
const KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const HONOR = ['東', '南', '西', '北', '白', '發', '中'];

export function isRedTile(id: TileId, players = 4) { return id === 52 || id === 88 || (id === 16 && players === 4); }

/** 牌の描画。id = 物理牌ID（赤判定に使用）, kind 指定時は牌種のみ */
export function Tile(p: { id?: TileId; kind?: number; size?: 'sm' | 'xs'; back?: boolean; sel?: boolean; hint?: boolean; dim?: boolean; side?: boolean; tsumogiri?: boolean; aka?: boolean; players?: number }) {
  if (p.back) return <span class={`tile back ${p.size ?? ''}`} aria-label="伏せ牌" />;
  const k = p.kind ?? kindOf(p.id!);
  const s = suitOf(k);
  const red = p.id !== undefined && p.aka !== false && isRedTile(p.id, p.players);
  const cls = ['tile', SUIT[s], s === 3 ? `z${k - 26}` : '', p.size ?? '', red ? 'red' : '', p.sel ? 'sel' : '', p.hint ? 'hint' : '', p.dim ? 'dim' : '', p.side ? 'side' : '', p.tsumogiri ? 'tsumogiri' : ''].join(' ');
  const label = s === 3 ? HONOR[k - 27] : `${red ? '赤' : ''}${KANJI[numOf(k) - 1]}${SUIT_JA[s]}`;
  return (
    <span class={cls} aria-label={label}>
      {s === 3 ? <span class="n">{k === 31 ? '' : HONOR[k - 27]}</span> : <><span class="n">{KANJI[numOf(k) - 1]}</span><span class="s">{SUIT_JA[s]}</span></>}
    </span>
  );
}

export const tileName = (k: number) => (k >= 27 ? HONOR[k - 27] : `${KANJI[k % 9]}${SUIT_JA[Math.floor(k / 9)]}`);

const WORLD_BG: Record<string, string> = {
  '現代・学園': 'linear-gradient(160deg,#ff9ec4,#6a5cff)', 'ファンタジー': 'linear-gradient(160deg,#7de3b0,#2a5cb0)',
  '和風・神話': 'linear-gradient(160deg,#ff9e6a,#8a1f3a)', 'SF': 'linear-gradient(160deg,#6ae8ff,#2a2f8a)',
  'ゴシック': 'linear-gradient(160deg,#b08cff,#2a1030)', 'スチームパンク': 'linear-gradient(160deg,#e0b070,#5a3a1a)', 'その他': 'linear-gradient(160deg,#ffe08a,#5a4aa0)',
};
const RC: Record<string, string> = { N: '#9aa0aa', R: '#4cc36a', SR: '#4a90ff', SSR: '#b06bff', UR: '#f1c232', LR: '#fff' };

/** キャラクター表示（イラスト未作成のためプレースホルダー。差し替え可能） */
export function Chara(p: { id: string; costumeId?: string; w?: number; h?: number; locked?: boolean; showName?: boolean; class?: string; onClick?: () => void; children?: ComponentChildren }) {
  const c = charById(p.id);
  if (!c) return <div class="chara" style={{ width: p.w, height: p.h }} />;
  const cos = p.costumeId ? costumeById(p.costumeId) : null;
  const special = cos && cos.acquisition !== 'default';
  return (
    <div class={`chara ${c.rarity} ${p.locked ? 'locked' : ''} ${p.class ?? ''}`} onClick={p.onClick}
      style={{ width: p.w, height: p.h, '--rc': RC[c.rarity], '--bg': WORLD_BG[c.world] ?? WORLD_BG['その他'] } as any} role="img" aria-label={c.name}>
      <div class="face" style={{ fontSize: p.h ? Math.max(14, p.h * 0.32) : undefined }}>{c.name.slice(0, 1)}{special ? '✦' : ''}</div>
      {p.children}
      {p.showName !== false && <div class="nm"><span class={`rar ${c.rarity}`}>{c.rarity}</span> {c.name}{special ? `（${cos.name}）` : ''}</div>}
    </div>
  );
}

export function Modal(p: { onClose: () => void; children: ComponentChildren; title?: string }) {
  return (
    <div class="modal-bg" onClick={p.onClose}>
      <div class="modal" onClick={(e) => e.stopPropagation()} role="dialog">
        <div class="row"><h2 style={{ margin: 0, color: 'var(--gold2)' }}>{p.title}</h2><span class="spacer" /><button class="iconbtn" onClick={p.onClose} aria-label="閉じる">✕</button></div>
        <div style={{ marginTop: 10 }}>{p.children}</div>
      </div>
    </div>
  );
}

export function Seg<T extends string | number>(p: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div class="seg">{p.options.map(([v, l]) => <button class={v === p.value ? 'on' : ''} onClick={() => p.onChange(v)}>{l}</button>)}</div>;
}

export const pct = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${(x * 100).toFixed(1)}%`);
export const fmtDate = (t: number) => new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

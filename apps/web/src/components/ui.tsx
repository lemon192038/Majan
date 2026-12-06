import { ComponentChildren } from 'preact';
import { TileId, kindOf, numOf, suitOf } from '@mc/engine';
import { charById, costumeById } from '../api';

const SUIT = ['m', 'p', 's', 'z'];
const SUIT_JA = ['萬', '筒', '索'];
const KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const HONOR = ['東', '南', '西', '北', '白', '發', '中'];

export function isRedTile(id: TileId, players = 4) { return id === 52 || id === 88 || (id === 16 && players === 4); }

const COL: Record<string, string> = { b: '#1c5bb0', g: '#16804a', r: '#d01a2a' };
type Dot = [number, number, number, string];
const PIN: Dot[][] = [
  [],
  [],
  [[15, 11, 6, 'g'], [15, 29, 6, 'b']],
  [[7, 8, 5, 'b'], [15, 20, 5, 'r'], [23, 32, 5, 'g']],
  [[9, 11, 5, 'b'], [21, 11, 5, 'g'], [9, 29, 5, 'g'], [21, 29, 5, 'b']],
  [[8, 9, 4.6, 'b'], [22, 9, 4.6, 'g'], [15, 20, 4.6, 'r'], [8, 31, 4.6, 'g'], [22, 31, 4.6, 'b']],
  [[9, 7, 4.3, 'g'], [21, 7, 4.3, 'g'], [9, 21, 4.3, 'r'], [21, 21, 4.3, 'r'], [9, 33, 4.3, 'r'], [21, 33, 4.3, 'r']],
  [[6, 5, 3.6, 'g'], [15, 9, 3.6, 'g'], [24, 13, 3.6, 'g'], [9, 24, 3.8, 'r'], [21, 24, 3.8, 'r'], [9, 34, 3.8, 'r'], [21, 34, 3.8, 'r']],
  [6, 15.3, 24.6, 34].flatMap((y) => [[9, y, 4, 'b'], [21, y, 4, 'b']] as Dot[]),
  [7, 20, 33].flatMap((y, i) => [6, 15, 24].map((x) => [x, y, 4, ['b', 'r', 'g'][i]] as Dot)),
];
const SOU: Dot[][] = [
  [],
  [],
  [[15, 11, 14, 'g'], [15, 29, 14, 'b']],
  [[15, 10, 13, 'g'], [9, 29, 13, 'b'], [21, 29, 13, 'b']],
  [[9, 11, 13, 'g'], [21, 11, 13, 'b'], [9, 29, 13, 'b'], [21, 29, 13, 'g']],
  [[7, 11, 13, 'g'], [23, 11, 13, 'b'], [15, 20, 13, 'r'], [7, 29, 13, 'b'], [23, 29, 13, 'g']],
  [7, 15, 23].flatMap((x) => [[x, 11, 13, 'g'], [x, 29, 13, 'b']] as Dot[]),
  [[15, 7, 10, 'r'], ...[7, 15, 23].flatMap((x) => [[x, 20, 10, 'g'], [x, 33, 10, 'g']] as Dot[])],
  [5, 11.7, 18.3, 25].flatMap((x, i) => [[x, 11, 14, i % 2 ? 'b' : 'g'], [x, 29, 14, i % 2 ? 'g' : 'b']] as Dot[]),
  [7, 20, 33].flatMap((y) => [7, 15, 23].map((x) => [x, y, 10, x === 15 ? 'r' : y === 20 ? 'b' : 'g'] as Dot)),
];

/** 筒子・索子の絵柄（オリジナルの簡易デザイン） */
function Face(p: { suit: number; num: number; red: boolean }) {
  const c = (x: string) => (p.red ? COL.r : COL[x]);
  if (p.suit === 1) {
    if (p.num === 1) return (
      <svg class="face" viewBox="0 0 30 40" aria-hidden="true">
        <circle cx="15" cy="20" r="12" fill="none" stroke={COL.g} stroke-width="2.2" />
        {Array.from({ length: 12 }, (_, i) => <circle cx={15 + 9 * Math.cos((i * Math.PI) / 6)} cy={20 + 9 * Math.sin((i * Math.PI) / 6)} r="1.3" fill={COL.b} />)}
        <circle cx="15" cy="20" r="6.2" fill="none" stroke={COL.b} stroke-width="1.6" />
        <circle cx="15" cy="20" r="3.4" fill={COL.r} />
      </svg>
    );
    return (
      <svg class="face" viewBox="0 0 30 40" aria-hidden="true">
        {PIN[p.num].map(([x, y, r, k]) => <g><circle cx={x} cy={y} r={r} fill="#fff" stroke={c(k)} stroke-width={r * 0.34} /><circle cx={x} cy={y} r={r * 0.36} fill={c(k)} /></g>)}
      </svg>
    );
  }
  if (p.num === 1) return (
    <svg class="face" viewBox="0 0 30 40" aria-hidden="true">
      <path d="M9 30 Q4 36 7 39 M15 31 Q15 37 15 39 M21 30 Q26 36 23 39" stroke={COL.b} stroke-width="1.6" fill="none" />
      <ellipse cx="15" cy="23" rx="7.5" ry="9" fill={COL.g} />
      <path d="M10 22 Q15 30 20 22" stroke="#fff" stroke-width="1.2" fill="none" />
      <circle cx="15" cy="10" r="4.6" fill={COL.r} />
      <path d="M19 9 L24 10.5 L19 12 Z" fill="#e0a020" />
      <circle cx="16.4" cy="9" r="1" fill="#fff" />
    </svg>
  );
  return (
    <svg class="face" viewBox="0 0 30 40" aria-hidden="true">
      {SOU[p.num].map(([x, y, h, k]) => <g>
        <rect x={x - 2} y={y - h / 2} width="4" height={h} rx="1.8" fill={c(k)} />
        <rect x={x - 2.6} y={y - 0.6} width="5.2" height="1.2" rx="0.6" fill={c(k)} />
        <rect x={x - 0.4} y={y - h / 2 + 1.5} width="0.8" height={h - 3} fill="#fff" opacity=".55" />
      </g>)}
    </svg>
  );
}

/** 牌の描画。id = 物理牌ID（赤判定に使用）, kind 指定時は牌種のみ */
export function Tile(p: { id?: TileId; kind?: number; size?: 'sm' | 'xs'; back?: boolean; sel?: boolean; hint?: boolean; dim?: boolean; side?: boolean; tsumogiri?: boolean; aka?: boolean; players?: number; cls?: string; dk?: string }) {
  if (p.back) return <span class={`tile back ${p.size ?? ''} ${p.cls ?? ''}`} data-k={p.dk} aria-label="伏せ牌" />;
  const k = p.kind ?? kindOf(p.id!);
  const s = suitOf(k);
  const red = p.id !== undefined && p.aka !== false && isRedTile(p.id, p.players);
  const cls = ['tile', SUIT[s], s === 3 ? `z${k - 26}` : '', p.size ?? '', red ? 'red' : '', p.sel ? 'sel' : '', p.hint ? 'hint' : '', p.dim ? 'dim' : '', p.side ? 'side' : '', p.tsumogiri ? 'tsumogiri' : '', p.cls ?? ''].join(' ');
  const label = s === 3 ? HONOR[k - 27] : `${red ? '赤' : ''}${KANJI[numOf(k) - 1]}${SUIT_JA[s]}`;
  return (
    <span class={cls} aria-label={label} data-k={p.dk}>
      {s === 3 ? <span class="n">{k === 31 ? '' : HONOR[k - 27]}</span>
        : s === 0 ? <><span class="n">{KANJI[numOf(k) - 1]}</span><span class="s">{SUIT_JA[s]}</span></>
          : <Face suit={s} num={numOf(k)} red={red} />}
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

/** 立ち絵のあるキャラ（docs/assets/character_sheet.jpg から scripts/crop_characters.py で生成） */
const ART = new Set('rino misaki yui ren noa yuma amane mio philia lisette albert mireille celestia nox elsia asteria kohaku chiyo momiji hayate tamamo shion amaterasu airi no07 rei seraphim meru victoria pipi edgar luciela veronica evangeline lucien chronoa alicia michael nova iris'.split(' '));
/** 管理者作成キャラ（D-060）は素材URL（art/face）をカタログから使う */
export const hasArt = (id: string) => ART.has(id) || !!(charById(id) as any)?.art;
const BASE = (import.meta as any).env?.BASE_URL ?? '/';
export const artUrl = (id: string, face = false) => { const c = charById(id) as any; if (c?.art) return face ? (c.face ?? c.art) : c.art; return `${BASE}chars/${id}${face ? '_face' : ''}.webp`; };

/** 立ち絵が未作成のキャラ用の補完イラスト（世界観色のシルエット＋属性） */
function Silhouette(p: { id: string; face?: boolean }) {
  const c = charById(p.id);
  return (
    <svg class="silhouette" viewBox={p.face ? '20 6 60 60' : '0 0 100 300'} preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      <defs><linearGradient id={`sg-${p.id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95" /><stop offset="1" stop-color="#fff" stop-opacity=".55" /></linearGradient></defs>
      <g fill={`url(#sg-${p.id})`}>
        <path d="M50 8c-15 0-24 11-24 26 0 9 3 16 8 21l-3 14c-5 3-14 5-20 10-4 4-5 12-5 22l2 70c1 6 5 9 10 9l4 100h18l6-80 4 80h18l4-100c5 0 9-3 10-9l2-70c0-10-1-18-5-22-6-5-15-7-20-10l-3-14c5-5 8-12 8-21 0-15-9-26-24-26z" />
      </g>
      <text x="50" y={p.face ? 42 : 150} text-anchor="middle" font-size={p.face ? 16 : 26} font-weight="800" fill="rgba(60,40,120,.75)">{c?.attribute ?? ''}</text>
    </svg>
  );
}

/** 立ち絵のみ（枠なし）。カットイン・結果画面用 */
export function CharaArt(p: { id: string; class?: string }) {
  return hasArt(p.id) ? <img class={`chara-art ${p.class ?? ''}`} src={artUrl(p.id)} alt={charById(p.id)?.name ?? ''} draggable={false} />
    : <div class={`chara-art sil ${p.class ?? ''}`} style={{ background: WORLD_BG[charById(p.id)?.world ?? ''] ?? WORLD_BG['その他'] }}><Silhouette id={p.id} /></div>;
}

/** キャラクター表示。縦長の枠は立ち絵、正方形に近い枠は顔アイコン */
export function Chara(p: { id: string; costumeId?: string; w?: number; h?: number; locked?: boolean; showName?: boolean; class?: string; onClick?: () => void; children?: ComponentChildren }) {
  const c = charById(p.id);
  if (!c) return <div class="chara" style={{ width: p.w, height: p.h }} />;
  const cos = p.costumeId ? costumeById(p.costumeId) : null;
  const special = cos && cos.acquisition !== 'default';
  const face = !!(p.w && p.h && p.h / p.w < 1.5);
  return (
    <div class={`chara ${c.rarity} ${p.locked ? 'locked' : ''} ${face ? 'is-face' : 'is-full'} ${p.class ?? ''}`} onClick={p.onClick}
      style={{ width: p.w, height: p.h, '--rc': RC[c.rarity], '--bg': WORLD_BG[c.world] ?? WORLD_BG['その他'] } as any} role="img" aria-label={c.name}>
      {hasArt(c.id) ? <img class="art" src={artUrl(c.id, face)} alt="" loading="lazy" draggable={false} /> : <Silhouette id={c.id} face={face} />}
      {special && <div class="cos-mark" title={cos.name}>✦</div>}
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

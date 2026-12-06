/**
 * 麻雀アクション演出（ポン・チー・カン・ツモ・ロン・リーチ）と供託棒スキンのカタログ。完全な装飾アイテムで対局には一切影響しない。
 * 演出の見た目は「レシピ（データ）」で定義し、再生はクライアントの共通プレイヤーが行う。
 * 新しい演出はこの配列に1行追加するだけで、ガチャ・図鑑・装備・対局再生に反映される。
 */
import type { Rarity } from './catalog.js';

/** other＝その他（D-070: 役満・数え役満の和了時にツモ/ロン演出の代わりに再生。管理者作成の麻雀演出用） */
export type FxCategory = 'pon' | 'chi' | 'kan' | 'tsumo' | 'ron' | 'riichi' | 'stick' | 'other';
export const FX_CATEGORIES: FxCategory[] = ['pon', 'chi', 'kan', 'tsumo', 'ron', 'riichi', 'stick', 'other'];
export const FX_WORD: Record<FxCategory, string> = { pon: 'ポン', chi: 'チー', kan: 'カン', tsumo: 'ツモ', ron: 'ロン', riichi: 'リーチ', stick: '供託棒', other: 'その他' };
/** 管理者作成アニメーション（麻雀演出）の所属先に選べるカテゴリ */
export const ANIM_FX_CATEGORIES: FxCategory[] = ['pon', 'chi', 'kan', 'tsumo', 'ron', 'riichi', 'other'];

/** 供託棒（リーチ棒）のスキン。対局卓に置かれる棒の見た目だけを変える */
export type StickPattern = 'plain' | 'stripes' | 'dots' | 'wood' | 'check' | 'marble' | 'wave' | 'circuit' | 'gold' | 'crystal' | 'flame' | 'galaxy' | 'scale' | 'rainbow' | 'brick' | 'bone';
export const STICK_PATTERNS: StickPattern[] = ['plain', 'stripes', 'dots', 'wood', 'check', 'marble', 'wave', 'circuit', 'gold', 'crystal', 'flame', 'galaxy', 'scale', 'rainbow', 'brick', 'bone'];
export type StickAnim = 'none' | 'shine' | 'pulse' | 'flow' | 'sparkle' | 'flicker';
export const STICK_ANIMS: StickAnim[] = ['none', 'shine', 'pulse', 'flow', 'sparkle', 'flicker'];
export type StickDeco = 'wings' | 'bat';
export const STICK_DECOS: StickDeco[] = ['wings', 'bat'];
/** deco: 中央の記号の両脇に付ける飾り（翼） */
export interface StickSkin { pat: StickPattern; body: [string, string]; mark: string; g?: string; glow?: string; anim: StickAnim; deco?: StickDeco }

/** 再利用可能なアニメーション部品 */
export type PartKind = 'rings' | 'rays' | 'glyph' | 'slash' | 'pillar' | 'crack' | 'portal' | 'orb' | 'grid' | 'waves' | 'shards' | 'circle'
  | 'bands' | 'lightning' | 'meteor' | 'clock' | 'gear' | 'curtain' | 'iris' | 'eclipse' | 'flash' | 'mirror' | 'hexes' | 'pulse'
  /** 城塞テーマ（D-058）: 城壁のシルエット／オリジナルの岩の巨人の影／土煙・蒸気 */
  | 'wall' | 'giant' | 'smoke';
export interface FxPart { p: PartKind; c: string; c2?: string; g?: string; n?: number; at?: number; m?: 'pop' | 'sweep' | 'rise' | 'fall' | 'spin' | 'pulse' | 'orbit' }
export interface FxRecipe {
  /** 標準の演出時間(ms) */
  dur: number;
  bg: { k: 'none' | 'radial' | 'linear' | 'conic' | 'stripes' | 'vignette'; c: string[]; a?: 'pulse' | 'spin' | 'pan' | 'flicker' | 'zoom' };
  parts: FxPart[];
  /** 粒子（クライアント共通パーティクル） */
  pt?: { k: string; c?: string; n?: number; rainbow?: boolean };
  word: { f: 'brush' | 'serif' | 'gothic' | 'round' | 'mono' | 'italic'; fill: string; stroke: string; glow: string; m: 'slam' | 'drop' | 'zoom' | 'shake' | 'spin' | 'rise' | 'split' | 'type' | 'bounce' | 'stretch' | 'glitch' | 'flip' };
  cam?: 'shake' | 'zoom' | 'tilt' | 'roll' | 'quake' | 'dolly';
  sfx: { k: 'whoosh' | 'impact' | 'chime' | 'rise' | 'boom' | 'zap' | 'bell' | 'drum' | 'glass' | 'choir'; notes?: number[] };
  /** キャラクター立ち絵のカットイン */
  cut?: boolean;
  /** ボイス（端末の音声合成） */
  voice?: string;
}
export interface ActionFx {
  id: string; name: string; category: FxCategory; rarity: Rarity;
  /** アイコン（記号）とアイコン色 */
  icon: string; color: string;
  recipe: FxRecipe;
  acquisition: 'default' | 'gacha';
  version: string;
  /** category='stick' のみ: 供託棒の見た目 */
  stick?: StickSkin;
  /** 排出されるガチャのプール（未指定は恒常の 'actionfx'）。期間限定ガチャ専用の演出に使う */
  pool?: string;
  /** D-070: 管理者作成アニメーション（麻雀演出）の ID。指定時はレシピの代わりにこのアニメーションを再生 */
  anim?: string;
}

const DUR: Record<Rarity, number> = { N: 900, R: 1050, SR: 1250, SSR: 1500, UR: 1800, LR: 2300 };
const V = '1.0.0';
const F = (category: FxCategory, slug: string, name: string, rarity: Rarity, icon: string, color: string, r: Omit<FxRecipe, 'dur'> & { dur?: number }): ActionFx => ({
  id: `fx_${category}_${slug}`, name, category, rarity, icon, color, acquisition: 'gacha', version: V,
  recipe: { ...r, dur: r.dur ?? DUR[rarity] + (category === 'tsumo' || category === 'ron' ? 700 : 0), cut: r.cut ?? (rarity === 'SSR' || rarity === 'UR' || rarity === 'LR') },
});
type W = FxRecipe['word'];
const w = (f: W['f'], fill: string, stroke: string, glow: string, m: W['m']): W => ({ f, fill, stroke, glow, m });

/** 標準演出（初期装備・フォールバック） */
/** 演出の重複判定に使う構成シグネチャ（色以外の要素） */
export const fxSignature = (f: { category: string; recipe: FxRecipe; stick?: StickSkin; anim?: string }) => f.anim ? JSON.stringify(['anim', f.anim]) : f.category === 'stick'
  ? JSON.stringify(['stick', f.stick?.pat, f.stick?.g ?? '', f.stick?.anim, ...(f.stick?.deco ? [f.stick.deco] : [])])
  : JSON.stringify([f.recipe.parts.map((p) => [p.p, p.g ?? '', p.m ?? '']), f.recipe.pt?.k ?? '', f.recipe.word.m, f.recipe.word.f, f.recipe.bg.k]);

/** 供託棒スキン（置いたときの効果音のみの短いレシピを持つ） */
const STICK_RECIPE: FxRecipe = { dur: 600, bg: { k: 'none', c: [] }, parts: [], word: w('gothic', '#ffffff', '#1a1240', '#ffffff', 'drop'), sfx: { k: 'chime', notes: [12] } };
const S = (slug: string, name: string, rarity: Rarity, icon: string, color: string, stick: StickSkin): ActionFx => ({
  id: `fx_stick_${slug}`, name, category: 'stick', rarity, icon, color, acquisition: 'gacha', version: V, recipe: STICK_RECIPE, stick,
});

const STD = (category: FxCategory): ActionFx => category === 'stick' ? {
  id: 'fx_stick_std', name: '標準', category, rarity: 'N', icon: '▬', color: '#ffffff', acquisition: 'default', version: V, recipe: STICK_RECIPE,
  stick: { pat: 'plain', body: ['#ffffff', '#f2f2f2'], mark: '#e0182b', anim: 'none' },
} : ({
  id: `fx_${category}_std`, name: '標準', category, rarity: 'N', icon: category === 'other' ? '✦' : FX_WORD[category][0], color: '#8ab0ff', acquisition: 'default', version: V,
  recipe: {
    dur: category === 'tsumo' || category === 'ron' ? 1600 : 800,
    bg: { k: 'none', c: [] },
    parts: category === 'tsumo' || category === 'ron' ? [{ p: 'rays', c: category === 'ron' ? '#ff6a6a' : '#6ad0ff' }, { p: 'bands', c: '#ffffff' }] : category === 'riichi' ? [{ p: 'bands', c: '#ffffff' }] : [],
    word: w('gothic', '#ffffff', '#1a1240', category === 'ron' ? '#ff4060' : '#60c0ff', 'slam'),
    sfx: { k: category === 'tsumo' || category === 'ron' ? 'impact' : 'whoosh' },
    cut: category === 'tsumo' || category === 'ron',
  },
});

export const ACTION_FX: ActionFx[] = [
  ...FX_CATEGORIES.map(STD),

  // ===================== ポン =====================
  F('pon', 'flame', '炎', 'N', '🔥', '#ff6a2a', { bg: { k: 'radial', c: ['#ff7a2a55', 'transparent'] }, parts: [{ p: 'pulse', c: '#ff7a2a' }], pt: { k: 'embers', n: 40 }, word: w('brush', '#ffe0a0', '#7a1a00', '#ff6a00', 'slam'), sfx: { k: 'boom' } }),
  F('pon', 'ice', '氷', 'N', '❄', '#8adfff', { bg: { k: 'radial', c: ['#bff0ff55', 'transparent'] }, parts: [{ p: 'shards', c: '#dff6ff', n: 8 }], pt: { k: 'snow', n: 30 }, word: w('serif', '#eaffff', '#1a5a8a', '#8adfff', 'drop'), sfx: { k: 'glass' } }),
  F('pon', 'thunder', '雷', 'R', '⚡', '#ffe14a', { bg: { k: 'linear', c: ['#1a1a40', '#3a3a8a'], a: 'flicker' }, parts: [{ p: 'lightning', c: '#fff6a0', n: 2 }, { p: 'flash', c: '#ffffff', at: 120 }], word: w('gothic', '#fff6a0', '#3a2a00', '#ffe14a', 'shake'), cam: 'shake', sfx: { k: 'zap' } }),
  F('pon', 'sakura', '桜', 'N', '🌸', '#ffb7d0', { bg: { k: 'radial', c: ['#ffd6e655', 'transparent'] }, parts: [{ p: 'glyph', c: '#ffb7d0', g: '🌸', m: 'spin' }], pt: { k: 'petals', n: 45 }, word: w('round', '#fff0f6', '#a03060', '#ff8ab8', 'bounce'), sfx: { k: 'chime', notes: [7, 12] } }),
  F('pon', 'hanabi', '花火', 'R', '🎆', '#ff7ad9', { bg: { k: 'radial', c: ['#0a0a2acc', '#000000aa'] }, parts: [{ p: 'rings', c: '#ff7ad9', n: 3 }, { p: 'rings', c: '#ffe66b', n: 2, at: 250 }], pt: { k: 'burst', n: 120, rainbow: true }, word: w('round', '#ffffff', '#5a0a4a', '#ff7ad9', 'zoom'), sfx: { k: 'boom', notes: [0, 4, 7] } }),
  F('pon', 'cosmos', '宇宙', 'SSR', '🪐', '#9a7bff', { bg: { k: 'radial', c: ['#2a1a6aee', '#000000ee'], a: 'zoom' }, parts: [{ p: 'portal', c: '#9a7bff', c2: '#53e0ff' }, { p: 'orb', c: '#ffd0ff', at: 300 }], pt: { k: 'stars', n: 80 }, word: w('serif', '#ffffff', '#20104a', '#b08aff', 'zoom'), cam: 'dolly', sfx: { k: 'rise', notes: [0, 7, 12, 19] } }),
  F('pon', 'clock', '時計', 'SR', '🕰', '#e8c890', { bg: { k: 'radial', c: ['#3a2a1acc', '#00000088'] }, parts: [{ p: 'clock', c: '#e8c890' }], pt: { k: 'clock', n: 20 }, word: w('serif', '#fff2d0', '#4a3010', '#e8c890', 'flip'), sfx: { k: 'bell', notes: [0, 12] } }),
  F('pon', 'jewel', '宝石', 'SR', '💎', '#53e0ff', { bg: { k: 'conic', c: ['#53e0ff33', '#ff7ad933', '#ffe66b33', '#53e0ff33'], a: 'spin' }, parts: [{ p: 'hexes', c: '#bff6ff' }, { p: 'glyph', c: '#53e0ff', g: '💎', m: 'pop' }], pt: { k: 'light', c: '#bff6ff', n: 50 }, word: w('serif', '#e8fbff', '#0a3a5a', '#53e0ff', 'zoom'), sfx: { k: 'glass', notes: [12, 16, 19] } }),
  F('pon', 'magic', '魔法陣', 'R', '✡', '#b46bff', { bg: { k: 'radial', c: ['#3a1a6a99', 'transparent'] }, parts: [{ p: 'circle', c: '#c89bff' }], pt: { k: 'converge', c: '#c89bff', n: 60 }, word: w('serif', '#f0e0ff', '#2a0a4a', '#b46bff', 'rise'), sfx: { k: 'chime', notes: [0, 3, 7] } }),
  F('pon', 'dragon', '竜', 'UR', '🐉', '#3ad08a', { bg: { k: 'linear', c: ['#062a1aee', '#0a4a2aee'], a: 'pan' }, parts: [{ p: 'glyph', c: '#3ad08a', g: '🐉', m: 'sweep' }, { p: 'bands', c: '#a0ffd0', at: 200 }, { p: 'rays', c: '#3ad08a', at: 500 }], pt: { k: 'embers', c: '#a0ffd0', n: 90 }, word: w('brush', '#eafff2', '#043a1a', '#3ad08a', 'slam'), cam: 'quake', sfx: { k: 'boom', notes: [-12, 0, 7] }, voice: '竜の咆哮を聞け、ポン！' }),
  F('pon', 'angel', '天使', 'SSR', '👼', '#fff2b0', { bg: { k: 'radial', c: ['#fffbe0cc', '#ffe6a055'] }, parts: [{ p: 'pillar', c: '#fff8d0' }, { p: 'glyph', c: '#fff2b0', g: '🪽', m: 'rise' }], pt: { k: 'feathers', n: 60 }, word: w('serif', '#ffffff', '#8a6a20', '#ffe680', 'rise'), sfx: { k: 'choir', notes: [0, 4, 7, 12] } }),
  F('pon', 'devil', '悪魔', 'SSR', '😈', '#b0204a', { bg: { k: 'vignette', c: ['#1a000aee', '#5a0a2a'], a: 'pulse' }, parts: [{ p: 'eclipse', c: '#ff2a5a' }, { p: 'glyph', c: '#b0204a', g: '😈', m: 'pulse', at: 200 }], pt: { k: 'shadow', n: 70 }, word: w('gothic', '#ffd0dc', '#2a0008', '#ff2a5a', 'glitch'), cam: 'shake', sfx: { k: 'drum', notes: [-12, -11] } }),
  F('pon', 'machine', '機械', 'R', '⚙', '#c0c8d8', { bg: { k: 'stripes', c: ['#2a2f3acc', '#3a4050cc'], a: 'pan' }, parts: [{ p: 'gear', c: '#c0c8d8', n: 3 }], pt: { k: 'sparks', c: '#ffd060', n: 40 }, word: w('mono', '#e8eef8', '#20242c', '#8aa0c0', 'stretch'), sfx: { k: 'impact' } }),
  F('pon', 'wafu', '和風', 'N', '⛩', '#d8343a', { bg: { k: 'linear', c: ['#d8343a33', 'transparent'] }, parts: [{ p: 'curtain', c: '#d8343a', c2: '#f5e6c8' }], word: w('brush', '#1a1a1a', '#f5e6c8', '#d8343a', 'slam'), sfx: { k: 'drum' } }),
  F('pon', 'starry', '星空', 'SR', '✨', '#cfe0ff', { bg: { k: 'linear', c: ['#05061acc', '#141a4acc'] }, parts: [{ p: 'meteor', c: '#ffffff', n: 6 }, { p: 'glyph', c: '#fff6c0', g: '⭐', m: 'pop', at: 300 }], pt: { k: 'stars', n: 70 }, word: w('round', '#ffffff', '#0a1040', '#cfe0ff', 'drop'), sfx: { k: 'chime', notes: [12, 16, 19, 24] } }),
  F('pon', 'yami', '闇', 'SR', '🌑', '#5a3aa0', { bg: { k: 'vignette', c: ['#000000ee', '#1a0a3a'], a: 'pulse' }, parts: [{ p: 'iris', c: '#000000' }, { p: 'orb', c: '#5a3aa0' }], pt: { k: 'shadow', n: 50 }, word: w('serif', '#d0c0ff', '#000000', '#5a3aa0', 'type'), sfx: { k: 'rise', notes: [-12, -7] } }),
  F('pon', 'sea', '海', 'N', '🌊', '#2a8ac8', { bg: { k: 'linear', c: ['#2a8ac833', '#0a2a5a55'] }, parts: [{ p: 'waves', c: '#7fd8ff' }], pt: { k: 'bubbles', n: 30 }, word: w('round', '#eaf8ff', '#0a3a6a', '#7fd8ff', 'bounce'), sfx: { k: 'whoosh' } }),
  F('pon', 'crystal', '結晶', 'R', '🔷', '#7affff', { bg: { k: 'radial', c: ['#7affff33', 'transparent'] }, parts: [{ p: 'hexes', c: '#7affff' }, { p: 'shards', c: '#c0ffff', n: 6, at: 200 }], word: w('mono', '#ffffff', '#0a4a5a', '#7affff', 'split'), sfx: { k: 'glass', notes: [7, 14] } }),
  F('pon', 'rainbow', '虹', 'UR', '🌈', '#ff7ad9', { bg: { k: 'conic', c: ['#ff5a7a55', '#ffe66b55', '#6bff9a55', '#5ad1ff55', '#8a7bff55', '#ff5a7a55'], a: 'spin' }, parts: [{ p: 'bands', c: '#ffffff' }, { p: 'mirror', c: '#ff7ad9', at: 150 }, { p: 'rings', c: '#ffffff', n: 4, at: 400 }], pt: { k: 'rainbow', n: 100 }, word: w('round', '#ffffff', '#5a2a8a', '#ff7ad9', 'spin'), cam: 'zoom', sfx: { k: 'chime', notes: [0, 2, 4, 7, 9, 12] }, voice: '七色にかがやけ、ポン！' }),
  F('pon', 'mystic', '神秘', 'LR', '🔮', '#ffffff', { bg: { k: 'radial', c: ['#ffffffee', '#8a6affcc', '#000000ee'], a: 'zoom' }, parts: [{ p: 'flash', c: '#ffffff' }, { p: 'circle', c: '#ffe6ff', at: 200 }, { p: 'portal', c: '#ff7ad9', c2: '#53e0ff', at: 400 }, { p: 'glyph', c: '#ffffff', g: '🔮', m: 'orbit', at: 600 }, { p: 'rays', c: '#ffe0ff', at: 800 }], pt: { k: 'light', c: '#ffe6ff', n: 140, rainbow: true }, word: w('serif', '#ffffff', '#3a0a5a', '#ffb0ff', 'zoom'), cam: 'dolly', sfx: { k: 'choir', notes: [0, 7, 12, 16, 19, 24] }, voice: '万象の理よ、ここに集え。ポン。' }),

  // ===================== チー =====================
  F('chi', 'gale', '疾風', 'N', '🍃', '#9fe0c0', { bg: { k: 'none', c: [] }, parts: [{ p: 'bands', c: '#dfffee' }], pt: { k: 'wind', c: '#dfffee', n: 30 }, word: w('italic', '#ffffff', '#1a4a3a', '#9fe0c0', 'stretch'), sfx: { k: 'whoosh' } }),
  F('chi', 'butterfly', '蝶', 'R', '🦋', '#7ab0ff', { bg: { k: 'radial', c: ['#7ab0ff33', 'transparent'] }, parts: [{ p: 'glyph', c: '#7ab0ff', g: '🦋', m: 'orbit' }, { p: 'glyph', c: '#ff9ad0', g: '🦋', m: 'orbit', at: 200 }], pt: { k: 'light', c: '#bfe0ff', n: 30 }, word: w('round', '#ffffff', '#1a3a7a', '#7ab0ff', 'rise'), sfx: { k: 'chime', notes: [12, 19] } }),
  F('chi', 'feather', '羽根', 'N', '🪶', '#fffaf0', { bg: { k: 'none', c: [] }, parts: [{ p: 'glyph', c: '#fffaf0', g: '🪶', m: 'fall' }], pt: { k: 'feathers', n: 25 }, word: w('serif', '#ffffff', '#5a4a3a', '#ffffff', 'drop'), sfx: { k: 'whoosh' } }),
  F('chi', 'snow', '雪', 'N', '☃', '#e0f0ff', { bg: { k: 'linear', c: ['#e0f0ff22', '#7fa8d833'] }, parts: [{ p: 'glyph', c: '#e0f0ff', g: '❄', m: 'spin' }], pt: { k: 'snow', n: 50 }, word: w('round', '#ffffff', '#2a4a7a', '#e0f0ff', 'bounce'), sfx: { k: 'glass' } }),
  F('chi', 'petal', '花びら', 'N', '🌺', '#ff9ac0', { bg: { k: 'none', c: [] }, parts: [{ p: 'rings', c: '#ffc0d8', n: 1 }], pt: { k: 'petals', n: 55 }, word: w('round', '#fff0f6', '#8a2050', '#ff9ac0', 'zoom'), sfx: { k: 'chime', notes: [4, 9] } }),
  F('chi', 'beam', '光線', 'SR', '🔦', '#6ad0ff', { bg: { k: 'linear', c: ['#021a2acc', '#05304acc'] }, parts: [{ p: 'slash', c: '#6ad0ff', n: 3 }, { p: 'flash', c: '#bff0ff', at: 300 }], pt: { k: 'sparks', c: '#6ad0ff', n: 40 }, word: w('mono', '#e0f8ff', '#002a40', '#6ad0ff', 'glitch'), sfx: { k: 'zap', notes: [12, 24] } }),
  F('chi', 'stream', '水流', 'R', '💧', '#4ab8ff', { bg: { k: 'linear', c: ['#0a3a6a55', '#2a8ac855'], a: 'pan' }, parts: [{ p: 'waves', c: '#bfefff' }, { p: 'bands', c: '#7fd8ff', at: 120 }], pt: { k: 'bubbles', n: 35 }, word: w('italic', '#eaf8ff', '#0a3a6a', '#4ab8ff', 'stretch'), sfx: { k: 'whoosh' } }),
  F('chi', 'notes', '音符', 'SR', '🎵', '#ffe08a', { bg: { k: 'stripes', c: ['#2a0a3acc', '#3a1a4acc'] }, parts: [{ p: 'glyph', c: '#ffe08a', g: '🎼', m: 'sweep' }, { p: 'rings', c: '#ffe08a', n: 2, at: 200 }], pt: { k: 'notes', c: '#ffe08a', n: 40 }, word: w('round', '#fff6d0', '#5a3a00', '#ffe08a', 'bounce'), sfx: { k: 'chime', notes: [0, 4, 7, 12, 7] } }),
  F('chi', 'bolt', '稲妻', 'SR', '🌩', '#c0a0ff', { bg: { k: 'linear', c: ['#0a0520ee', '#2a1a5aee'], a: 'flicker' }, parts: [{ p: 'lightning', c: '#e0d0ff', n: 4 }, { p: 'crack', c: '#c0a0ff', at: 200 }], word: w('gothic', '#f0e8ff', '#1a0a3a', '#c0a0ff', 'shake'), cam: 'shake', sfx: { k: 'zap' } }),
  F('chi', 'moonlight', '月光', 'SSR', '🌙', '#cfd8ff', { bg: { k: 'linear', c: ['#0a0f2aee', '#1a2a5aee'] }, parts: [{ p: 'glyph', c: '#f2f4ff', g: '🌕', m: 'rise' }, { p: 'pillar', c: '#cfd8ff', at: 300 }, { p: 'waves', c: '#9ab0ff', at: 500 }], pt: { k: 'moon', n: 60 }, word: w('serif', '#ffffff', '#0a1040', '#cfd8ff', 'type'), sfx: { k: 'bell', notes: [0, 7, 12] } }),
  F('chi', 'momiji', '紅葉', 'R', '🍁', '#ff7a3a', { bg: { k: 'linear', c: ['#ff7a3a22', '#8a2a0a33'] }, parts: [{ p: 'glyph', c: '#ff7a3a', g: '🍁', m: 'fall' }], pt: { k: 'leaves', c: '#ff7a3a', n: 45 }, word: w('brush', '#fff0e0', '#6a1a00', '#ff7a3a', 'drop'), sfx: { k: 'drum' } }),
  F('chi', 'mist', '霧', 'R', '🌫', '#c0c8d8', { bg: { k: 'linear', c: ['#c0c8d855', '#ffffff33'], a: 'pan' }, parts: [{ p: 'curtain', c: '#d8e0ea', c2: '#a0a8b8' }], word: w('serif', '#ffffff', '#4a5060', '#c0c8d8', 'type'), sfx: { k: 'rise', notes: [-5, 0] } }),
  F('chi', 'windmill', '風車', 'R', '🌀', '#7affb0', { bg: { k: 'conic', c: ['#7affb022', 'transparent', '#7affb022', 'transparent'], a: 'spin' }, parts: [{ p: 'glyph', c: '#7affb0', g: '🎡', m: 'spin' }], pt: { k: 'wind', c: '#c0ffe0', n: 30 }, word: w('round', '#ffffff', '#0a4a2a', '#7affb0', 'spin'), sfx: { k: 'whoosh' } }),
  F('chi', 'meteor', '流星', 'SSR', '☄', '#ffd080', { bg: { k: 'linear', c: ['#02030fee', '#141a4aee'] }, parts: [{ p: 'meteor', c: '#ffe9a0', n: 12 }, { p: 'orb', c: '#ffd080', at: 400 }, { p: 'rings', c: '#ffd080', n: 2, at: 600 }], pt: { k: 'stars', n: 60 }, word: w('italic', '#fff8e0', '#3a2000', '#ffd080', 'zoom'), cam: 'shake', sfx: { k: 'boom', notes: [12, 7, 0] } }),
  F('chi', 'sandstorm', '砂嵐', 'SR', '🏜', '#e0b070', { bg: { k: 'stripes', c: ['#e0b07066', '#8a6a3066'], a: 'pan' }, parts: [{ p: 'bands', c: '#f0d0a0' }, { p: 'glyph', c: '#e0b070', g: '🌪', m: 'spin', at: 150 }], pt: { k: 'wind', c: '#f0d0a0', n: 70 }, word: w('gothic', '#fff4e0', '#5a3a10', '#e0b070', 'shake'), cam: 'shake', sfx: { k: 'whoosh' } }),
  F('chi', 'blueflame', '青炎', 'SSR', '💠', '#4a8aff', { bg: { k: 'radial', c: ['#0a1a5aee', '#000010ee'], a: 'pulse' }, parts: [{ p: 'pillar', c: '#4a8aff' }, { p: 'pulse', c: '#7ab0ff', at: 200 }, { p: 'glyph', c: '#4a8aff', g: '🔥', m: 'pulse', at: 300 }], pt: { k: 'sparks', c: '#7ab0ff', n: 90 }, word: w('brush', '#e0f0ff', '#001a5a', '#4a8aff', 'slam'), cam: 'zoom', sfx: { k: 'boom', notes: [-5, 0] } }),
  F('chi', 'magic', '魔法陣', 'UR', '🔯', '#ff7ad9', { bg: { k: 'radial', c: ['#2a0a3aee', '#000000ee'] }, parts: [{ p: 'circle', c: '#ff9ad9' }, { p: 'circle', c: '#9ad9ff', at: 250 }, { p: 'pillar', c: '#ffd0f0', at: 500 }, { p: 'rays', c: '#ff7ad9', at: 700 }], pt: { k: 'converge', c: '#ffb0ff', n: 120 }, word: w('serif', '#ffffff', '#3a0a3a', '#ff7ad9', 'rise'), cam: 'tilt', sfx: { k: 'choir', notes: [0, 3, 7, 10, 15] }, voice: '二重の陣よ、応えよ。チー！' }),
  F('chi', 'confetti', '紙吹雪', 'N', '🎊', '#ffe66b', { bg: { k: 'none', c: [] }, parts: [{ p: 'glyph', c: '#ffe66b', g: '🎉', m: 'pop' }], pt: { k: 'confetti', n: 60 }, word: w('round', '#ffffff', '#5a3a00', '#ffe66b', 'bounce'), sfx: { k: 'chime', notes: [0, 7] } }),
  F('chi', 'crystal', '結晶', 'UR', '🔹', '#a0f0ff', { bg: { k: 'radial', c: ['#a0f0ff44', '#0a2a4aee'] }, parts: [{ p: 'hexes', c: '#a0f0ff' }, { p: 'shards', c: '#ffffff', n: 14, at: 250 }, { p: 'mirror', c: '#a0f0ff', at: 450 }, { p: 'flash', c: '#e0ffff', at: 700 }], pt: { k: 'light', c: '#e0ffff', n: 110 }, word: w('mono', '#ffffff', '#003a5a', '#a0f0ff', 'split'), cam: 'zoom', sfx: { k: 'glass', notes: [12, 16, 19, 24, 28] }, voice: '砕けて、輝け。チー。' }),
  F('chi', 'spacetime', '時空', 'LR', '⌛', '#9ab0ff', { bg: { k: 'conic', c: ['#000000ee', '#1a2a6aee', '#000000ee', '#3a1a6aee', '#000000ee'], a: 'spin' }, parts: [{ p: 'clock', c: '#cfd8ff' }, { p: 'portal', c: '#9ab0ff', c2: '#ff9ad0', at: 300 }, { p: 'crack', c: '#ffffff', at: 600 }, { p: 'iris', c: '#ffffff', at: 900 }, { p: 'rays', c: '#cfd8ff', at: 1000 }], pt: { k: 'clock', c: '#cfd8ff', n: 80 }, word: w('serif', '#ffffff', '#0a1040', '#9ab0ff', 'flip'), cam: 'roll', sfx: { k: 'bell', notes: [0, -1, 11, 12, 24] }, voice: '時よ、巻き戻れ。チー。' }),

  // ===================== カン =====================
  F('kan', 'gear', '巨大歯車', 'N', '⚙', '#c9a066', { bg: { k: 'radial', c: ['#5a3a1a55', 'transparent'] }, parts: [{ p: 'gear', c: '#c9a066', n: 1 }], pt: { k: 'gears', n: 15 }, word: w('mono', '#fff0d0', '#3a2000', '#c9a066', 'stretch'), sfx: { k: 'impact' } }),
  F('kan', 'raijin', '雷神', 'SR', '🥁', '#ffe14a', { bg: { k: 'linear', c: ['#101030ee', '#3a3a7aee'], a: 'flicker' }, parts: [{ p: 'lightning', c: '#fff6a0', n: 5 }, { p: 'rings', c: '#ffe14a', n: 3, at: 200 }, { p: 'glyph', c: '#ffe14a', g: '⚡', m: 'pulse', at: 300 }], word: w('brush', '#fff6a0', '#2a2000', '#ffe14a', 'slam'), cam: 'quake', sfx: { k: 'drum', notes: [-12, -12, 0] } }),
  F('kan', 'meteorite', '隕石', 'R', '☄', '#ff8a3a', { bg: { k: 'linear', c: ['#1a0a05cc', '#3a1a0acc'] }, parts: [{ p: 'meteor', c: '#ffb070', n: 2 }, { p: 'crack', c: '#ff8a3a', at: 400 }], pt: { k: 'embers', n: 40 }, word: w('gothic', '#ffe0c0', '#3a1000', '#ff8a3a', 'drop'), cam: 'shake', sfx: { k: 'boom' } }),
  F('kan', 'volcano', '火山', 'R', '🌋', '#ff4a1a', { bg: { k: 'radial', c: ['#ff4a1a66', '#200000cc'] }, parts: [{ p: 'pillar', c: '#ff6a2a' }, { p: 'pulse', c: '#ff4a1a', at: 150 }], pt: { k: 'embers', n: 70 }, word: w('brush', '#ffe0a0', '#5a0a00', '#ff4a1a', 'rise'), cam: 'quake', sfx: { k: 'boom', notes: [-12] } }),
  F('kan', 'freeze', '氷結', 'N', '🧊', '#bff0ff', { bg: { k: 'radial', c: ['#bff0ff44', 'transparent'] }, parts: [{ p: 'hexes', c: '#bff0ff' }], pt: { k: 'snow', n: 25 }, word: w('mono', '#ffffff', '#1a4a6a', '#bff0ff', 'split'), sfx: { k: 'glass' } }),
  F('kan', 'temple', '神殿', 'R', '🏛', '#fff2b0', { bg: { k: 'linear', c: ['#fff4d055', '#6a502055'] }, parts: [{ p: 'curtain', c: '#e8d8a8', c2: '#fff8e0' }, { p: 'pillar', c: '#fff8d0', at: 300 }], word: w('serif', '#ffffff', '#5a4010', '#ffe680', 'rise'), sfx: { k: 'bell', notes: [0, 7] } }),
  F('kan', 'spacetime', '時空', 'SR', '🌀', '#9ab0ff', { bg: { k: 'conic', c: ['#0a0a3acc', '#2a1a5acc', '#0a0a3acc'], a: 'spin' }, parts: [{ p: 'portal', c: '#9ab0ff', c2: '#ffffff' }, { p: 'clock', c: '#cfd8ff', at: 250 }], word: w('serif', '#ffffff', '#0a1040', '#9ab0ff', 'spin'), sfx: { k: 'rise', notes: [0, 12] } }),
  F('kan', 'leyline', '龍脈', 'SR', '🐲', '#3ad0a0', { bg: { k: 'linear', c: ['#062a20ee', '#0a4a3aee'], a: 'pan' }, parts: [{ p: 'waves', c: '#3ad0a0' }, { p: 'glyph', c: '#3ad0a0', g: '🐲', m: 'sweep', at: 200 }], pt: { k: 'light', c: '#a0ffd8', n: 60 }, word: w('brush', '#eafff8', '#043a2a', '#3ad0a0', 'stretch'), sfx: { k: 'rise', notes: [-5, 0, 5] } }),
  F('kan', 'blackhole', 'ブラックホール', 'SSR', '🕳', '#7a3aff', { bg: { k: 'radial', c: ['#000000ff', '#2a0a5aee', '#000000ee'], a: 'zoom' }, parts: [{ p: 'eclipse', c: '#b07aff' }, { p: 'portal', c: '#7a3aff', c2: '#ff7ad9', at: 200 }], pt: { k: 'converge', c: '#b07aff', n: 150 }, word: w('gothic', '#e8d8ff', '#000000', '#7a3aff', 'zoom'), cam: 'dolly', sfx: { k: 'rise', notes: [12, 0, -12] } }),
  F('kan', 'deusmachina', '機械神', 'SR', '🤖', '#8aa0c0', { bg: { k: 'stripes', c: ['#1a2030ee', '#2a3040ee'], a: 'pan' }, parts: [{ p: 'gear', c: '#c0c8d8', n: 4 }, { p: 'grid', c: '#5affc8', at: 150 }, { p: 'glyph', c: '#8aa0c0', g: '🤖', m: 'rise', at: 300 }], pt: { k: 'binary', n: 40 }, word: w('mono', '#e0fff4', '#002a20', '#5affc8', 'glitch'), sfx: { k: 'impact', notes: [0, 0] } }),
  F('kan', 'cataclysm', '天変地異', 'UR', '🌪', '#ff6a3a', { bg: { k: 'linear', c: ['#1a0a0aee', '#3a1a3aee', '#0a1a3aee'], a: 'flicker' }, parts: [{ p: 'lightning', c: '#ffffff', n: 3 }, { p: 'crack', c: '#ff6a3a', at: 200 }, { p: 'meteor', c: '#ffb070', n: 5, at: 350 }, { p: 'glyph', c: '#ff6a3a', g: '🌪', m: 'spin', at: 500 }], pt: { k: 'embers', n: 120 }, word: w('brush', '#ffffff', '#3a0a00', '#ff6a3a', 'shake'), cam: 'quake', sfx: { k: 'boom', notes: [-12, -5, 0] }, voice: '大地よ裂けよ、天よ吼えよ。カン！' }),
  F('kan', 'deepsea', '深海', 'N', '🐋', '#1a5a9a', { bg: { k: 'linear', c: ['#0a2a5a66', '#02102acc'] }, parts: [{ p: 'glyph', c: '#5aa0e0', g: '🐋', m: 'rise' }], pt: { k: 'bubbles', n: 45 }, word: w('round', '#d0e8ff', '#02102a', '#5aa0e0', 'rise'), sfx: { k: 'whoosh' } }),
  F('kan', 'hourglass', '砂時計', 'N', '⏳', '#e8c890', { bg: { k: 'none', c: [] }, parts: [{ p: 'glyph', c: '#e8c890', g: '⏳', m: 'spin' }], pt: { k: 'wind', c: '#f0d0a0', n: 20 }, word: w('serif', '#fff4e0', '#4a3010', '#e8c890', 'flip'), sfx: { k: 'bell' } }),
  F('kan', 'starclash', '星の衝突', 'SSR', '💥', '#ffd04a', { bg: { k: 'radial', c: ['#2a1a00ee', '#000000ee'] }, parts: [{ p: 'orb', c: '#ffd04a' }, { p: 'orb', c: '#53e0ff', at: 0 }, { p: 'flash', c: '#ffffff', at: 600 }, { p: 'rings', c: '#ffd04a', n: 4, at: 650 }], pt: { k: 'burst', c: '#ffe680', n: 160 }, word: w('gothic', '#ffffff', '#3a2000', '#ffd04a', 'zoom'), cam: 'shake', sfx: { k: 'boom', notes: [0, 7, 12] } }),
  F('kan', 'tornado', '竜巻', 'N', '🌪', '#a0c0b0', { bg: { k: 'none', c: [] }, parts: [{ p: 'portal', c: '#c0d8d0', c2: '#ffffff' }], pt: { k: 'leaves', n: 30 }, word: w('italic', '#ffffff', '#2a4a3a', '#a0c0b0', 'spin'), sfx: { k: 'whoosh' } }),
  F('kan', 'unseal', '封印解除', 'R', '🔓', '#ffb04a', { bg: { k: 'radial', c: ['#3a1a0acc', '#000000aa'] }, parts: [{ p: 'circle', c: '#ffb04a' }, { p: 'shards', c: '#ffe0a0', n: 10, at: 350 }], word: w('brush', '#fff0d0', '#3a1a00', '#ffb04a', 'split'), sfx: { k: 'glass', notes: [0, 12] } }),
  F('kan', 'manaburst', '魔力爆発', 'SSR', '✴', '#ff4aff', { bg: { k: 'radial', c: ['#5a0a5aee', '#0a000aee'], a: 'pulse' }, parts: [{ p: 'circle', c: '#ff9aff' }, { p: 'orb', c: '#ff4aff', at: 300 }, { p: 'flash', c: '#ffd0ff', at: 650 }, { p: 'shards', c: '#ff9aff', n: 16, at: 700 }], pt: { k: 'burst', c: '#ff9aff', n: 170 }, word: w('gothic', '#ffffff', '#3a003a', '#ff4aff', 'slam'), cam: 'quake', sfx: { k: 'boom', notes: [0, 6, 12] } }),
  F('kan', 'sun', '太陽', 'UR', '☀', '#ffb020', { bg: { k: 'radial', c: ['#fff8d0ee', '#ff9a2aee', '#5a1a00ee'], a: 'pulse' }, parts: [{ p: 'orb', c: '#fff2a0' }, { p: 'rays', c: '#ffd04a', at: 200 }, { p: 'rings', c: '#ffffff', n: 3, at: 400 }, { p: 'pillar', c: '#fff8d0', at: 600 }], pt: { k: 'light', c: '#fff2a0', n: 130 }, word: w('serif', '#ffffff', '#6a2a00', '#ffb020', 'rise'), cam: 'zoom', sfx: { k: 'choir', notes: [0, 4, 7, 11, 14] }, voice: '日輪よ、全てを焼き尽くせ。カン！' }),
  F('kan', 'moon', '月', 'R', '🌕', '#dfe8ff', { bg: { k: 'linear', c: ['#0a0f2acc', '#2a3a6acc'] }, parts: [{ p: 'glyph', c: '#f2f4ff', g: '🌕', m: 'rise' }, { p: 'waves', c: '#9ab0ff', at: 300 }], pt: { k: 'moon', n: 30 }, word: w('serif', '#ffffff', '#0a1040', '#dfe8ff', 'type'), sfx: { k: 'bell', notes: [0, 12] } }),
  F('kan', 'descent', '神の降臨', 'LR', '👑', '#fff6dc', { bg: { k: 'radial', c: ['#ffffffff', '#ffe6a0ee', '#5a3a0aee'], a: 'zoom' }, parts: [{ p: 'flash', c: '#ffffff' }, { p: 'pillar', c: '#fff8e0', at: 200 }, { p: 'circle', c: '#ffe6a0', at: 400 }, { p: 'glyph', c: '#ffd24a', g: '👑', m: 'fall', at: 600 }, { p: 'rays', c: '#ffd24a', at: 700 }, { p: 'rings', c: '#ffffff', n: 5, at: 900 }], pt: { k: 'feathers', n: 140 }, word: w('serif', '#ffffff', '#5a3a00', '#ffd24a', 'drop'), cam: 'tilt', sfx: { k: 'choir', notes: [0, 7, 12, 16, 19, 24, 28] }, voice: '我が名において、四つを束ねよ。カン。' }),

  // ===================== ツモ =====================
  F('tsumo', 'sun', '太陽', 'SR', '🌞', '#ffd04a', { bg: { k: 'radial', c: ['#fff2a0cc', '#ff9a2acc', '#5a1a00cc'] }, parts: [{ p: 'orb', c: '#fff2a0' }, { p: 'rays', c: '#ffd04a', at: 250 }], pt: { k: 'light', c: '#ffe680', n: 70 }, word: w('serif', '#ffffff', '#6a2a00', '#ffd04a', 'rise'), sfx: { k: 'chime', notes: [0, 4, 7, 12] } }),
  F('tsumo', 'moon', '月', 'N', '🌙', '#cfd8ff', { bg: { k: 'linear', c: ['#0a0f2acc', '#1a2a5acc'] }, parts: [{ p: 'glyph', c: '#f2f4ff', g: '🌙', m: 'rise' }], pt: { k: 'moon', n: 30 }, word: w('serif', '#ffffff', '#0a1040', '#cfd8ff', 'type'), sfx: { k: 'bell' } }),
  F('tsumo', 'starry', '星空', 'R', '🌌', '#b8c8ff', { bg: { k: 'linear', c: ['#02030fee', '#141a4aee'] }, parts: [{ p: 'meteor', c: '#ffffff', n: 4 }, { p: 'rings', c: '#b8c8ff', n: 2, at: 300 }], pt: { k: 'stars', n: 90 }, word: w('round', '#ffffff', '#0a1040', '#b8c8ff', 'drop'), sfx: { k: 'chime', notes: [12, 16, 19] } }),
  F('tsumo', 'blessing', '天使の祝福', 'SSR', '😇', '#fff2b0', { bg: { k: 'radial', c: ['#fffbe0ee', '#ffe6a0aa'] }, parts: [{ p: 'pillar', c: '#ffffff' }, { p: 'glyph', c: '#fff2b0', g: '😇', m: 'fall', at: 250 }, { p: 'rings', c: '#ffe680', n: 3, at: 500 }], pt: { k: 'feathers', n: 90 }, word: w('serif', '#ffffff', '#8a6a20', '#ffe680', 'rise'), sfx: { k: 'choir', notes: [0, 4, 7, 12] } }),
  F('tsumo', 'gods', '神々の降臨', 'LR', '🌟', '#ffffff', { bg: { k: 'conic', c: ['#fff8e0ff', '#ffe6a0ee', '#fff8e0ff', '#ffd0f0ee', '#fff8e0ff'], a: 'spin' }, parts: [{ p: 'flash', c: '#ffffff' }, { p: 'pillar', c: '#ffffff', at: 150 }, { p: 'pillar', c: '#ffe6a0', at: 300 }, { p: 'circle', c: '#ffd24a', at: 450 }, { p: 'glyph', c: '#ffd24a', g: '🌟', m: 'orbit', at: 600 }, { p: 'rays', c: '#ffffff', at: 800 }, { p: 'rings', c: '#ffd24a', n: 6, at: 1000 }], pt: { k: 'light', c: '#fff2c0', n: 160, rainbow: true }, word: w('serif', '#ffffff', '#5a3a00', '#ffd24a', 'zoom'), cam: 'tilt', sfx: { k: 'choir', notes: [0, 4, 7, 12, 16, 19, 24] }, voice: '神々がその手を祝福する。ツモ。' }),
  F('tsumo', 'rainbow', '虹', 'R', '🌈', '#ff9ad0', { bg: { k: 'linear', c: ['#bfe8ff55', '#ffffff33'] }, parts: [{ p: 'bands', c: '#ffffff' }, { p: 'glyph', c: '#ff9ad0', g: '🌈', m: 'rise', at: 150 }], pt: { k: 'rainbow', n: 50 }, word: w('round', '#ffffff', '#5a2a8a', '#ff9ad0', 'bounce'), sfx: { k: 'chime', notes: [0, 2, 4, 7] } }),
  F('tsumo', 'genesis', '宇宙創造', 'UR', '🌠', '#9a7bff', { bg: { k: 'radial', c: ['#ffffffff', '#9a7bffee', '#000000ee'], a: 'zoom' }, parts: [{ p: 'orb', c: '#ffffff' }, { p: 'flash', c: '#ffffff', at: 400 }, { p: 'portal', c: '#9a7bff', c2: '#53e0ff', at: 450 }, { p: 'meteor', c: '#ffffff', n: 10, at: 600 }, { p: 'rings', c: '#c0a0ff', n: 4, at: 800 }], pt: { k: 'stars', n: 160 }, word: w('serif', '#ffffff', '#20104a', '#b08aff', 'zoom'), cam: 'dolly', sfx: { k: 'rise', notes: [-12, 0, 7, 12, 19, 24] }, voice: '無から星々が生まれる。ツモ！' }),
  F('tsumo', 'golden', '黄金の光', 'SR', '🏆', '#ffd04a', { bg: { k: 'radial', c: ['#ffd04a55', '#3a2000cc'] }, parts: [{ p: 'rays', c: '#ffd04a' }, { p: 'glyph', c: '#ffd04a', g: '🏆', m: 'pop', at: 200 }], pt: { k: 'sparks', c: '#ffe680', n: 70 }, word: w('serif', '#fff6c0', '#5a3a00', '#ffd04a', 'slam'), sfx: { k: 'bell', notes: [0, 7, 12, 16] } }),
  F('tsumo', 'sakura', '桜吹雪', 'N', '🌸', '#ffb7d0', { bg: { k: 'radial', c: ['#ffd6e655', 'transparent'] }, parts: [{ p: 'bands', c: '#ffd6e6' }], pt: { k: 'petals', n: 90 }, word: w('brush', '#fff0f6', '#8a2050', '#ff8ab8', 'drop'), sfx: { k: 'chime', notes: [4, 7, 11] } }),
  F('tsumo', 'dragonking', '竜王', 'UR', '🐉', '#3ad08a', { bg: { k: 'linear', c: ['#021a10ee', '#0a3a20ee', '#3a2a00ee'], a: 'pan' }, parts: [{ p: 'glyph', c: '#3ad08a', g: '🐉', m: 'sweep' }, { p: 'lightning', c: '#a0ffd0', n: 2, at: 300 }, { p: 'rays', c: '#ffd04a', at: 600 }, { p: 'rings', c: '#3ad08a', n: 3, at: 800 }], pt: { k: 'embers', c: '#ffd04a', n: 130 }, word: w('brush', '#fff6c0', '#043a1a', '#3ad08a', 'slam'), cam: 'quake', sfx: { k: 'boom', notes: [-12, -5, 0, 7] }, voice: '竜王の名のもとに、ツモ！' }),
  F('tsumo', 'holysword', '聖剣', 'SR', '🗡', '#e0f0ff', { bg: { k: 'linear', c: ['#1a2a4acc', '#3a4a7acc'] }, parts: [{ p: 'pillar', c: '#e0f0ff' }, { p: 'glyph', c: '#e0f0ff', g: '🗡', m: 'fall', at: 150 }, { p: 'crack', c: '#ffffff', at: 450 }], pt: { k: 'sparks', c: '#e0f0ff', n: 60 }, word: w('serif', '#ffffff', '#0a1a3a', '#bfe0ff', 'slam'), cam: 'shake', sfx: { k: 'impact', notes: [12] } }),
  F('tsumo', 'heaven', '天界', 'SSR', '☁', '#fff8e0', { bg: { k: 'linear', c: ['#bfe8ffee', '#fff8e0ee'], a: 'pan' }, parts: [{ p: 'curtain', c: '#ffffff', c2: '#e8f4ff' }, { p: 'pillar', c: '#fff8d0', at: 300 }, { p: 'glyph', c: '#ffffff', g: '🏯', m: 'rise', at: 400 }], pt: { k: 'feathers', n: 80 }, word: w('serif', '#ffffff', '#6a5a20', '#ffe680', 'rise'), cam: 'tilt', sfx: { k: 'choir', notes: [0, 5, 9, 12] } }),
  F('tsumo', 'meteorshower', '流星群', 'R', '🌠', '#ffe9a0', { bg: { k: 'linear', c: ['#02030fdd', '#141a4add'] }, parts: [{ p: 'meteor', c: '#ffe9a0', n: 14 }], pt: { k: 'stars', n: 50 }, word: w('italic', '#ffffff', '#0a1040', '#ffe9a0', 'drop'), sfx: { k: 'whoosh' } }),
  F('tsumo', 'timestop', '時間停止', 'SSR', '⏸', '#9ab0ff', { bg: { k: 'radial', c: ['#d0d8ffcc', '#3a4a7acc'] }, parts: [{ p: 'clock', c: '#ffffff' }, { p: 'iris', c: '#ffffff', at: 400 }, { p: 'crack', c: '#9ab0ff', at: 600 }], pt: { k: 'clock', c: '#ffffff', n: 50 }, word: w('mono', '#ffffff', '#1a2a5a', '#9ab0ff', 'type'), cam: 'zoom', sfx: { k: 'bell', notes: [12, 12, 0] } }),
  F('tsumo', 'iceworld', '氷の世界', 'N', '🏔', '#bff0ff', { bg: { k: 'linear', c: ['#bff0ff55', '#2a4a7a55'] }, parts: [{ p: 'hexes', c: '#e0ffff' }], pt: { k: 'snow', n: 70 }, word: w('serif', '#ffffff', '#1a4a6a', '#bff0ff', 'split'), sfx: { k: 'glass', notes: [12, 19] } }),
  F('tsumo', 'fireworld', '炎の世界', 'N', '🔥', '#ff6a2a', { bg: { k: 'radial', c: ['#ff6a2a55', '#3a0a00aa'] }, parts: [{ p: 'pulse', c: '#ff6a2a' }], pt: { k: 'embers', n: 80 }, word: w('brush', '#ffe0a0', '#5a0a00', '#ff6a2a', 'shake'), sfx: { k: 'boom' } }),
  F('tsumo', 'garden', '花園', 'N', '🌷', '#ff9ac0', { bg: { k: 'linear', c: ['#bff0ff33', '#9be0a055'] }, parts: [{ p: 'glyph', c: '#ff9ac0', g: '🌷', m: 'rise' }], pt: { k: 'petals', n: 60 }, word: w('round', '#ffffff', '#4a2a3a', '#ff9ac0', 'bounce'), sfx: { k: 'chime', notes: [0, 4, 9] } }),
  F('tsumo', 'magic', '魔法陣', 'R', '🪄', '#c89bff', { bg: { k: 'radial', c: ['#3a1a6acc', '#000000aa'] }, parts: [{ p: 'circle', c: '#c89bff' }, { p: 'pillar', c: '#e0c8ff', at: 350 }], pt: { k: 'converge', c: '#c89bff', n: 70 }, word: w('serif', '#ffffff', '#2a0a4a', '#c89bff', 'rise'), sfx: { k: 'chime', notes: [0, 3, 7, 10] } }),
  F('tsumo', 'pillar', '光の柱', 'R', '🔆', '#fff8d0', { bg: { k: 'linear', c: ['#00000088', '#2a2a2a88'] }, parts: [{ p: 'pillar', c: '#fff8d0' }, { p: 'pillar', c: '#d0f0ff', at: 150 }, { p: 'pillar', c: '#ffd0f0', at: 300 }], pt: { k: 'light', c: '#fff8d0', n: 50 }, word: w('gothic', '#ffffff', '#3a3a3a', '#fff8d0', 'rise'), sfx: { k: 'rise', notes: [0, 7, 12] } }),
  F('tsumo', 'door', '神秘の扉', 'SR', '🚪', '#c8a0ff', { bg: { k: 'linear', c: ['#1a0a2acc', '#3a1a5acc'] }, parts: [{ p: 'curtain', c: '#5a3a8a', c2: '#c8a0ff' }, { p: 'flash', c: '#ffffff', at: 400 }, { p: 'rays', c: '#c8a0ff', at: 450 }], pt: { k: 'light', c: '#e0c8ff', n: 60 }, word: w('serif', '#ffffff', '#2a0a4a', '#c8a0ff', 'zoom'), sfx: { k: 'rise', notes: [0, 5, 10] } }),

  // ===================== ロン =====================
  F('ron', 'dragonking', '竜王降臨', 'UR', '🐲', '#ffd04a', { bg: { k: 'linear', c: ['#1a0a00ee', '#4a1a00ee', '#000000ee'], a: 'flicker' }, parts: [{ p: 'glyph', c: '#ffd04a', g: '🐲', m: 'fall' }, { p: 'crack', c: '#ffd04a', at: 350 }, { p: 'lightning', c: '#fff6a0', n: 3, at: 450 }, { p: 'rays', c: '#ff6a2a', at: 700 }], pt: { k: 'embers', n: 140 }, word: w('brush', '#fff6c0', '#3a0a00', '#ffd04a', 'slam'), cam: 'quake', sfx: { k: 'boom', notes: [-12, -12, 0, 7] }, voice: '竜王、ここに降臨す。ロン！' }),
  F('ron', 'demon', '魔神覚醒', 'SSR', '👹', '#d0203a', { bg: { k: 'vignette', c: ['#000000ff', '#5a0010'], a: 'pulse' }, parts: [{ p: 'eclipse', c: '#ff2a3a' }, { p: 'glyph', c: '#d0203a', g: '👹', m: 'pulse', at: 300 }, { p: 'crack', c: '#ff2a3a', at: 600 }], pt: { k: 'shadow', n: 110 }, word: w('gothic', '#ffd0d0', '#200000', '#ff2a3a', 'glitch'), cam: 'quake', sfx: { k: 'drum', notes: [-12, -13, -12] } }),
  F('ron', 'judgment', '神罰', 'SR', '⚖', '#fff2b0', { bg: { k: 'linear', c: ['#fff8e0aa', '#5a4a20cc'] }, parts: [{ p: 'pillar', c: '#ffffff' }, { p: 'lightning', c: '#fff6a0', n: 1, at: 200 }, { p: 'flash', c: '#ffffff', at: 250 }], word: w('serif', '#ffffff', '#4a3a00', '#ffe680', 'slam'), cam: 'shake', sfx: { k: 'zap', notes: [0, 12] } }),
  F('ron', 'end', '終焉', 'SSR', '🥀', '#8a2a4a', { bg: { k: 'linear', c: ['#000000ee', '#2a0a14ee'] }, parts: [{ p: 'iris', c: '#000000' }, { p: 'glyph', c: '#8a2a4a', g: '🥀', m: 'fall', at: 300 }, { p: 'shards', c: '#ff6a8a', n: 12, at: 600 }], pt: { k: 'rose', n: 80 }, word: w('serif', '#ffd0dc', '#000000', '#8a2a4a', 'type'), cam: 'dolly', sfx: { k: 'bell', notes: [0, -5, -12] } }),
  F('ron', 'abyss', '深淵', 'N', '🕳', '#3a1a5a', { bg: { k: 'vignette', c: ['#000000cc', '#1a0a2a'] }, parts: [{ p: 'portal', c: '#3a1a5a', c2: '#7a5aa0' }], pt: { k: 'shadow', n: 40 }, word: w('serif', '#d0c0ff', '#000000', '#5a3a8a', 'zoom'), sfx: { k: 'rise', notes: [-12, -17] } }),
  F('ron', 'cataclysm', '天変地異', 'SSR', '🌋', '#ff4a1a', { bg: { k: 'linear', c: ['#2a0000ee', '#1a1a3aee'], a: 'flicker' }, parts: [{ p: 'crack', c: '#ff4a1a' }, { p: 'meteor', c: '#ffb070', n: 8, at: 200 }, { p: 'lightning', c: '#ffffff', n: 2, at: 400 }, { p: 'pillar', c: '#ff6a2a', at: 600 }], pt: { k: 'embers', n: 130 }, word: w('brush', '#ffffff', '#3a0a00', '#ff4a1a', 'shake'), cam: 'quake', sfx: { k: 'boom', notes: [-12, -7, -12] } }),
  F('ron', 'collapse', '宇宙崩壊', 'UR', '🌌', '#7a3aff', { bg: { k: 'conic', c: ['#000000ff', '#2a0a5aee', '#000000ff', '#0a2a5aee', '#000000ff'], a: 'spin' }, parts: [{ p: 'portal', c: '#7a3aff', c2: '#53e0ff' }, { p: 'crack', c: '#ffffff', at: 300 }, { p: 'shards', c: '#b07aff', n: 18, at: 500 }, { p: 'flash', c: '#ffffff', at: 800 }, { p: 'eclipse', c: '#b07aff', at: 850 }], pt: { k: 'converge', c: '#b07aff', n: 170 }, word: w('gothic', '#ffffff', '#000000', '#7a3aff', 'glitch'), cam: 'roll', sfx: { k: 'rise', notes: [24, 12, 0, -12] }, voice: '星々は砕け、無へ還る。ロン。' }),
  F('ron', 'rift', '時空断裂', 'SR', '🪞', '#9ab0ff', { bg: { k: 'linear', c: ['#0a0f2acc', '#2a1a4acc'] }, parts: [{ p: 'slash', c: '#ffffff', n: 1 }, { p: 'crack', c: '#9ab0ff', at: 150 }, { p: 'mirror', c: '#9ab0ff', at: 350 }], word: w('mono', '#ffffff', '#0a1040', '#9ab0ff', 'split'), cam: 'tilt', sfx: { k: 'glass', notes: [0, 1] } }),
  F('ron', 'greatsword', '巨大な剣', 'N', '⚔', '#d8e0ea', { bg: { k: 'none', c: [] }, parts: [{ p: 'slash', c: '#ffffff', n: 1 }], pt: { k: 'sparks', c: '#ffffff', n: 30 }, word: w('gothic', '#ffffff', '#1a1a1a', '#d8e0ea', 'slam'), cam: 'shake', sfx: { k: 'impact' } }),
  F('ron', 'thunder', '雷鳴', 'N', '⚡', '#ffe14a', { bg: { k: 'linear', c: ['#1a1a4066', '#3a3a8a66'], a: 'flicker' }, parts: [{ p: 'lightning', c: '#fff6a0', n: 1 }], word: w('gothic', '#fff6a0', '#2a2000', '#ffe14a', 'shake'), cam: 'shake', sfx: { k: 'zap' } }),
  F('ron', 'inferno', '炎獄', 'N', '🔥', '#ff3a1a', { bg: { k: 'radial', c: ['#ff3a1a66', '#200000cc'] }, parts: [{ p: 'pillar', c: '#ff6a2a' }], pt: { k: 'embers', n: 60 }, word: w('brush', '#ffe0a0', '#5a0000', '#ff3a1a', 'slam'), sfx: { k: 'boom' } }),
  F('ron', 'glacier', '氷河崩壊', 'N', '🧊', '#bff0ff', { bg: { k: 'linear', c: ['#bff0ff44', '#1a3a6a66'] }, parts: [{ p: 'shards', c: '#e0ffff', n: 12 }], pt: { k: 'snow', n: 40 }, word: w('mono', '#ffffff', '#1a3a6a', '#bff0ff', 'drop'), cam: 'shake', sfx: { k: 'glass', notes: [0, -5] } }),
  F('ron', 'angel', '天使降臨', 'R', '👼', '#fff2b0', { bg: { k: 'radial', c: ['#fffbe0aa', '#ffe6a044'] }, parts: [{ p: 'pillar', c: '#ffffff' }, { p: 'glyph', c: '#fff2b0', g: '👼', m: 'fall', at: 200 }], pt: { k: 'feathers', n: 50 }, word: w('serif', '#ffffff', '#8a6a20', '#ffe680', 'drop'), sfx: { k: 'choir', notes: [0, 7] } }),
  F('ron', 'devil', '悪魔降臨', 'R', '😈', '#b0204a', { bg: { k: 'vignette', c: ['#1a000acc', '#3a0a1a'] }, parts: [{ p: 'eclipse', c: '#b0204a' }, { p: 'glyph', c: '#b0204a', g: '😈', m: 'rise', at: 200 }], pt: { k: 'shadow', n: 50 }, word: w('gothic', '#ffd0dc', '#200008', '#b0204a', 'glitch'), sfx: { k: 'drum', notes: [-12] } }),
  F('ron', 'templefall', '神殿崩壊', 'R', '🏛', '#e8d8a8', { bg: { k: 'linear', c: ['#6a502066', '#2a200a99'] }, parts: [{ p: 'crack', c: '#e8d8a8' }, { p: 'shards', c: '#e8d8a8', n: 10, at: 250 }], word: w('serif', '#fff8e0', '#3a2a00', '#e8d8a8', 'shake'), cam: 'quake', sfx: { k: 'boom', notes: [-5] } }),
  F('ron', 'supernova', '星の爆発', 'R', '💫', '#ffe680', { bg: { k: 'radial', c: ['#2a1a00cc', '#000000cc'] }, parts: [{ p: 'orb', c: '#ffe680' }, { p: 'rings', c: '#ffe680', n: 3, at: 400 }], pt: { k: 'burst', c: '#ffe680', n: 110 }, word: w('round', '#ffffff', '#3a2000', '#ffe680', 'zoom'), sfx: { k: 'boom', notes: [0, 12] } }),
  F('ron', 'darkgate', '暗黒の門', 'R', '⛓', '#5a3a8a', { bg: { k: 'vignette', c: ['#000000dd', '#1a0a2a'] }, parts: [{ p: 'curtain', c: '#1a0a2a', c2: '#5a3a8a' }, { p: 'portal', c: '#5a3a8a', c2: '#000000', at: 350 }], pt: { k: 'shadow', n: 50 }, word: w('serif', '#e0d0ff', '#000000', '#5a3a8a', 'zoom'), sfx: { k: 'drum', notes: [-12, -17] } }),
  F('ron', 'goldjudge', '黄金の審判', 'SR', '⚜', '#ffd04a', { bg: { k: 'radial', c: ['#ffd04a66', '#3a2000cc'] }, parts: [{ p: 'circle', c: '#ffd04a' }, { p: 'rays', c: '#ffd04a', at: 250 }, { p: 'glyph', c: '#ffd04a', g: '⚜', m: 'pop', at: 300 }], pt: { k: 'sparks', c: '#ffe680', n: 80 }, word: w('serif', '#fff6c0', '#4a3000', '#ffd04a', 'slam'), sfx: { k: 'bell', notes: [0, 7, 12] } }),
  F('ron', 'infinite', '無限の光', 'SR', '♾', '#e0f8ff', { bg: { k: 'radial', c: ['#ffffffaa', '#a0d0ff88'], a: 'pulse' }, parts: [{ p: 'rings', c: '#ffffff', n: 5 }, { p: 'mirror', c: '#e0f8ff', at: 200 }], pt: { k: 'light', c: '#ffffff', n: 90 }, word: w('round', '#ffffff', '#1a3a5a', '#bfe0ff', 'rise'), sfx: { k: 'chime', notes: [0, 7, 14, 21] } }),
  F('ron', 'worldend', '世界の終焉', 'LR', '🌍', '#ff3b5c', { bg: { k: 'radial', c: ['#ffffffff', '#ff3b5cee', '#000000ff'], a: 'zoom' }, parts: [{ p: 'eclipse', c: '#ff3b5c' }, { p: 'crack', c: '#ffffff', at: 300 }, { p: 'meteor', c: '#ffb070', n: 12, at: 450 }, { p: 'flash', c: '#ffffff', at: 800 }, { p: 'shards', c: '#ff8a9a', n: 20, at: 850 }, { p: 'rays', c: '#ffd24a', at: 1000 }, { p: 'iris', c: '#000000', at: 1500 }], pt: { k: 'embers', c: '#ffd24a', n: 170, rainbow: true }, word: w('serif', '#ffffff', '#3a0010', '#ff3b5c', 'zoom'), cam: 'quake', sfx: { k: 'boom', notes: [-12, -5, 0, 7, 12, 19] }, voice: '世界は終わり、そして始まる。ロン。' }),

  // ===================== リーチ =====================
  F('riichi', 'flame', '烈火', 'N', '🔥', '#ff6a2a', { bg: { k: 'radial', c: ['#ff7a2a44', 'transparent'] }, parts: [{ p: 'pulse', c: '#ff7a2a' }], pt: { k: 'embers', n: 40 }, word: w('brush', '#ffe0a0', '#7a1a00', '#ff6a00', 'slam'), sfx: { k: 'boom' } }),
  F('riichi', 'frost', '氷結', 'N', '❄', '#8adfff', { bg: { k: 'radial', c: ['#bff0ff44', 'transparent'] }, parts: [{ p: 'shards', c: '#dff6ff', n: 6 }], pt: { k: 'snow', n: 30 }, word: w('serif', '#eaffff', '#1a5a8a', '#8adfff', 'drop'), sfx: { k: 'glass' } }),
  F('riichi', 'sakura', '桜吹雪', 'N', '🌸', '#ffb7d0', { bg: { k: 'radial', c: ['#ffd6e644', 'transparent'] }, parts: [{ p: 'glyph', c: '#ffb7d0', g: '🌸', m: 'spin' }], pt: { k: 'petals', n: 45 }, word: w('round', '#fff0f6', '#a03060', '#ff8ab8', 'bounce'), sfx: { k: 'chime', notes: [7, 12] } }),
  F('riichi', 'sumi', '墨一閃', 'N', '🖌', '#2a2a2a', { bg: { k: 'linear', c: ['#f5efe066', 'transparent'] }, parts: [{ p: 'bands', c: '#1a1a1a' }], word: w('brush', '#1a1a1a', '#f5efe0', '#888888', 'stretch'), sfx: { k: 'whoosh' } }),
  F('riichi', 'gale', '疾風', 'N', '🌀', '#7ad8c0', { bg: { k: 'none', c: [] }, parts: [{ p: 'slash', c: '#c8fff0', n: 3 }], pt: { k: 'wind', n: 30 }, word: w('italic', '#eafff8', '#0a4a3a', '#7ad8c0', 'split'), sfx: { k: 'whoosh', notes: [0, 5] } }),
  F('riichi', 'thunder', '雷鳴', 'R', '⚡', '#ffe14a', { bg: { k: 'linear', c: ['#1a1a40aa', '#3a3a8aaa'], a: 'flicker' }, parts: [{ p: 'lightning', c: '#fff6a0', n: 2 }, { p: 'flash', c: '#ffffff', at: 120 }], word: w('gothic', '#fff6a0', '#3a2a00', '#ffe14a', 'shake'), cam: 'shake', sfx: { k: 'zap' } }),
  F('riichi', 'magic', '魔法陣', 'R', '✡', '#b46bff', { bg: { k: 'radial', c: ['#3a1a6a88', 'transparent'] }, parts: [{ p: 'circle', c: '#c89bff' }], pt: { k: 'converge', c: '#c89bff', n: 60 }, word: w('serif', '#f0e0ff', '#2a0a4a', '#b46bff', 'rise'), sfx: { k: 'chime', notes: [0, 3, 7] } }),
  F('riichi', 'neon', 'ネオン', 'R', '💡', '#ff4ad8', { bg: { k: 'linear', c: ['#0a0020cc', '#20004acc'] }, parts: [{ p: 'grid', c: '#ff4ad8' }, { p: 'pulse', c: '#4af0ff', at: 150 }], word: w('mono', '#ffffff', '#3a0040', '#ff4ad8', 'glitch'), sfx: { k: 'zap', notes: [0, 12] } }),
  F('riichi', 'wave', '波濤', 'R', '🌊', '#4aa8ff', { bg: { k: 'linear', c: ['#0a2a5a88', '#1a5a9a88'] }, parts: [{ p: 'waves', c: '#a8e0ff' }], pt: { k: 'bubbles', n: 40 }, word: w('round', '#ffffff', '#0a2a5a', '#4aa8ff', 'rise'), sfx: { k: 'whoosh', notes: [-5, 0] } }),
  F('riichi', 'hanabi', '大花火', 'R', '🎆', '#ff7ad9', { bg: { k: 'radial', c: ['#0a0a2acc', '#000000aa'] }, parts: [{ p: 'rings', c: '#ff7ad9', n: 3 }, { p: 'rings', c: '#ffe66b', n: 2, at: 250 }], pt: { k: 'burst', n: 110, rainbow: true }, word: w('round', '#ffffff', '#5a0a4a', '#ff7ad9', 'zoom'), sfx: { k: 'boom', notes: [0, 4, 7] } }),
  F('riichi', 'tokei', '刻の歯車', 'SR', '🕰', '#e8c890', { bg: { k: 'radial', c: ['#3a2a1acc', '#00000088'] }, parts: [{ p: 'clock', c: '#e8c890' }, { p: 'gear', c: '#c8a870', n: 2, at: 200 }], pt: { k: 'clock', n: 20 }, word: w('serif', '#fff2d0', '#4a3010', '#e8c890', 'flip'), sfx: { k: 'bell', notes: [0, 12] } }),
  F('riichi', 'jewel', '宝石箱', 'SR', '💎', '#53e0ff', { bg: { k: 'conic', c: ['#53e0ff33', '#ff7ad933', '#ffe66b33', '#53e0ff33'], a: 'spin' }, parts: [{ p: 'hexes', c: '#bff6ff' }, { p: 'glyph', c: '#53e0ff', g: '💎', m: 'pop' }], pt: { k: 'light', c: '#bff6ff', n: 50 }, word: w('serif', '#e8fbff', '#0a3a5a', '#53e0ff', 'zoom'), sfx: { k: 'glass', notes: [12, 16, 19] } }),
  F('riichi', 'moon', '月影', 'SR', '🌙', '#d8d0ff', { bg: { k: 'vignette', c: ['#05061add', '#1a1a4a'] }, parts: [{ p: 'eclipse', c: '#d8d0ff' }, { p: 'meteor', c: '#ffffff', n: 4, at: 300 }], pt: { k: 'moon', n: 30 }, word: w('serif', '#ffffff', '#1a1040', '#d8d0ff', 'drop'), sfx: { k: 'chime', notes: [0, 7, 12] } }),
  F('riichi', 'katana', '剣閃', 'SR', '⚔', '#e0e8f0', { bg: { k: 'stripes', c: ['#10141a99', '#1a2028aa'] }, parts: [{ p: 'slash', c: '#ffffff', n: 5 }, { p: 'flash', c: '#ffffff', at: 200 }], pt: { k: 'sparks', c: '#ffffff', n: 50 }, word: w('brush', '#ffffff', '#101418', '#a0c0ff', 'split'), cam: 'tilt', sfx: { k: 'impact', notes: [0, 7] } }),
  F('riichi', 'cosmos', '星海', 'SSR', '🪐', '#9a7bff', { bg: { k: 'radial', c: ['#2a1a6aee', '#000000ee'], a: 'zoom' }, parts: [{ p: 'portal', c: '#9a7bff', c2: '#53e0ff' }, { p: 'orb', c: '#ffd0ff', at: 300 }], pt: { k: 'stars', n: 80 }, word: w('serif', '#ffffff', '#20104a', '#b08aff', 'zoom'), cam: 'dolly', sfx: { k: 'rise', notes: [0, 7, 12, 19] } }),
  F('riichi', 'seraph', '天使の宣誓', 'SSR', '👼', '#fff2b0', { bg: { k: 'radial', c: ['#fffbe0cc', '#ffe6a055'] }, parts: [{ p: 'pillar', c: '#fff8d0' }, { p: 'glyph', c: '#fff2b0', g: '🪽', m: 'rise' }], pt: { k: 'feathers', n: 60 }, word: w('serif', '#ffffff', '#8a6a20', '#ffe680', 'rise'), sfx: { k: 'choir', notes: [0, 4, 7, 12] }, voice: '誓いを、ここに。リーチ。' }),
  F('riichi', 'demon', '魔王の契約', 'SSR', '😈', '#b0204a', { bg: { k: 'vignette', c: ['#1a000aee', '#5a0a2a'], a: 'pulse' }, parts: [{ p: 'circle', c: '#ff2a5a' }, { p: 'glyph', c: '#b0204a', g: '😈', m: 'pulse', at: 200 }], pt: { k: 'shadow', n: 70 }, word: w('gothic', '#ffd0dc', '#2a0008', '#ff2a5a', 'glitch'), cam: 'shake', sfx: { k: 'drum', notes: [-12, -11] } }),
  F('riichi', 'dragon', '昇竜', 'UR', '🐉', '#3ad08a', { bg: { k: 'linear', c: ['#062a1aee', '#0a4a2aee'], a: 'pan' }, parts: [{ p: 'glyph', c: '#3ad08a', g: '🐉', m: 'sweep' }, { p: 'bands', c: '#a0ffd0', at: 200 }, { p: 'rays', c: '#3ad08a', at: 500 }], pt: { k: 'embers', c: '#a0ffd0', n: 90 }, word: w('brush', '#eafff2', '#043a1a', '#3ad08a', 'slam'), cam: 'quake', sfx: { k: 'boom', notes: [-12, 0, 7] }, voice: '竜よ、目覚めよ。リーチ！' }),
  F('riichi', 'phoenix', '鳳凰', 'UR', '🦅', '#ff8a3a', { bg: { k: 'radial', c: ['#ffcc66cc', '#5a1000ee'], a: 'pulse' }, parts: [{ p: 'pillar', c: '#ffb04a' }, { p: 'glyph', c: '#ff8a3a', g: '🦅', m: 'orbit', at: 150 }, { p: 'rings', c: '#ffe08a', n: 3, at: 450 }], pt: { k: 'embers', c: '#ffcc66', n: 110, rainbow: true }, word: w('serif', '#fff6e0', '#5a1000', '#ff8a3a', 'rise'), cam: 'zoom', sfx: { k: 'choir', notes: [0, 7, 12, 16] }, voice: '不死鳥の炎よ、勝利を照らせ。リーチ！' }),
  F('riichi', 'genesis', '天地開闢', 'LR', '☯', '#ffffff', { bg: { k: 'conic', c: ['#000000ff', '#ffffffee', '#000000ff', '#ffffffee', '#000000ff'], a: 'spin' }, parts: [{ p: 'iris', c: '#000000' }, { p: 'glyph', c: '#ffffff', g: '☯', m: 'spin', at: 200 }, { p: 'mirror', c: '#ffe680', at: 450 }, { p: 'rays', c: '#ffe680', at: 700 }, { p: 'flash', c: '#ffffff', at: 1000 }], pt: { k: 'rainbow', n: 150, rainbow: true }, word: w('serif', '#ffffff', '#000000', '#ffe680', 'zoom'), cam: 'roll', sfx: { k: 'rise', notes: [-12, 0, 7, 12, 19, 24] }, voice: '天と地が分かたれ、勝負が始まる。リーチ。' }),

  // ===================== 供託棒スキン =====================
  S('ebony', '黒檀', 'N', '🪵', '#5a3a22', { pat: 'wood', body: ['#3a2416', '#6a4428'], mark: '#e0182b', anim: 'none' }),
  S('sky', '空色ストライプ', 'N', '🩵', '#8acfff', { pat: 'stripes', body: ['#bfe6ff', '#ffffff'], mark: '#2a6ad8', anim: 'none' }),
  S('leaf', '若葉ドット', 'N', '🍀', '#7ad87a', { pat: 'dots', body: ['#e8fbe0', '#5ac05a'], mark: '#2a8a3a', anim: 'none' }),
  S('ichimatsu', '市松', 'N', '◼', '#2a6a4a', { pat: 'check', body: ['#1a5a3a', '#f0f0e8'], mark: '#e0182b', anim: 'none' }),
  S('kingyo', '金魚', 'N', '🐟', '#ff6a4a', { pat: 'plain', body: ['#fff4ec', '#ffe0d0'], mark: '#ff6a4a', g: '🐟', anim: 'none' }),
  S('neon', 'ネオン', 'R', '💡', '#ff4ad8', { pat: 'plain', body: ['#1a0030', '#2a0050'], mark: '#4af0ff', glow: '#ff4ad8', anim: 'pulse' }),
  S('marble', '大理石', 'R', '🏛', '#d8d0c8', { pat: 'marble', body: ['#f4f0ea', '#b8b0a8'], mark: '#3a3a3a', anim: 'none' }),
  S('seigaiha', '青海波', 'R', '🌊', '#2a5aa8', { pat: 'wave', body: ['#1a3a7a', '#8ab8ff'], mark: '#ffffff', anim: 'none' }),
  S('circuit', '電子回路', 'R', '🔌', '#2ad8a0', { pat: 'circuit', body: ['#0a2a20', '#2ad8a0'], mark: '#e8fff6', glow: '#2ad8a0', anim: 'flow' }),
  S('fubuki', '桜吹雪', 'R', '🌸', '#ffb7d0', { pat: 'dots', body: ['#fff0f6', '#ffb7d0'], mark: '#e04a8a', anim: 'sparkle' }),
  S('gold', '黄金', 'SR', '🥇', '#ffd04a', { pat: 'gold', body: ['#b8860b', '#fff3b0'], mark: '#e0182b', anim: 'shine' }),
  S('crystal', '水晶', 'SR', '🔮', '#bff0ff', { pat: 'crystal', body: ['#e8fbff', '#9ad8ff'], mark: '#4a8aff', anim: 'shine' }),
  S('flame', '火焔', 'SR', '🔥', '#ff6a2a', { pat: 'flame', body: ['#ffde5a', '#ff3a1a'], mark: '#ffffff', glow: '#ff6a2a', anim: 'flicker' }),
  S('frost', '氷華', 'SR', '❄', '#8adfff', { pat: 'stripes', body: ['#e0f8ff', '#a8dcff'], mark: '#ffffff', g: '❄', anim: 'shine' }),
  S('galaxy', '銀河', 'SSR', '🌌', '#7a5aff', { pat: 'galaxy', body: ['#0a0630', '#5a2aa8'], mark: '#ffe680', anim: 'sparkle' }),
  S('dragonscale', '竜鱗', 'SSR', '🐉', '#3ad08a', { pat: 'scale', body: ['#0a4a2a', '#3ad08a'], mark: '#ffe680', g: '🐉', anim: 'shine' }),
  S('angel', '天使の羽', 'SSR', '🪽', '#fff2b0', { pat: 'gold', body: ['#fffbe8', '#ffe8a0'], mark: '#ffcc33', g: '🪽', glow: '#fff2b0', anim: 'pulse' }),
  S('rainbow', '虹の架け橋', 'UR', '🌈', '#ff7ad9', { pat: 'rainbow', body: ['#ff4a4a', '#4a8aff'], mark: '#ffffff', glow: '#ffffff', anim: 'flow' }),
  S('phoenix', '鳳凰の尾羽', 'UR', '🦅', '#ff8a3a', { pat: 'flame', body: ['#ffe08a', '#c81a1a'], mark: '#fff6e0', g: '🔥', glow: '#ff8a3a', anim: 'flow' }),
  S('amaterasu', '天照', 'LR', '☀', '#ffe680', { pat: 'gold', body: ['#ff9a2a', '#fffbe0'], mark: '#ffffff', g: '☀', glow: '#ffe680', anim: 'sparkle' }),
  // ===================== 進撃ガチャ（期間限定・巨人と城塞） D-058 =====================
  ...[
    // ポン
    F('pon', 'sg_horn', '角笛の合図', 'N', '📯', '#e0c080', { bg: { k: 'linear', c: ['#3a2a1a55', 'transparent'] }, parts: [{ p: 'wall', c: '#8a6a4a', c2: '#2a1a10' }, { p: 'glyph', c: '#e0c080', g: '📯', m: 'pop' }, { p: 'rings', c: '#e0c080', n: 2 }], pt: { k: 'wind', c: '#f0e0b0', n: 25 }, word: w('brush', '#fff4d8', '#4a3010', '#e0c080', 'slam'), sfx: { k: 'bell', notes: [0, 7] } }),
    F('pon', 'sg_shield', '大盾の構え', 'N', '🛡', '#a8b0c0', { bg: { k: 'radial', c: ['#a8b0c044', 'transparent'] }, parts: [{ p: 'glyph', c: '#c8d0e0', g: '🛡', m: 'fall' }, { p: 'crack', c: '#a8b0c0', at: 200 }], word: w('gothic', '#f0f4ff', '#2a3040', '#a8b0c0', 'drop'), sfx: { k: 'impact' } }),
    F('pon', 'sg_bonfire', '篝火', 'N', '🔥', '#ff8a3a', { bg: { k: 'vignette', c: ['#1a0a00aa', '#3a1a0a55'] }, parts: [{ p: 'glyph', c: '#ff8a3a', g: '🔥', m: 'rise' }], pt: { k: 'embers', n: 45 }, word: w('brush', '#ffe8c0', '#5a1a00', '#ff8a3a', 'rise'), sfx: { k: 'whoosh' } }),
    F('pon', 'sg_ballista', '弩砲の一撃', 'R', '🏹', '#c89a5a', { bg: { k: 'linear', c: ['#2a1a0acc', '#4a3018cc'] }, parts: [{ p: 'glyph', c: '#e0b070', g: '🏹', m: 'sweep' }, { p: 'slash', c: '#fff0c0', n: 1, at: 150 }, { p: 'flash', c: '#ffffff', at: 250 }], word: w('gothic', '#fff0d0', '#3a2000', '#c89a5a', 'shake'), cam: 'shake', sfx: { k: 'impact' } }),
    F('pon', 'sg_scout', '斥候の騎馬', 'R', '🐎', '#b07a4a', { bg: { k: 'stripes', c: ['#5a3a1a55', '#8a5a2a55'], a: 'pan' }, parts: [{ p: 'glyph', c: '#d8a070', g: '🐎', m: 'sweep' }, { p: 'bands', c: '#f0d8b0', at: 100 }], pt: { k: 'wind', c: '#e8d0a0', n: 40 }, word: w('italic', '#fff4e0', '#4a2a10', '#d8a070', 'stretch'), sfx: { k: 'drum', notes: [0, 0, 5] } }),
    F('pon', 'sg_banner', '戦旗はためく', 'R', '🚩', '#d83a3a', { bg: { k: 'linear', c: ['#5a0a0a55', '#2a0a0a33'] }, parts: [{ p: 'glyph', c: '#ff5a5a', g: '🚩', m: 'rise' }, { p: 'waves', c: '#ff8a8a', at: 150 }], pt: { k: 'wind', c: '#ffb0b0', n: 35 }, word: w('serif', '#fff0f0', '#5a0a0a', '#d83a3a', 'flip'), sfx: { k: 'whoosh' } }),
    F('pon', 'sg_footstep', '巨人の足音', 'SR', '👣', '#a08060', { bg: { k: 'vignette', c: ['#1a1008ee', '#4a3020'], a: 'pulse' }, parts: [{ p: 'smoke', c: '#8a7060', c2: '#3a2a20', n: 8 }, { p: 'glyph', c: '#c0a080', g: '👣', m: 'fall' }, { p: 'crack', c: '#e0c0a0', at: 250 }, { p: 'pulse', c: '#a08060', at: 400 }], pt: { k: 'shadow', n: 40 }, word: w('brush', '#fff0e0', '#2a1808', '#a08060', 'slam'), cam: 'quake', sfx: { k: 'drum', notes: [-12, -12, -12] } }),
    F('pon', 'sg_rampart', '城壁の見張り', 'SR', '🏰', '#ffb060', { bg: { k: 'linear', c: ['#ff8a3a66', '#3a1a4acc'] }, parts: [{ p: 'wall', c: '#8a6a4a', c2: '#2a1a10' }, { p: 'glyph', c: '#ffd8a0', g: '🏰', m: 'rise' }, { p: 'pillar', c: '#ffe0b0', at: 300 }], pt: { k: 'light', c: '#ffe0b0', n: 50 }, word: w('serif', '#fff8e8', '#4a2a10', '#ffb060', 'rise'), sfx: { k: 'bell', notes: [0, 5, 12] } }),
    F('pon', 'sg_colossus', '岩の巨人', 'SSR', '🗿', '#8a8070', { bg: { k: 'radial', c: ['#3a3028ee', '#0a0806ee'], a: 'zoom' }, parts: [{ p: 'wall', c: '#8a6a4a', c2: '#2a1a10' }, { p: 'smoke', c: '#8a7060', c2: '#3a2a20', n: 8 }, { p: 'giant', c: '#7a4a34', c2: '#ffb040' }, { p: 'eclipse', c: '#ff8a3a', at: 300 }, { p: 'rays', c: '#d0c0a0', at: 600 }], pt: { k: 'embers', c: '#ffb070', n: 70 }, word: w('brush', '#f0e8d8', '#1a1408', '#c0a880', 'zoom'), cam: 'quake', sfx: { k: 'boom', notes: [-12, -7] }, voice: '城壁を守れ、ポン！' }),
    F('pon', 'sg_dawn', '夜明けの反撃', 'UR', '🌅', '#ffb040', { bg: { k: 'linear', c: ['#ff7a2aee', '#2a1a5aee'], a: 'pan' }, parts: [{ p: 'wall', c: '#8a6a4a', c2: '#2a1a10' }, { p: 'smoke', c: '#d8c8b0', c2: '#8a7a6a', n: 7 }, { p: 'glyph', c: '#ffe080', g: '🌅', m: 'rise' }, { p: 'rays', c: '#ffd080', at: 250 }, { p: 'rings', c: '#fff0c0', n: 3, at: 450 }, { p: 'flash', c: '#ffffff', at: 700 }], pt: { k: 'light', c: '#ffe0a0', n: 110 }, word: w('brush', '#ffffff', '#5a2a00', '#ffb040', 'slam'), cam: 'dolly', sfx: { k: 'choir', notes: [0, 4, 7, 12] }, voice: '夜は明けた、反撃のポン！' }),
    // チー
    F('chi', 'sg_chain', '鎖の連携', 'N', '⛓', '#a0a8b8', { bg: { k: 'none', c: [] }, parts: [{ p: 'glyph', c: '#c0c8d8', g: '⛓', m: 'sweep' }], pt: { k: 'sparks', c: '#e0e8f0', n: 25 }, word: w('mono', '#ffffff', '#2a3040', '#a0a8b8', 'stretch'), sfx: { k: 'impact' } }),
    F('chi', 'sg_smoke', '狼煙', 'N', '💨', '#c0b8b0', { bg: { k: 'linear', c: ['#c0b8b033', 'transparent'] }, parts: [{ p: 'smoke', c: '#d8c8b0', c2: '#8a7a6a', n: 7 }, { p: 'glyph', c: '#e0d8d0', g: '💨', m: 'rise' }, { p: 'pillar', c: '#d0c8c0' }], word: w('brush', '#ffffff', '#4a4038', '#c0b8b0', 'rise'), sfx: { k: 'whoosh' } }),
    F('chi', 'sg_pike', '槍衾', 'N', '🔱', '#d0d8e8', { bg: { k: 'none', c: [] }, parts: [{ p: 'glyph', c: '#d0d8e8', g: '🔱', m: 'pop' }, { p: 'slash', c: '#ffffff', n: 3, at: 120 }], word: w('gothic', '#ffffff', '#2a3448', '#d0d8e8', 'split'), sfx: { k: 'impact' } }),
    F('chi', 'sg_relay', '三騎の伝令', 'R', '🏇', '#c08a5a', { bg: { k: 'stripes', c: ['#4a2a1a55', '#6a4a2a55'], a: 'pan' }, parts: [{ p: 'glyph', c: '#e0b080', g: '🏇', m: 'sweep' }, { p: 'bands', c: '#f0d8b0', at: 120 }], pt: { k: 'wind', c: '#f0d8b0', n: 40 }, word: w('italic', '#fff4e0', '#4a2a10', '#c08a5a', 'stretch'), sfx: { k: 'drum', notes: [0, 5, 7] } }),
    F('chi', 'sg_torch', '松明の列', 'R', '🕯', '#ffb050', { bg: { k: 'vignette', c: ['#0a0500cc', '#2a1500aa'] }, parts: [{ p: 'glyph', c: '#ffc070', g: '🕯', m: 'pop' }, { p: 'rings', c: '#ffb050', n: 3, at: 150 }], pt: { k: 'embers', n: 35 }, word: w('serif', '#fff0d0', '#4a2000', '#ffb050', 'type'), sfx: { k: 'chime', notes: [0, 5, 10] } }),
    F('chi', 'sg_map', '作戦地図', 'R', '🗺', '#d8c090', { bg: { k: 'linear', c: ['#d8c09044', '#6a5a3a44'] }, parts: [{ p: 'glyph', c: '#e8d8b0', g: '🗺', m: 'pop' }, { p: 'grid', c: '#8a6a3a', at: 100 }], word: w('serif', '#2a1a08', '#f0e0c0', '#d8c090', 'flip'), sfx: { k: 'whoosh' } }),
    F('chi', 'sg_arrows', '矢の雨', 'SR', '🎯', '#e0a060', { bg: { k: 'linear', c: ['#1a1008ee', '#3a2410ee'] }, parts: [{ p: 'meteor', c: '#f0d0a0', n: 9 }, { p: 'glyph', c: '#ff6a4a', g: '🎯', m: 'pop', at: 400 }], pt: { k: 'sparks', c: '#ffd0a0', n: 40 }, word: w('gothic', '#fff0e0', '#3a1a00', '#e0a060', 'drop'), cam: 'shake', sfx: { k: 'zap', notes: [0, 3, 7] } }),
    F('chi', 'sg_bells', '鐘楼の三連鐘', 'SR', '🔔', '#ffd060', { bg: { k: 'radial', c: ['#3a2a0acc', '#0a0800cc'] }, parts: [{ p: 'glyph', c: '#ffe080', g: '🔔', m: 'pulse' }, { p: 'rings', c: '#ffd060', n: 3, at: 200 }, { p: 'pillar', c: '#fff0c0', at: 450 }], pt: { k: 'light', c: '#fff0c0', n: 40 }, word: w('serif', '#fffbe8', '#4a3000', '#ffd060', 'bounce'), sfx: { k: 'bell', notes: [0, 4, 7] } }),
    F('chi', 'sg_knights', '騎士団の突撃', 'SSR', '⚔', '#c0d0ff', { bg: { k: 'linear', c: ['#0a1030ee', '#2a3a6aee'], a: 'pan' }, parts: [{ p: 'wall', c: '#8a6a4a', c2: '#2a1a10' }, { p: 'glyph', c: '#e0e8ff', g: '⚔', m: 'sweep' }, { p: 'slash', c: '#c0d0ff', n: 3, at: 250 }, { p: 'bands', c: '#ffffff', at: 500 }], pt: { k: 'sparks', c: '#e0e8ff', n: 80 }, word: w('brush', '#ffffff', '#0a1030', '#c0d0ff', 'slam'), cam: 'zoom', sfx: { k: 'boom', notes: [0, 7] }, voice: '全騎、突撃！チー！' }),
    F('chi', 'sg_meteorride', '流星騎行', 'UR', '🌠', '#ffe0a0', { bg: { k: 'conic', c: ['#0a0a2aee', '#3a2a6aee', '#0a0a2aee'], a: 'spin' }, parts: [{ p: 'glyph', c: '#fff0c0', g: '🌠', m: 'orbit' }, { p: 'meteor', c: '#ffe0a0', n: 10, at: 200 }, { p: 'rings', c: '#ffffff', n: 3, at: 500 }, { p: 'rays', c: '#ffe0a0', at: 750 }], pt: { k: 'stars', n: 100 }, word: w('italic', '#ffffff', '#2a1a4a', '#ffe0a0', 'zoom'), cam: 'dolly', sfx: { k: 'chime', notes: [0, 4, 7, 12, 16] }, voice: '星より速く、チー！' }),
    // カン
    F('kan', 'sg_stonewall', '石積み', 'N', '🧱', '#b08a6a', { bg: { k: 'linear', c: ['#5a3a2a44', 'transparent'] }, parts: [{ p: 'wall', c: '#8a6a4a', c2: '#2a1a10' }, { p: 'glyph', c: '#c8a080', g: '🧱', m: 'fall' }], pt: { k: 'sparks', c: '#d8b090', n: 20 }, word: w('gothic', '#fff0e0', '#4a2a1a', '#b08a6a', 'drop'), sfx: { k: 'impact' } }),
    F('kan', 'sg_hammer', '鍛冶の鉄槌', 'N', '⚒', '#ffa040', { bg: { k: 'radial', c: ['#ff804033', 'transparent'] }, parts: [{ p: 'glyph', c: '#d0d0d0', g: '⚒', m: 'pulse' }], pt: { k: 'sparks', c: '#ffb050', n: 50 }, word: w('mono', '#fff0d8', '#3a2000', '#ffa040', 'shake'), sfx: { k: 'impact', notes: [0, 0] } }),
    F('kan', 'sg_gatebar', '閂', 'N', '🚪', '#8a5a3a', { bg: { k: 'none', c: [] }, parts: [{ p: 'glyph', c: '#b07a50', g: '🚪', m: 'pop' }, { p: 'curtain', c: '#6a4a2a', c2: '#a07850' }], word: w('brush', '#fff0e0', '#3a1a08', '#8a5a3a', 'slam'), sfx: { k: 'drum' } }),
    F('kan', 'sg_catapult', '投石機', 'R', '🪨', '#9a9080', { bg: { k: 'linear', c: ['#2a2418cc', '#4a4030cc'] }, parts: [{ p: 'glyph', c: '#b0a890', g: '🪨', m: 'fall' }, { p: 'meteor', c: '#c0b8a0', n: 3, at: 100 }, { p: 'crack', c: '#e0d0b0', at: 400 }], word: w('gothic', '#f8f0e0', '#2a2010', '#9a9080', 'drop'), cam: 'shake', sfx: { k: 'boom' } }),
    F('kan', 'sg_quake', '地響き', 'R', '⛰', '#8a6a4a', { bg: { k: 'vignette', c: ['#1a1008cc', '#4a3018'], a: 'flicker' }, parts: [{ p: 'smoke', c: '#8a7060', c2: '#3a2a20', n: 8 }, { p: 'glyph', c: '#a08060', g: '⛰', m: 'rise' }, { p: 'crack', c: '#d0a070', at: 200 }, { p: 'pulse', c: '#8a6a4a', at: 300 }], word: w('brush', '#fff0e0', '#2a1808', '#8a6a4a', 'shake'), cam: 'quake', sfx: { k: 'drum', notes: [-12, -10] } }),
    F('kan', 'sg_ironwall', '鉄壁', 'R', '🛡', '#8aa0c0', { bg: { k: 'radial', c: ['#8aa0c044', '#1a2030aa'] }, parts: [{ p: 'glyph', c: '#c0d0e8', g: '🛡', m: 'pulse' }, { p: 'hexes', c: '#8aa0c0', at: 150 }, { p: 'mirror', c: '#c0d0e8', at: 300 }], word: w('mono', '#ffffff', '#1a2030', '#8aa0c0', 'split'), sfx: { k: 'glass', notes: [0, 7] } }),
    F('kan', 'sg_fist', '巨人の拳', 'SR', '✊', '#d08060', { bg: { k: 'radial', c: ['#5a2010ee', '#100400ee'] }, parts: [{ p: 'smoke', c: '#8a7060', c2: '#3a2a20', n: 8 }, { p: 'giant', c: '#7a4a34', c2: '#ffb040' }, { p: 'glyph', c: '#e0a080', g: '✊', m: 'fall', at: 300 }, { p: 'crack', c: '#ffc0a0', at: 300 }, { p: 'flash', c: '#ffffff', at: 320 }], pt: { k: 'embers', c: '#ffb090', n: 50 }, word: w('brush', '#fff0e8', '#3a1000', '#d08060', 'slam'), cam: 'quake', sfx: { k: 'boom', notes: [-12] } }),
    F('kan', 'sg_crystalwall', '結晶城壁', 'SR', '💠', '#9ad8ff', { bg: { k: 'linear', c: ['#0a2a4aee', '#1a4a7aee'] }, parts: [{ p: 'glyph', c: '#c0ecff', g: '💠', m: 'spin' }, { p: 'shards', c: '#e0f8ff', n: 10, at: 200 }, { p: 'hexes', c: '#9ad8ff', at: 350 }], pt: { k: 'light', c: '#e0f8ff', n: 50 }, word: w('serif', '#ffffff', '#0a2a4a', '#9ad8ff', 'zoom'), sfx: { k: 'glass', notes: [12, 19, 24] } }),
    F('kan', 'sg_awaken', '巨人の目覚め', 'SSR', '👁', '#ff6a3a', { bg: { k: 'vignette', c: ['#000000ee', '#3a0a00'], a: 'pulse' }, parts: [{ p: 'giant', c: '#7a4a34', c2: '#ffb040' }, { p: 'eclipse', c: '#ff6a3a', at: 300 }, { p: 'pillar', c: '#ffb080', at: 600 }], pt: { k: 'embers', n: 80 }, word: w('brush', '#ffe8e0', '#2a0800', '#ff6a3a', 'glitch'), cam: 'quake', sfx: { k: 'boom', notes: [-12, -11, -12] }, voice: '眠れる巨人が目を開く。カン！' }),
    F('kan', 'sg_fortress', '不落の城塞', 'UR', '🏯', '#ffd070', { bg: { k: 'radial', c: ['#ffd07066', '#2a1a0aee'], a: 'zoom' }, parts: [{ p: 'wall', c: '#8a6a4a', c2: '#2a1a10' }, { p: 'smoke', c: '#d8c8b0', c2: '#8a7a6a', n: 7 }, { p: 'glyph', c: '#ffe0a0', g: '🏯', m: 'rise' }, { p: 'pillar', c: '#fff0c0', at: 250 }, { p: 'rings', c: '#ffd070', n: 3, at: 500 }, { p: 'rays', c: '#ffe0a0', at: 750 }], pt: { k: 'light', c: '#fff0c0', n: 110 }, word: w('serif', '#ffffff', '#4a2a00', '#ffd070', 'slam'), cam: 'tilt', sfx: { k: 'choir', notes: [0, 5, 7, 12] }, voice: 'この城塞は、決して落ちぬ。カン！' }),
    // ツモ
    F('tsumo', 'sg_cart', '補給の荷車', 'N', '📦', '#c8a070', { bg: { k: 'linear', c: ['#6a4a2a33', 'transparent'] }, parts: [{ p: 'glyph', c: '#d8b080', g: '📦', m: 'fall' }, { p: 'rays', c: '#f0d8b0' }], word: w('round', '#fff4e0', '#4a2a10', '#c8a070', 'bounce'), sfx: { k: 'impact' } }),
    F('tsumo', 'sg_lantern', '夜警の灯', 'N', '🏮', '#ff6a4a', { bg: { k: 'vignette', c: ['#0a0400cc', '#2a0a00aa'] }, parts: [{ p: 'glyph', c: '#ff8a6a', g: '🏮', m: 'pulse' }, { p: 'orb', c: '#ffb090', at: 200 }], pt: { k: 'embers', c: '#ffb090', n: 30 }, word: w('brush', '#fff0e8', '#4a0a00', '#ff6a4a', 'rise'), sfx: { k: 'chime', notes: [0, 7] } }),
    F('tsumo', 'sg_homecoming', '帰還の角笛', 'N', '📯', '#e0c080', { bg: { k: 'radial', c: ['#e0c08044', 'transparent'] }, parts: [{ p: 'glyph', c: '#f0d8a0', g: '📯', m: 'rise' }, { p: 'rays', c: '#e0c080', at: 200 }], pt: { k: 'wind', c: '#f0e0b0', n: 30 }, word: w('serif', '#fff8e0', '#4a3010', '#e0c080', 'zoom'), sfx: { k: 'bell', notes: [0, 4, 7] } }),
    F('tsumo', 'sg_falcon', '伝書の鷹', 'R', '🦅', '#c09060', { bg: { k: 'linear', c: ['#5a8ac055', '#2a4a7a55'], a: 'pan' }, parts: [{ p: 'glyph', c: '#d8a878', g: '🦅', m: 'sweep' }, { p: 'bands', c: '#ffffff', at: 150 }, { p: 'rays', c: '#f0d8b0', at: 350 }], pt: { k: 'feathers', n: 30 }, word: w('italic', '#ffffff', '#2a3a5a', '#c09060', 'stretch'), sfx: { k: 'whoosh' } }),
    F('tsumo', 'sg_sunrise', '城壁の朝焼け', 'R', '🌄', '#ff9a5a', { bg: { k: 'linear', c: ['#ff9a5a66', '#5a2a6a88'] }, parts: [{ p: 'wall', c: '#8a6a4a', c2: '#2a1a10' }, { p: 'glyph', c: '#ffc08a', g: '🌄', m: 'rise' }, { p: 'rays', c: '#ffd0a0', at: 250 }], pt: { k: 'light', c: '#ffe0c0', n: 50 }, word: w('serif', '#ffffff', '#5a2a10', '#ff9a5a', 'rise'), sfx: { k: 'rise', notes: [0, 7, 12] } }),
    F('tsumo', 'sg_key', '城門の鍵', 'R', '🗝', '#e0c060', { bg: { k: 'radial', c: ['#3a2a0acc', '#0a0800cc'] }, parts: [{ p: 'glyph', c: '#ffe080', g: '🗝', m: 'spin' }, { p: 'circle', c: '#e0c060', at: 200 }, { p: 'rays', c: '#fff0c0', at: 450 }], pt: { k: 'converge', c: '#ffe080', n: 50 }, word: w('serif', '#fffbe8', '#4a3000', '#e0c060', 'flip'), sfx: { k: 'chime', notes: [0, 5, 9] } }),
    F('tsumo', 'sg_hunter', '巨人狩りの一閃', 'SR', '🗡', '#c0e0ff', { bg: { k: 'linear', c: ['#0a1428ee', '#1a2a4aee'] }, parts: [{ p: 'glyph', c: '#e0f0ff', g: '🗡', m: 'sweep' }, { p: 'slash', c: '#c0e0ff', n: 2, at: 200 }, { p: 'flash', c: '#ffffff', at: 400 }, { p: 'rays', c: '#c0e0ff', at: 500 }], pt: { k: 'sparks', c: '#e0f0ff', n: 60 }, word: w('brush', '#ffffff', '#0a1428', '#c0e0ff', 'slam'), cam: 'shake', sfx: { k: 'zap', notes: [12, 0] } }),
    F('tsumo', 'sg_harvest', '豊穣の大地', 'SR', '🌾', '#e8c860', { bg: { k: 'linear', c: ['#e8c86066', '#6a5a2a88'], a: 'pan' }, parts: [{ p: 'glyph', c: '#f8e090', g: '🌾', m: 'rise' }, { p: 'waves', c: '#f0d880', at: 200 }, { p: 'rays', c: '#fff0b0', at: 400 }], pt: { k: 'leaves', c: '#e8c860', n: 50 }, word: w('round', '#fffbe0', '#5a4a10', '#e8c860', 'bounce'), sfx: { k: 'chime', notes: [0, 4, 7, 12] } }),
    F('tsumo', 'sg_voyage', '遠征の帆', 'SSR', '⛵', '#6ab8ff', { bg: { k: 'linear', c: ['#0a3a6aee', '#ffb07aaa'], a: 'pan' }, parts: [{ p: 'glyph', c: '#ffffff', g: '⛵', m: 'sweep' }, { p: 'waves', c: '#9ad8ff', at: 200 }, { p: 'rays', c: '#ffe0b0', at: 500 }], pt: { k: 'bubbles', n: 50 }, word: w('serif', '#ffffff', '#0a2a4a', '#6ab8ff', 'type'), cam: 'dolly', sfx: { k: 'rise', notes: [0, 5, 9, 12] }, voice: 'まだ見ぬ地平へ。ツモ！' }),
    F('tsumo', 'sg_triumph', '凱旋', 'UR', '🏆', '#ffd040', { bg: { k: 'conic', c: ['#ffd04044', '#ff6a3a44', '#ffd04044', '#ff6a3a44'], a: 'spin' }, parts: [{ p: 'wall', c: '#8a6a4a', c2: '#2a1a10' }, { p: 'glyph', c: '#ffe070', g: '🏆', m: 'rise' }, { p: 'rays', c: '#ffe080', at: 250 }, { p: 'rings', c: '#ffffff', n: 4, at: 500 }, { p: 'flash', c: '#ffffff', at: 800 }], pt: { k: 'confetti', n: 120 }, word: w('brush', '#ffffff', '#5a3a00', '#ffd040', 'zoom'), cam: 'zoom', sfx: { k: 'choir', notes: [0, 4, 7, 12, 16] }, voice: '勝利の凱旋だ、ツモ！' }),
    // ロン
    F('ron', 'sg_ambush', '待ち伏せ', 'N', '🕸', '#8a8a9a', { bg: { k: 'vignette', c: ['#000000aa', '#1a1a2a55'] }, parts: [{ p: 'glyph', c: '#c0c0d0', g: '🕸', m: 'pop' }, { p: 'iris', c: '#000000' }], word: w('gothic', '#ffffff', '#1a1a2a', '#8a8a9a', 'drop'), sfx: { k: 'impact' } }),
    F('ron', 'sg_bullseye', '必中の矢', 'N', '🎯', '#ff5a4a', { bg: { k: 'radial', c: ['#ff5a4a33', 'transparent'] }, parts: [{ p: 'glyph', c: '#ff7a6a', g: '🎯', m: 'pop' }, { p: 'rings', c: '#ff5a4a', n: 2 }], word: w('gothic', '#ffffff', '#4a0a00', '#ff5a4a', 'zoom'), sfx: { k: 'impact', notes: [0, 12] } }),
    F('ron', 'sg_crumble', '崩れる石壁', 'N', '🧱', '#b08a6a', { bg: { k: 'linear', c: ['#3a2a1a66', 'transparent'] }, parts: [{ p: 'wall', c: '#6a2a1a', c2: '#1a0806' }, { p: 'smoke', c: '#8a7060', c2: '#3a2a20', n: 8 }, { p: 'glyph', c: '#c8a080', g: '🧱', m: 'fall' }, { p: 'crack', c: '#e0c0a0', at: 200 }], pt: { k: 'sparks', c: '#c8a080', n: 30 }, word: w('brush', '#fff0e0', '#3a1a08', '#b08a6a', 'shake'), cam: 'shake', sfx: { k: 'boom' } }),
    F('ron', 'sg_charge', '騎馬突撃', 'R', '🐎', '#d8a070', { bg: { k: 'stripes', c: ['#5a2a0a66', '#8a4a1a66'], a: 'pan' }, parts: [{ p: 'glyph', c: '#e8b888', g: '🐎', m: 'sweep' }, { p: 'slash', c: '#fff0d0', n: 2, at: 250 }], pt: { k: 'wind', c: '#f0d0a0', n: 50 }, word: w('italic', '#ffffff', '#4a1a00', '#d8a070', 'stretch'), cam: 'shake', sfx: { k: 'drum', notes: [0, 0, 7] } }),
    F('ron', 'sg_roar', '巨人の咆哮', 'R', '👹', '#ff4a3a', { bg: { k: 'radial', c: ['#5a0a00cc', '#100000cc'], a: 'pulse' }, parts: [{ p: 'giant', c: '#7a4a34', c2: '#ffb040' }, { p: 'rings', c: '#ff4a3a', n: 3, at: 200 }], pt: { k: 'shadow', n: 40 }, word: w('brush', '#ffe0d8', '#3a0000', '#ff4a3a', 'shake'), cam: 'shake', sfx: { k: 'boom', notes: [-12, -5] } }),
    F('ron', 'sg_firearrows', '火矢の嵐', 'R', '☄', '#ff7a2a', { bg: { k: 'linear', c: ['#1a0800cc', '#4a1a00cc'] }, parts: [{ p: 'glyph', c: '#ff9a4a', g: '☄', m: 'fall' }, { p: 'meteor', c: '#ffb070', n: 6, at: 100 }], pt: { k: 'embers', n: 60 }, word: w('gothic', '#fff0d8', '#4a1000', '#ff7a2a', 'drop'), cam: 'shake', sfx: { k: 'boom', notes: [0, -5] } }),
    F('ron', 'sg_breach', '城門突破', 'SR', '🚪', '#c08050', { bg: { k: 'radial', c: ['#ffe0a0aa', '#2a1000ee'], a: 'zoom' }, parts: [{ p: 'glyph', c: '#d89a6a', g: '🚪', m: 'pop' }, { p: 'crack', c: '#ffe0b0', at: 300 }, { p: 'flash', c: '#ffffff', at: 450 }, { p: 'rays', c: '#ffe0b0', at: 500 }], pt: { k: 'sparks', c: '#ffd0a0', n: 60 }, word: w('brush', '#ffffff', '#3a1400', '#c08050', 'slam'), cam: 'zoom', sfx: { k: 'boom', notes: [-7, 0] } }),
    F('ron', 'sg_stomp', '巨人の踏みつけ', 'SR', '🦶', '#a07860', { bg: { k: 'vignette', c: ['#0a0604ee', '#3a2418'], a: 'flicker' }, parts: [{ p: 'smoke', c: '#8a7060', c2: '#3a2a20', n: 8 }, { p: 'glyph', c: '#c09878', g: '🦶', m: 'fall' }, { p: 'crack', c: '#e0b090', at: 350 }, { p: 'pulse', c: '#a07860', at: 400 }], pt: { k: 'shadow', n: 60 }, word: w('gothic', '#fff0e0', '#2a1408', '#a07860', 'slam'), cam: 'quake', sfx: { k: 'drum', notes: [-12, -12, -7] } }),
    F('ron', 'sg_titanfall', '巨人墜つ', 'SSR', '🗿', '#c0a880', { bg: { k: 'radial', c: ['#2a2018ee', '#000000ee'], a: 'zoom' }, parts: [{ p: 'smoke', c: '#8a7060', c2: '#3a2a20', n: 8 }, { p: 'giant', c: '#7a4a34', c2: '#ffb040' }, { p: 'eclipse', c: '#ffb060', at: 350 }, { p: 'rays', c: '#ffe0b0', at: 650 }, { p: 'crack', c: '#ffffff', at: 700 }], pt: { k: 'embers', c: '#ffd0a0', n: 90 }, word: w('brush', '#ffffff', '#1a1008', '#ffb060', 'zoom'), cam: 'quake', sfx: { k: 'boom', notes: [-12, -17] }, voice: '巨人、ここに墜つ。ロン！' }),
    F('ron', 'sg_bastion', '最後の砦', 'UR', '🏰', '#ff5a5a', { bg: { k: 'linear', c: ['#5a0a0aee', '#1a0a2aee'], a: 'pan' }, parts: [{ p: 'wall', c: '#6a2a1a', c2: '#1a0806' }, { p: 'glyph', c: '#ffb0a0', g: '🏰', m: 'rise' }, { p: 'pillar', c: '#ff8a7a', at: 250 }, { p: 'rays', c: '#ffd0c0', at: 500 }, { p: 'flash', c: '#ffffff', at: 750 }], pt: { k: 'embers', c: '#ff8a7a', n: 120 }, word: w('brush', '#ffffff', '#4a0000', '#ff5a5a', 'slam'), cam: 'quake', sfx: { k: 'choir', notes: [0, 3, 7, 12] }, voice: '最後の砦は、ここだ！ロン！' }),
    // リーチ
    F('riichi', 'sg_spyglass', '物見櫓', 'N', '🔭', '#c8b080', { bg: { k: 'linear', c: ['#3a3a5a44', 'transparent'] }, parts: [{ p: 'wall', c: '#8a6a4a', c2: '#2a1a10' }, { p: 'glyph', c: '#e0c890', g: '🔭', m: 'pop' }, { p: 'bands', c: '#ffffff' }], word: w('gothic', '#ffffff', '#3a2a10', '#c8b080', 'slam'), sfx: { k: 'whoosh' } }),
    F('riichi', 'sg_oath', '誓いの剣', 'N', '🗡', '#d0e0f0', { bg: { k: 'radial', c: ['#d0e0f033', 'transparent'] }, parts: [{ p: 'glyph', c: '#e8f0ff', g: '🗡', m: 'rise' }, { p: 'pillar', c: '#d0e0f0', at: 200 }], word: w('serif', '#ffffff', '#1a2a3a', '#d0e0f0', 'rise'), sfx: { k: 'chime', notes: [0, 7] } }),
    F('riichi', 'sg_wardrum', '出陣の太鼓', 'N', '🥁', '#d84a3a', { bg: { k: 'radial', c: ['#d84a3a33', 'transparent'], a: 'pulse' }, parts: [{ p: 'glyph', c: '#ff7a6a', g: '🥁', m: 'pulse' }], pt: { k: 'sparks', c: '#ffb0a0', n: 25 }, word: w('brush', '#fff0e8', '#4a0a00', '#d84a3a', 'shake'), sfx: { k: 'drum', notes: [0, 0, 0] } }),
    F('riichi', 'sg_vanguard', '先陣の旗', 'R', '🚩', '#e04040', { bg: { k: 'stripes', c: ['#5a0a0a55', '#8a1a1a55'], a: 'pan' }, parts: [{ p: 'glyph', c: '#ff6060', g: '🚩', m: 'sweep' }, { p: 'bands', c: '#ffd0d0', at: 150 }], pt: { k: 'wind', c: '#ffc0c0', n: 40 }, word: w('italic', '#ffffff', '#5a0a0a', '#e04040', 'stretch'), sfx: { k: 'whoosh' } }),
    F('riichi', 'sg_beacon', '狼煙台', 'R', '🔥', '#ff8a3a', { bg: { k: 'linear', c: ['#1a0a20cc', '#5a2a10cc'] }, parts: [{ p: 'smoke', c: '#d8c8b0', c2: '#8a7a6a', n: 7 }, { p: 'glyph', c: '#ffa050', g: '🔥', m: 'rise' }, { p: 'pillar', c: '#ffb070', at: 150 }], pt: { k: 'embers', n: 50 }, word: w('brush', '#fff0d8', '#4a1a00', '#ff8a3a', 'rise'), sfx: { k: 'rise', notes: [0, 7] } }),
    F('riichi', 'sg_gate', '開門', 'R', '⛩', '#c08a5a', { bg: { k: 'radial', c: ['#fff0c088', '#2a1808cc'], a: 'zoom' }, parts: [{ p: 'curtain', c: '#6a4a2a', c2: '#a07850' }, { p: 'glyph', c: '#ffe0b0', g: '🌄', m: 'pop', at: 250 }], pt: { k: 'light', c: '#fff0c0', n: 40 }, word: w('serif', '#ffffff', '#3a2008', '#c08a5a', 'zoom'), sfx: { k: 'boom', notes: [-5] } }),
    F('riichi', 'sg_sentinel', '城壁の守護者', 'SR', '🛡', '#9ab0d8', { bg: { k: 'linear', c: ['#0a1430ee', '#2a3a6aee'] }, parts: [{ p: 'glyph', c: '#d0e0ff', g: '🛡', m: 'rise' }, { p: 'hexes', c: '#9ab0d8', at: 200 }, { p: 'rays', c: '#d0e0ff', at: 450 }], pt: { k: 'light', c: '#d0e0ff', n: 50 }, word: w('serif', '#ffffff', '#0a1430', '#9ab0d8', 'slam'), sfx: { k: 'bell', notes: [0, 7, 12] } }),
    F('riichi', 'sg_thunderkeep', '雷雲の城', 'SR', '⛈', '#b0a0ff', { bg: { k: 'linear', c: ['#0a0520ee', '#2a2050ee'], a: 'flicker' }, parts: [{ p: 'glyph', c: '#d0c8ff', g: '⛈', m: 'pulse' }, { p: 'lightning', c: '#f0e8ff', n: 3, at: 200 }, { p: 'flash', c: '#ffffff', at: 300 }], word: w('gothic', '#ffffff', '#1a1040', '#b0a0ff', 'shake'), cam: 'shake', sfx: { k: 'zap', notes: [0, -5] } }),
    F('riichi', 'sg_shadow', '巨人の影', 'SSR', '👤', '#6a5a8a', { bg: { k: 'vignette', c: ['#000000ee', '#2a1a3a'], a: 'pulse' }, parts: [{ p: 'wall', c: '#8a6a4a', c2: '#2a1a10' }, { p: 'giant', c: '#7a4a34', c2: '#ffb040' }, { p: 'eclipse', c: '#ff6a4a', at: 300 }, { p: 'iris', c: '#000000', at: 650 }], pt: { k: 'shadow', n: 80 }, word: w('brush', '#f0e8ff', '#0a0010', '#8a7aaa', 'type'), cam: 'dolly', sfx: { k: 'drum', notes: [-12, -12, -7] }, voice: '影が城壁を覆う……リーチ。' }),
    F('riichi', 'sg_horizon', '地平の彼方', 'UR', '🌄', '#ffc060', { bg: { k: 'linear', c: ['#ff9a4aee', '#3a2a7aee'], a: 'pan' }, parts: [{ p: 'wall', c: '#8a6a4a', c2: '#2a1a10' }, { p: 'smoke', c: '#d8c8b0', c2: '#8a7a6a', n: 7 }, { p: 'glyph', c: '#ffe0a0', g: '🌄', m: 'rise' }, { p: 'rays', c: '#ffd890', at: 250 }, { p: 'rings', c: '#ffffff', n: 3, at: 500 }, { p: 'flash', c: '#ffffff', at: 750 }], pt: { k: 'feathers', n: 90 }, word: w('brush', '#ffffff', '#4a2000', '#ffc060', 'zoom'), cam: 'dolly', sfx: { k: 'choir', notes: [0, 7, 12, 16] }, voice: 'ここから反撃だ、リーチ！' }),
    // 供託棒
    S('sg_stone', '城壁の石', 'N', '🧱', '#c8b090', { pat: 'brick', body: ['#d8c8a8', '#8a7a60'], mark: '#5a4a38', anim: 'none' }),
    S('sg_rope', '麻縄', 'N', '🪢', '#c8a878', { pat: 'wood', body: ['#d8b888', '#b09060'], mark: '#7a5a30', g: '🪢', anim: 'none' }),
    S('sg_iron', '鉄の閂', 'N', '🔩', '#9aa0a8', { pat: 'plain', body: ['#c0c8d0', '#6a7078'], mark: '#2a3038', g: '🔩', anim: 'shine' }),
    S('sg_spear', '小槍', 'R', '🗡', '#d0e0f0', { pat: 'gold', body: ['#8a98a8', '#e8f0ff'], mark: '#3a4a5a', g: '🗡', anim: 'shine' }),
    S('sg_warflag', '戦旗', 'R', '🚩', '#e04040', { pat: 'stripes', body: ['#f0f0f0', '#d83a3a'], mark: '#1a1a1a', g: '🚩', anim: 'flow' }),
    S('sg_shieldline', '大盾の列', 'R', '🛡', '#8aa0c0', { pat: 'scale', body: ['#3a4a6a', '#a0b8d8'], mark: '#ffffff', g: '🛡', anim: 'none' }),
    S('sg_bone', '巨人の骨', 'SR', '🦴', '#f0e8d8', { pat: 'bone', body: ['#fffaf0', '#d8ccb8'], mark: '#8a7a60', anim: 'pulse', glow: '#fff0d0' }),
    S('sg_gaze', '巨人の眼', 'SR', '👁', '#ff4a3a', { pat: 'flame', body: ['#ff6a4a', '#5a0a0a'], mark: '#ffe0a0', g: '👁', glow: '#ff4a3a', anim: 'flicker' }),
    S('sg_crystal', '結晶の楔', 'SSR', '💠', '#b0a0ff', { pat: 'crystal', body: ['#e0d8ff', '#8a7aff'], mark: '#3a2a8a', g: '💠', glow: '#c0b0ff', anim: 'sparkle' }),
    S('sg_crown', '城塞王の紋', 'UR', '👑', '#ffd040', { pat: 'brick', body: ['#ffe8a0', '#b8860b'], mark: '#8a1a1a', g: '👑', glow: '#ffd040', anim: 'sparkle' }),
  ].map((f): ActionFx => ({ ...f, pool: 'shingeki' })),

  // ===================== 供託棒ガチャ（常設）追加スキン 100種 D-059 =====================
    S('crown_ruby', '紅玉の王冠', 'SR', '👑', '#c81a2a', { pat: 'gold', body: ['#b8860b', '#fff3b0'], mark: '#c81a2a', g: '👑', anim: 'shine' }),
    S('crown_sapphire', '蒼玉の王冠', 'SR', '👑', '#1a4ab8', { pat: 'plain', body: ['#e8f0ff', '#b8c8e8'], mark: '#1a4ab8', g: '👑', anim: 'shine' }),
    S('crown_onyx', '黒曜の王冠', 'SR', '👑', '#1a1a1a', { pat: 'galaxy', body: ['#0a0a14', '#3a3a4a'], mark: '#1a1a1a', g: '👑', anim: 'sparkle' }),
    S('crown_amethyst', '紫晶の王冠', 'SR', '👑', '#6a2ab8', { pat: 'marble', body: ['#f4eefc', '#b8a0d8'], mark: '#6a2ab8', g: '👑', anim: 'pulse' }),
    S('crown_garnet', '柘榴石の王冠', 'SR', '👑', '#ffe8c0', { pat: 'flame', body: ['#ffd08a', '#a01020'], mark: '#ffe8c0', g: '👑', glow: '#ff6a4a', anim: 'flicker' }),
    S('crown_cobalt', '群青の王冠', 'SSR', '👑', '#0a2a8a', { pat: 'crystal', body: ['#e0ecff', '#3a6ad8'], mark: '#0a2a8a', g: '👑', glow: '#8ab0ff', anim: 'shine' }),
    S('crown_violetwing', '紫翼の王冠', 'SSR', '👑', '#7a3ad8', { pat: 'gold', body: ['#5a2a9a', '#e8d8ff'], mark: '#7a3ad8', g: '👑', glow: '#c0a0ff', deco: 'wings', anim: 'sparkle' }),
    S('crown_pearlwing', '白翼の王冠', 'SSR', '👑', '#e0c080', { pat: 'plain', body: ['#ffffff', '#e8e4dc'], mark: '#e0c080', g: '👑', glow: '#ffffff', deco: 'wings', anim: 'pulse' }),
    S('crown_crimsonbat', '紅黒の王冠', 'UR', '👑', '#1a1a1a', { pat: 'galaxy', body: ['#1a0006', '#6a0a1a'], mark: '#1a1a1a', g: '👑', glow: '#ff2040', deco: 'bat', anim: 'flicker' }),
    S('crown_skywing', '天空の王冠', 'LR', '👑', '#3aa0ff', { pat: 'crystal', body: ['#f0fbff', '#7ac8ff'], mark: '#3aa0ff', g: '👑', glow: '#bfe8ff', deco: 'wings', anim: 'sparkle' }),
    S('sakura', '桜', 'SR', '🌸', '#ff7aa8', { pat: 'dots', body: ['#fff4f8', '#ffc0d8'], mark: '#ff7aa8', g: '🌸', anim: 'shine' }),
    S('kikyo', '青花', 'R', '🌼', '#3a5ad8', { pat: 'dots', body: ['#e8f0ff', '#6a8ae8'], mark: '#3a5ad8', g: '🌼', anim: 'none' }),
    S('kaede', '楓', 'R', '🍁', '#c8301a', { pat: 'wood', body: ['#ffe0c0', '#d85a2a'], mark: '#c8301a', g: '🍁', anim: 'none' }),
    S('icho', '銀杏', 'R', '🍂', '#c89a10', { pat: 'stripes', body: ['#fff6c8', '#e8c040'], mark: '#c89a10', g: '🍂', anim: 'none' }),
    S('fuji', '藤', 'SR', '🪻', '#7a4ac8', { pat: 'check', body: ['#f0e8ff', '#b090e0'], mark: '#7a4ac8', g: '🪻', glow: '#d0b8ff', anim: 'sparkle' }),
    S('take', '竹', 'R', '🎋', '#3a8a2a', { pat: 'stripes', body: ['#e8f8d8', '#7ac050'], mark: '#3a8a2a', g: '🎋', anim: 'flow' }),
    S('tsuki', '三日月', 'SR', '🌙', '#ffe680', { pat: 'galaxy', body: ['#0a1440', '#2a3a8a'], mark: '#ffe680', g: '🌙', anim: 'shine' }),
    S('taiyo', '太陽', 'SR', '🌞', '#ff9a2a', { pat: 'gold', body: ['#ff9a2a', '#fff0a0'], mark: '#ffffff', g: '🌞', glow: '#ffd040', anim: 'pulse' }),
    S('yukihana', '雪華', 'SR', '❄', '#4a9ae8', { pat: 'crystal', body: ['#f4fbff', '#a8dcff'], mark: '#4a9ae8', g: '❄', glow: '#d8f0ff', anim: 'sparkle' }),
    S('bara', '薔薇', 'SR', '🌹', '#b8102a', { pat: 'marble', body: ['#fff0f0', '#e8a0a8'], mark: '#b8102a', g: '🌹', glow: '#ff6a8a', anim: 'pulse' }),
    S('nikukyu', '肉球', 'N', '🐾', '#5a4a4a', { pat: 'plain', body: ['#ffffff', '#e8e8f0'], mark: '#5a4a4a', g: '🐾', anim: 'none' }),
    S('neko', 'ねこ', 'N', '🐱', '#f0a050', { pat: 'stripes', body: ['#fffaf0', '#e8e0d0'], mark: '#f0a050', g: '🐱', anim: 'none' }),
    S('inu', 'いぬ', 'N', '🐶', '#a06a30', { pat: 'dots', body: ['#fff4e0', '#e0b880'], mark: '#a06a30', g: '🐶', anim: 'none' }),
    S('kitsune', '狐面', 'R', '🦊', '#e05a1a', { pat: 'plain', body: ['#fff8e8', '#ffb050'], mark: '#e05a1a', g: '🦊', anim: 'shine' }),
    S('kitsune_aka', '紅狐面', 'R', '🦊', '#c81a1a', { pat: 'check', body: ['#ffffff', '#e04040'], mark: '#c81a1a', g: '🦊', anim: 'none' }),
    S('panda', 'パンダ', 'N', '🐼', '#1a1a1a', { pat: 'plain', body: ['#ffffff', '#d8d8d8'], mark: '#1a1a1a', g: '🐼', anim: 'none' }),
    S('pengin', 'ペンギン', 'N', '🐧', '#1a2a4a', { pat: 'stripes', body: ['#e8f4ff', '#3a5a8a'], mark: '#1a2a4a', g: '🐧', anim: 'none' }),
    S('kuma', 'くま', 'N', '🐻', '#6a4020', { pat: 'wood', body: ['#e8c8a0', '#a07040'], mark: '#6a4020', g: '🐻', anim: 'none' }),
    S('usagi', 'うさぎ', 'N', '🐰', '#ff8ab0', { pat: 'dots', body: ['#ffffff', '#ffd0e0'], mark: '#ff8ab0', g: '🐰', anim: 'none' }),
    S('hiyoko', 'ひよこ', 'N', '🐥', '#ffb020', { pat: 'plain', body: ['#fffbe0', '#ffe060'], mark: '#ffb020', g: '🐥', anim: 'none' }),
    S('kaeru', 'かえる', 'N', '🐸', '#3a9a2a', { pat: 'dots', body: ['#e8ffe0', '#7ad050'], mark: '#3a9a2a', g: '🐸', anim: 'none' }),
    S('shizuku', 'しずく', 'N', '💧', '#2a7ad8', { pat: 'wave', body: ['#e8f6ff', '#6ab8ff'], mark: '#2a7ad8', g: '💧', anim: 'none' }),
    S('buta', 'ぶた', 'N', '🐷', '#ff8aa8', { pat: 'plain', body: ['#fff0f4', '#ffc0d0'], mark: '#ff8aa8', g: '🐷', anim: 'pulse' }),
    S('ushi', 'うし', 'N', '🐮', '#ff8aa8', { pat: 'check', body: ['#ffffff', '#2a2a2a'], mark: '#ff8aa8', g: '🐮', anim: 'none' }),
    S('hitsuji', 'ひつじ', 'N', '🐑', '#a09080', { pat: 'marble', body: ['#fffdf6', '#e8e0d0'], mark: '#a09080', g: '🐑', anim: 'none' }),
    S('ookami', 'おおかみ', 'R', '🐺', '#2a3040', { pat: 'stripes', body: ['#c0c8d8', '#5a6478'], mark: '#2a3040', g: '🐺', anim: 'shine' }),
    S('tora', 'とら', 'R', '🐯', '#ff8a20', { pat: 'stripes', body: ['#ffc040', '#2a1a0a'], mark: '#ff8a20', g: '🐯', anim: 'none' }),
    S('raion', 'らいおん', 'R', '🦁', '#a0601a', { pat: 'gold', body: ['#c88a2a', '#ffe0a0'], mark: '#a0601a', g: '🦁', anim: 'none' }),
    S('zou', 'ぞう', 'N', '🐘', '#6a7a8a', { pat: 'plain', body: ['#e0e8f0', '#a8b8c8'], mark: '#6a7a8a', g: '🐘', anim: 'none' }),
    S('kirin', 'きりん', 'N', '🦒', '#a06a1a', { pat: 'dots', body: ['#fff0c0', '#d8a040'], mark: '#a06a1a', g: '🦒', anim: 'none' }),
    S('kinryu', '黄金竜', 'LR', '🐉', '#e0182b', { pat: 'gold', body: ['#b8860b', '#fff3b0'], mark: '#e0182b', g: '🐉', glow: '#ffd040', anim: 'sparkle' }),
    S('soryu', '蒼竜', 'SSR', '🐲', '#bfe8ff', { pat: 'wave', body: ['#0a2a6a', '#4a9aff'], mark: '#bfe8ff', g: '🐲', glow: '#4a9aff', anim: 'flow' }),
    S('sekiryu', '赤竜', 'SSR', '🐉', '#ffe0a0', { pat: 'flame', body: ['#ffb04a', '#a0101a'], mark: '#ffe0a0', g: '🐉', glow: '#ff4a2a', anim: 'flicker' }),
    S('hakuryu', '白竜', 'SSR', '🐲', '#7aa8d8', { pat: 'crystal', body: ['#ffffff', '#c8e0f0'], mark: '#7aa8d8', g: '🐲', glow: '#e0f4ff', anim: 'shine' }),
    S('kokuryu', '黒竜', 'UR', '🐉', '#a040ff', { pat: 'galaxy', body: ['#05050a', '#2a1a3a'], mark: '#a040ff', g: '🐉', glow: '#8a3aff', anim: 'pulse' }),
    S('hoou', '鳳凰', 'UR', '🦅', '#fff0c0', { pat: 'flame', body: ['#ffe08a', '#d82a1a'], mark: '#fff0c0', g: '🦅', glow: '#ff8a3a', deco: 'wings', anim: 'sparkle' }),
    S('aotori', '青い鳥', 'SSR', '🐦', '#1a5ad8', { pat: 'wave', body: ['#e8f6ff', '#4aa0ff'], mark: '#1a5ad8', g: '🐦', glow: '#8ac8ff', deco: 'wings', anim: 'shine' }),
    S('tenshi', '天使の翼', 'UR', '😇', '#ffcc33', { pat: 'gold', body: ['#fffbe8', '#ffe8a0'], mark: '#ffcc33', g: '😇', glow: '#ffffff', deco: 'wings', anim: 'sparkle' }),
    S('kurotsubasa', '黒翼', 'SSR', '🖤', '#2a2a2a', { pat: 'galaxy', body: ['#0a0a10', '#3a3a4a'], mark: '#2a2a2a', g: '🖤', glow: '#8a8aa0', deco: 'wings', anim: 'shine' }),
    S('maou', '魔王の翼', 'UR', '😈', '#ff2a4a', { pat: 'flame', body: ['#3a0010', '#8a0a2a'], mark: '#ff2a4a', g: '😈', glow: '#ff2040', deco: 'bat', anim: 'flicker' }),
    S('ken', '聖剣', 'SR', '⚔', '#3a6ad8', { pat: 'gold', body: ['#a8b8c8', '#ffffff'], mark: '#3a6ad8', g: '⚔', anim: 'shine' }),
    S('tate', '騎士の盾', 'R', '🛡', '#2a4a8a', { pat: 'plain', body: ['#e0e8f8', '#8aa0c8'], mark: '#2a4a8a', g: '🛡', anim: 'shine' }),
    S('kunai', '苦無', 'SR', '🗡', '#1a2030', { pat: 'crystal', body: ['#c8d0e0', '#4a5468'], mark: '#1a2030', g: '🗡', anim: 'pulse' }),
    S('kanmuri', '冠', 'SR', '👑', '#a06a00', { pat: 'check', body: ['#fff3b0', '#d8a020'], mark: '#a06a00', g: '👑', anim: 'none' }),
    S('juji', '十字', 'R', '✝', '#2a3a8a', { pat: 'plain', body: ['#f0f4ff', '#c0c8e0'], mark: '#2a3a8a', g: '✝', anim: 'shine' }),
    S('hoshigata', '導きの星', 'R', '✴', '#c89a10', { pat: 'stripes', body: ['#fffbe8', '#e8d080'], mark: '#c89a10', g: '✴', anim: 'shine' }),
    S('mahoujin', '魔法陣', 'UR', '🔯', '#e0c0ff', { pat: 'galaxy', body: ['#1a0a3a', '#6a3ad8'], mark: '#e0c0ff', g: '🔯', glow: '#b080ff', anim: 'sparkle' }),
    S('inyo', '陰陽', 'SSR', '☯', '#1a1a1a', { pat: 'plain', body: ['#ffffff', '#1a1a1a'], mark: '#1a1a1a', g: '☯', anim: 'pulse' }),
    S('tomoe', '巴', 'SR', '🌀', '#1a2a8a', { pat: 'wave', body: ['#e8f0ff', '#3a5ad8'], mark: '#1a2a8a', g: '🌀', anim: 'flow' }),
    S('sunadokei', '砂時計', 'SSR', '⏳', '#ffd060', { pat: 'gold', body: ['#5a3a8a', '#e8d0ff'], mark: '#ffd060', g: '⏳', anim: 'shine' }),
    S('spade', 'スペード', 'N', '♠', '#1a1a1a', { pat: 'plain', body: ['#ffffff', '#e0e0e0'], mark: '#1a1a1a', g: '♠', anim: 'shine' }),
    S('heart', 'ハート', 'N', '♥', '#e0182b', { pat: 'plain', body: ['#fff0f2', '#ffc0c8'], mark: '#e0182b', g: '♥', anim: 'pulse' }),
    S('diamond', 'ダイヤ', 'N', '♦', '#e0182b', { pat: 'check', body: ['#fff0f2', '#ffd0d8'], mark: '#e0182b', g: '♦', anim: 'none' }),
    S('club', 'クラブ', 'N', '♣', '#1a1a1a', { pat: 'dots', body: ['#ffffff', '#d8d8d8'], mark: '#1a1a1a', g: '♣', anim: 'none' }),
    S('dice', 'サイコロ', 'N', '🎲', '#e0182b', { pat: 'plain', body: ['#ffffff', '#e8e8e8'], mark: '#e0182b', g: '🎲', anim: 'none' }),
    S('chun', '中', 'R', '中', '#d0182b', { pat: 'plain', body: ['#fffdf6', '#e8e0cc'], mark: '#d0182b', g: '中', anim: 'shine' }),
    S('hatsu', '發', 'R', '發', '#1a8a3a', { pat: 'stripes', body: ['#f0fff4', '#c0e8c8'], mark: '#1a8a3a', g: '發', anim: 'none' }),
    S('ton', '東', 'R', '東', '#1a3a9a', { pat: 'wave', body: ['#eef4ff', '#b8c8f0'], mark: '#1a3a9a', g: '東', anim: 'none' }),
    S('nan', '南', 'R', '南', '#1a3a9a', { pat: 'dots', body: ['#eef4ff', '#b8c8f0'], mark: '#1a3a9a', g: '南', anim: 'none' }),
    S('sha', '西', 'R', '西', '#1a3a9a', { pat: 'check', body: ['#eef4ff', '#b8c8f0'], mark: '#1a3a9a', g: '西', anim: 'none' }),
    S('onpu', '音符', 'N', '🎵', '#3a2a00', { pat: 'gold', body: ['#e8d080', '#fff8d0'], mark: '#3a2a00', g: '🎵', anim: 'none' }),
    S('kigou', 'ト音記号', 'N', '🎼', '#ffe680', { pat: 'galaxy', body: ['#0a1430', '#2a3a6a'], mark: '#ffe680', g: '🎼', anim: 'none' }),
    S('kenban', '鍵盤', 'R', '🎹', '#3a3a3a', { pat: 'check', body: ['#ffffff', '#1a1a1a'], mark: '#3a3a3a', g: '🎹', anim: 'none' }),
    S('guitar', 'ギター', 'R', '🎸', '#5a2a10', { pat: 'wood', body: ['#ffd8a0', '#a05a2a'], mark: '#5a2a10', g: '🎸', anim: 'shine' }),
    S('violin', 'バイオリン', 'R', '🎻', '#3a1a08', { pat: 'wood', body: ['#e0a060', '#6a3010'], mark: '#3a1a08', g: '🎻', anim: 'pulse' }),
    S('trumpet', 'トランペット', 'R', '🎺', '#8a5a00', { pat: 'gold', body: ['#c89a2a', '#fff0b0'], mark: '#8a5a00', g: '🎺', anim: 'pulse' }),
    S('taiko', '太鼓', 'N', '🥁', '#8a1a0a', { pat: 'stripes', body: ['#fff0e0', '#d83a2a'], mark: '#8a1a0a', g: '🥁', anim: 'none' }),
    S('mic', 'マイク', 'N', '🎤', '#3a4458', { pat: 'plain', body: ['#e8ecf4', '#9aa4b8'], mark: '#3a4458', g: '🎤', anim: 'pulse' }),
    S('headphone', 'ヘッドホン', 'N', '🎧', '#e0f0ff', { pat: 'circuit', body: ['#0a1a30', '#4a8aff'], mark: '#e0f0ff', g: '🎧', anim: 'none' }),
    S('onpa', '音の波', 'R', '🔊', '#ffe0ff', { pat: 'circuit', body: ['#1a0a30', '#c04aff'], mark: '#ffe0ff', g: '🔊', glow: '#c04aff', anim: 'flow' }),
    S('kinkai', '金塊', 'N', '🪙', '#fff6c0', { pat: 'gold', body: ['#a87a0a', '#ffe680'], mark: '#fff6c0', g: '🪙', anim: 'none' }),
    S('kongou', '金剛石', 'SR', '💎', '#e8f8ff', { pat: 'crystal', body: ['#e8f8ff', '#5ab8ff'], mark: '#ffffff', g: '💎', glow: '#bfe8ff', anim: 'sparkle' }),
    S('suisho', '蒼水晶', 'SR', '🔷', '#0a2a8a', { pat: 'crystal', body: ['#e0f0ff', '#2a6ad8'], mark: '#0a2a8a', g: '🔷', glow: '#6ab0ff', anim: 'flow' }),
    S('takarabako', '宝箱', 'R', '🧰', '#ffd040', { pat: 'wood', body: ['#c88a4a', '#6a3a1a'], mark: '#ffd040', g: '🧰', anim: 'shine' }),
    S('zaiho', '財宝', 'SR', '💰', '#c81a2a', { pat: 'gold', body: ['#8a6a0a', '#ffe680'], mark: '#c81a2a', g: '💰', anim: 'sparkle' }),
    S('hiyaku', '秘薬', 'R', '🧪', '#6a2ab8', { pat: 'marble', body: ['#f4eaff', '#a070e0'], mark: '#6a2ab8', g: '🧪', anim: 'pulse' }),
    S('reiyaku', '霊薬', 'R', '⚗', '#2a0a0a', { pat: 'flame', body: ['#ffe0d0', '#e04a3a'], mark: '#2a0a0a', g: '⚗', anim: 'pulse' }),
    S('tokinotsubasa', '時の翼', 'SSR', '⌛', '#ffd060', { pat: 'gold', body: ['#3a2a6a', '#fff0c0'], mark: '#ffd060', g: '⌛', glow: '#fff0c0', deco: 'wings', anim: 'pulse' }),
    S('madousho', '魔導書', 'SR', '📖', '#ffd060', { pat: 'galaxy', body: ['#1a0a3a', '#5a2a8a'], mark: '#ffd060', g: '📖', anim: 'shine' }),
    S('makimono', '巻物', 'R', '📜', '#8a5a20', { pat: 'wood', body: ['#fff4d8', '#d8b880'], mark: '#8a5a20', g: '📜', anim: 'none' }),
    S('rocket', 'ロケット', 'R', '🚀', '#2a3a8a', { pat: 'stripes', body: ['#ffffff', '#e04a6a'], mark: '#2a3a8a', g: '🚀', anim: 'flow' }),
    S('hikouki', '飛行機', 'R', '✈', '#2a6ad8', { pat: 'wave', body: ['#f0f8ff', '#8ac8ff'], mark: '#2a6ad8', g: '✈', anim: 'shine' }),
    S('checker', 'チェッカー', 'N', '🏁', '#e0182b', { pat: 'check', body: ['#ffffff', '#1a1a1a'], mark: '#e0182b', g: '🏁', anim: 'none' }),
    S('ikari', '錨', 'N', '⚓', '#0a1a3a', { pat: 'wave', body: ['#e8f0ff', '#2a4a8a'], mark: '#0a1a3a', g: '⚓', anim: 'shine' }),
    S('kaji', '舵輪', 'R', '☸', '#ffd060', { pat: 'wood', body: ['#3a2a1a', '#c8a060'], mark: '#ffd060', g: '☸', anim: 'none' }),
    S('rashinban', '羅針盤', 'R', '🧭', '#8a5a20', { pat: 'marble', body: ['#fff8e8', '#c8b890'], mark: '#8a5a20', g: '🧭', anim: 'shine' }),
    S('chikyu', '地球', 'SSR', '🌍', '#e0f4ff', { pat: 'wave', body: ['#0a3a8a', '#3ab86a'], mark: '#e0f4ff', g: '🌍', glow: '#6ac8ff', anim: 'flow' }),
    S('wakusei', '惑星', 'SSR', '🪐', '#ffd080', { pat: 'galaxy', body: ['#0a0630', '#3a2a8a'], mark: '#ffd080', g: '🪐', anim: 'flow' }),
    S('jinkoueisei', '人工衛星', 'SR', '🛰', '#0a1430', { pat: 'circuit', body: ['#0a1430', '#6ab0ff'], mark: '#ffffff', g: '🛰', anim: 'sparkle' }),
    S('hoshi', '一番星', 'N', '⭐', '#d8a020', { pat: 'gold', body: ['#d8a020', '#fff4b0'], mark: '#ffffff', g: '⭐', anim: 'sparkle' }),
].map((f): ActionFx => (f.category === 'stick' && f.acquisition === 'gacha' && !f.pool ? { ...f, pool: 'stick' } : f)); // 進撃以外の供託棒は「供託棒ガチャ」で排出

/** 重複時の演出ポイント（FP）と交換所の必要FP */
export const FX_DUP_POINTS: Record<Rarity, number> = { N: 5, R: 10, SR: 30, SSR: 80, UR: 200, LR: 500 };
export const FX_EXCHANGE_COST: Record<Rarity, number> = { N: 20, R: 50, SR: 150, SSR: 400, UR: 1000, LR: 2500 };
/** 演出のガチャプール（恒常 'actionfx' / 期間限定） */
export const fxPool = (f: { pool?: string }) => f.pool ?? 'actionfx';
/** プールごと・カテゴリごとの演出数 */
const each = (n: number, cats: FxCategory[]) => Object.fromEntries(cats.map((c) => [c, n])) as Partial<Record<FxCategory, number>>;
export const FX_POOL_SIZE: Record<string, Partial<Record<FxCategory, number>>> = {
  actionfx: each(20, ['pon', 'chi', 'kan', 'tsumo', 'ron', 'riichi']),
  shingeki: each(10, FX_CATEGORIES.filter((c) => c !== 'other')),
  stick: { stick: 120 },
};
export const fxById = (id: string) => ACTION_FX.find((x) => x.id === id);
export const defaultFx = (c: FxCategory) => `fx_${c}_std`;

export function validateActionFx() {
  const ids = new Set<string>();
  for (const f of ACTION_FX) {
    if (ids.has(f.id)) throw new Error(`duplicate fx id ${f.id}`);
    ids.add(f.id);
    if (!FX_CATEGORIES.includes(f.category)) throw new Error(`bad fx category ${f.id}`);
    if ((f.category === 'stick') !== !!f.stick) throw new Error(`stick skin mismatch ${f.id}`);
    if (f.stick && (!STICK_PATTERNS.includes(f.stick.pat) || !STICK_ANIMS.includes(f.stick.anim) || (f.stick.deco && !STICK_DECOS.includes(f.stick.deco)))) throw new Error(`bad stick skin ${f.id}`);
  }
  for (const c of FX_CATEGORIES) {
    for (const [pool, size] of Object.entries(FX_POOL_SIZE)) {
      const want = size[c] ?? 0;
      const n = ACTION_FX.filter((f) => f.category === c && f.acquisition === 'gacha' && fxPool(f) === pool).length;
      if (n !== want) throw new Error(`category ${c} must have ${want} gacha fx in pool ${pool} (has ${n})`);
    }
    if (!fxById(defaultFx(c))) throw new Error(`missing default fx for ${c}`);
  }
  // 同一カテゴリ内で「色違いだけ」の重複を禁止（部品構成と粒子の組み合わせが一意）
  for (const c of FX_CATEGORIES) {
    const sig = new Set<string>();
    for (const f of ACTION_FX.filter((x) => x.category === c)) {
      const s = fxSignature(f);
      if (sig.has(s)) throw new Error(`fx ${f.id} duplicates another design in ${c}`);
      sig.add(s);
    }
  }
}

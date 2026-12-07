import { catalog, refreshCatalogSoon, settings } from '../api';
import type { Rarity } from '../gacha/types';

/**
 * 麻雀アクション演出のデータ（サーバーのカタログ /api/catalog の actionFx をそのまま使う）。
 * 再生処理（ActionFxPlayer）はレシピを解釈するだけなので、演出の追加はサーバー側のデータ追加のみで完結する。
 */
/** other＝その他（D-070: 役満・数え役満の和了時にツモ/ロン演出の代わりに再生） */
export type FxCategory = 'pon' | 'chi' | 'kan' | 'tsumo' | 'ron' | 'riichi' | 'stick' | 'other';
export const FX_CATEGORIES: FxCategory[] = ['pon', 'chi', 'kan', 'tsumo', 'ron', 'riichi', 'stick', 'other'];
export const FX_WORD: Record<FxCategory, string> = { pon: 'ポン', chi: 'チー', kan: 'カン', tsumo: 'ツモ', ron: 'ロン', riichi: 'リーチ', stick: '供託棒', other: 'その他' };
/** カテゴリの表示名（「〇〇演出」/「供託棒スキン」） */
export const fxKindLabel = (c: FxCategory) => (c === 'stick' ? '供託棒スキン' : `${FX_WORD[c]}演出`);
export interface StickSkin { pat: string; body: [string, string]; mark: string; g?: string; glow?: string; anim: string; deco?: 'wings' | 'bat' }

export interface FxPart { p: string; c: string; c2?: string; g?: string; n?: number; at?: number; m?: string }
export interface FxRecipe {
  dur: number;
  bg: { k: string; c: string[]; a?: string };
  parts: FxPart[];
  pt?: { k: string; c?: string; n?: number; rainbow?: boolean };
  word: { f: string; fill: string; stroke: string; glow: string; m: string };
  cam?: string;
  sfx: { k: string; notes?: number[] };
  cut?: boolean;
  voice?: string;
}
export interface FxDef { id: string; name: string; category: FxCategory; rarity: Rarity; icon: string; color: string; recipe: FxRecipe; acquisition: 'default' | 'gacha'; version: string; stick?: StickSkin; pool?: string; anim?: string; published?: boolean }

/** カタログ未取得時でも必ず再生できる組み込みの標準演出 */
const BUILTIN = (c: FxCategory): FxDef => ({
  id: `fx_${c}_std`, name: '標準', category: c, rarity: 'N', icon: c === 'other' ? '✦' : FX_WORD[c][0], color: '#8ab0ff', acquisition: 'default', version: 'builtin',
  recipe: { dur: c === 'tsumo' || c === 'ron' ? 1600 : 800, bg: { k: 'none', c: [] }, parts: [], word: { f: 'gothic', fill: '#fff', stroke: '#1a1240', glow: c === 'ron' ? '#ff4060' : '#60c0ff', m: 'slam' }, sfx: { k: 'whoosh' }, cut: c === 'tsumo' || c === 'ron' },
});

export function fxList(): FxDef[] { return (catalog.value?.actionFx?.items ?? []) as FxDef[]; }
export function fxGet(id: string | null | undefined): FxDef | undefined { return id ? fxList().find((f) => f.id === id) : undefined; }

/** 最低限の構造検証（壊れたデータは標準演出へフォールバック） */
export function validRecipe(r: unknown): r is FxRecipe {
  const x = r as FxRecipe;
  return !!x && typeof x.dur === 'number' && x.dur > 0 && x.dur < 10000 && !!x.bg && Array.isArray(x.parts) && !!x.word && !!x.sfx;
}

/** 装備IDから再生する演出を決める（未設定・未知・カテゴリ不一致・破損データは標準） */
export function resolveFx(id: string | null | undefined, cat: FxCategory): FxDef {
  const f = fxGet(id);
  // 公開直後の麻雀演出（D-070）が古いカタログに無い場合は再取得（今回は標準で再生し、次回から反映）
  if (!f && id?.startsWith('fx_anim_')) refreshCatalogSoon();
  if (cat === 'stick') return f && f.category === 'stick' && f.stick?.body ? f : (fxGet('fx_stick_std') ?? BUILTIN('stick'));
  if (f && f.category === cat && validRecipe(f.recipe)) return f;
  const std = fxGet(`fx_${cat}_std`);
  return std && validRecipe(std.recipe) ? std : BUILTIN(cat);
}

/** 副露種別 → 演出カテゴリ */
export const meldCategory = (t: string): FxCategory => (t === 'chi' ? 'chi' : t === 'pon' ? 'pon' : 'kan');

/** 軽量モード（設定 or 視差効果を減らす） */
export const fxLight = () => settings.value.afxLight || settings.value.reduceMotion;

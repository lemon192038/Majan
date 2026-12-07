import type { AnimDef } from '../anim/AnimPlayer';
import type { RevealItem } from './types';

/**
 * ガチャ演出と管理者作成アニメーションの連動（D-066）。抽選結果はサーバー確定済みで、ここは見た目の選択のみ。
 * 公開中（カタログに配信済み）のアニメーションだけを使い、見つからなければ標準演出に戻す。
 */
export interface GachaAnims { start: AnimDef | null; result: AnimDef | null; item: (it: RevealItem) => AnimDef | null }
/** ガチャ内の最大再生時間（ms）。長すぎる設定でも進行が止まらないようにする */
export const GACHA_ANIM_MAX = 60000;

export function gachaAnims(cat: any, bannerId: string): GachaAnims {
  const list: AnimDef[] = cat?.animations ?? [];
  // 麻雀演出（kind=mahjong）はガチャでは使わない（D-069）
  const get = (id: string | null | undefined) => (id ? list.find((a) => a.id === id && (a as any).kind !== 'mahjong') ?? null : null);
  const b = (cat?.banners ?? []).find((x: any) => x.id === bannerId);
  const cfg = b?.anims ?? {};
  return {
    start: get(cfg.start),
    result: get(cfg.result),
    /** 優先順位: キャラ専用登場 > ガチャのレアリティ別 > レアリティ設定の登場演出（独自レアリティ→基準レアリティの順） */
    item: (it) => {
      if (it.kind === 'actionfx') return get(cfg.byRarity?.[it.rarity]);
      const ch = (cat?.characters ?? []).find((c: any) => c.id === it.charId);
      const rid: string = (it.kind === 'character' && ch?.rarityId) || it.rarity;
      const rar = (id: string) => (cat?.rarities ?? []).find((r: any) => r.id === id)?.introAnim;
      return (it.kind === 'character' ? get(ch?.fx?.introAnim) : null) ?? get(cfg.byRarity?.[rid]) ?? get(cfg.byRarity?.[it.rarity]) ?? get(rar(rid)) ?? get(rar(it.rarity));
    },
  };
}

/** ガチャ演出の共通型。抽選結果はサーバーが確定したものだけを扱う（演出は表示のみ）。 */
export type Rarity = 'N' | 'R' | 'SR' | 'SSR' | 'UR' | 'LR';
export const RANK: Record<Rarity, number> = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4, LR: 5 };
export const BY_RANK: Rarity[] = ['N', 'R', 'SR', 'SSR', 'UR', 'LR'];
export type Quality = 'low' | 'mid' | 'high';

export interface PullItem { itemId: string; rarity: Rarity; isNew: boolean; points: number; slot: 'normal' | 'guaranteed' | 'pity' }
export interface RevealItem extends PullItem {
  kind: 'character' | 'costume' | 'actionfx';
  /** アクション演出のID（kind=actionfx） */
  fxId?: string;
  charId: string;
  name: string;
  /** 衣装名など */
  sub?: string;
  world: string;
  attribute: string;
}
/** test: 管理者テスト抽選（D-067）の対象設定。指定時は CC・所持品を変えない */
export interface PullRequest { bannerId: string; count: 1 | 10; free: boolean; key: string; test?: any }
export interface PullResponse { results: PullItem[]; bannerId: string; recovered?: boolean; cc?: number; ep?: number; fp?: number }

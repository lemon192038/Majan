import type { AnimDef } from './AnimPlayer';

/** 麻雀アクションへの自動挿入（D-064）。見た目だけの演出で、対局結果・公平性には一切影響しない */
export type AnimAction = 'pon' | 'chi' | 'kan' | 'riichi' | 'tsumo' | 'ron' | 'special';
export interface AutoAnim extends AnimDef {
  status?: string;
  kind?: 'gacha' | 'mahjong';
  auto?: { on: boolean; actions: string[]; timing: 'start' | 'replace'; priority: number; random: boolean; gachas: string[]; chars: string[] };
}
/** 対局テンポ維持のための最大再生時間（ms）。超える分は打ち切る（タップでも飛ばせる） */
export const AUTO_MAX_MS: Record<AnimAction, number> = { pon: 2500, chi: 2500, kan: 3000, riichi: 3000, tsumo: 5000, ron: 5000, special: 8000 };

/**
 * 条件に合う公開アニメーションを1つ選ぶ。優先順位が最大のものの中から、random 指定ならランダム、そうでなければ登録順の先頭。
 * chars が空なら全キャラクター対象。
 */
export function pickAuto(list: AutoAnim[] | undefined, action: AnimAction, charId: string | null | undefined, rnd: () => number = Math.random): AutoAnim | null {
  const c = (list ?? []).filter((a) => (a.kind ?? 'mahjong') === 'mahjong' && a.auto?.on && (a.status ?? 'published') === 'published' && a.auto.actions.includes(action)
    && (!a.auto.chars.length || (!!charId && a.auto.chars.includes(charId))));
  if (!c.length) return null;
  const top = Math.max(...c.map((a) => a.auto!.priority));
  const best = c.filter((a) => a.auto!.priority === top);
  return best.some((a) => a.auto!.random) ? best[Math.floor(rnd() * best.length)] : best[0];
}

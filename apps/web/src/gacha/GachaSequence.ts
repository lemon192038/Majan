import { RANK, Rarity, BY_RANK, RevealItem, Quality } from './types';
import { RARITY_FX, maxRarity, needsMovieInTen } from './RarityEffectManager';
import { GACHA_ANIM_MAX } from './customAnims';

/**
 * 抽選結果（確定済み）から演出の流れを組み立てる。
 * - 表示は必ず実際の結果と一致: 昇格演出は「低い色→実際の色」のみで、実際より高い色は出さない。
 * - 乱数は結果のキーから決まる（再接続・再表示でも同じ演出）。
 */
export type Step =
  | { k: 'intro' } | { k: 'space' } | { k: 'circle' } | { k: 'converge' } | { k: 'burst' }
  | { k: 'transcend' }
  | { k: 'movie'; i: number }
  | { k: 'flip'; i: number }
  /** 立ち絵の表示（D-085: 結果は1体ずつ立ち絵で見せる） */
  | { k: 'show'; i: number }
  /** 管理者作成アニメーション（D-066）。i があればそのアイテムの登場演出 */
  | { k: 'custom'; id: string; dur: number; i?: number }
  | { k: 'result' };

export type Hidden = null | 'starfall' | 'eclipse' | 'blackcat';

export interface Plan {
  count: number;
  top: Rarity;
  /** 収束時に最初に見せる色（昇格演出がなければ top と同じ） */
  shown: Rarity;
  promote: boolean;
  confirm: null | 'SSR' | 'UR' | 'LR';
  hidden: Hidden;
  steps: Step[];
}

export function seedFrom(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function rng(seed: number) {
  let a = seed || 1;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export interface PlanAnims { start?: { id?: string; dur: number } | null; result?: { id?: string; dur: number } | null; item?: (it: RevealItem) => { id?: string; dur: number } | null }
const cstep = (a: { id?: string; dur: number }, i?: number): Step => ({ k: 'custom', id: a.id ?? '', dur: a.dur, ...(i === undefined ? {} : { i }) });

export function buildPlan(items: RevealItem[], key: string, anims: PlanAnims = {}): Plan {
  const r = rng(seedFrom(key));
  const top = maxRarity(items);
  const tr = RANK[top];
  // 昇格演出: SR以上で一定確率（LRは高確率）。必ず1段階下から実際のレアリティへ
  const promote = tr >= RANK.SR && r() < (top === 'LR' ? 0.6 : 0.35);
  const shown = promote ? BY_RANK[tr - 1] : top;
  const confirm = tr >= RANK.SSR ? (top as 'SSR' | 'UR' | 'LR') : null;
  let hidden: Hidden = null;
  const highs = items.filter((x) => RANK[x.rarity] >= RANK.SSR).length;
  const roll = r();
  if (top === 'LR' && roll < 0.5) hidden = 'eclipse';
  else if (items.length >= 10 && highs >= 3) hidden = 'starfall';
  else if (roll > 0.975) hidden = 'blackcat';
  const steps: Step[] = [{ k: 'intro' }, { k: 'space' }, { k: 'circle' }];
  if (anims.start) steps.push(cstep(anims.start));
  steps.push({ k: 'converge' });
  if (top === 'LR') steps.push({ k: 'transcend' });
  steps.push({ k: 'burst' });
  // 登場（D-085）: 1体ずつ立ち絵を表示。演出のあるアイテムは演出を再生。
  // 所持済み・この募集で既に出たアイテムは演出なしで立ち絵だけ（サーバーの isNew は付与順に判定済み。テスト抽選用に手元でも重複を判定）
  const seen = new Set<string>();
  items.forEach((it, i) => {
    const dup = !it.isNew || seen.has(it.itemId);
    seen.add(it.itemId);
    const a = dup ? null : anims.item?.(it);
    if (a) steps.push(cstep(a, i));
    else if (!dup && (items.length === 1 || needsMovieInTen(it))) steps.push({ k: 'movie', i });
    else steps.push({ k: 'show', i });
  });
  if (anims.result) steps.push(cstep(anims.result));
  steps.push({ k: 'result' });
  return { count: items.length, top, shown, promote, confirm, hidden, steps };
}

/** 各ステップの標準時間(ms)。品質 low は短縮。0 は自動で進まない */
export function stepMs(step: Step, plan: Plan, items: RevealItem[], q: Quality): number {
  const k = q === 'low' ? 0.7 : 1;
  switch (step.k) {
    case 'intro': return 650 * k;
    case 'space': return 1300 * k;
    case 'circle': return 1500 * k;
    case 'converge': return (plan.promote ? 2600 : 1800) * k + (plan.confirm ? 700 : 0);
    case 'transcend': return (plan.hidden === 'eclipse' ? 3200 : 2400) * k;
    case 'burst': return 650 * k;
    case 'movie': return RARITY_FX[items[step.i].rarity].movieMs * (q === 'low' ? 0.8 : 1);
    case 'show': return ({ N: 800, R: 900, SR: 1200, SSR: 1600, UR: 2000, LR: 2200 } as Record<string, number>)[items[step.i].rarity] * k;
    case 'flip': return (RANK[items[step.i].rarity] >= RANK.SSR ? 900 : RANK[items[step.i].rarity] >= RANK.SR ? 560 : 340) * k;
    case 'custom': return Math.min(step.dur, GACHA_ANIM_MAX);
    case 'result': return 0;
  }
}

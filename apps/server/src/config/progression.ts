/** 段位・ミッション・ログイン報酬・CC報酬の設定（仮値。docs/DECISIONS.md D-023, D-029〜） */

export interface Tier { name: string; promoteAt: number; start: number; lossOnLast: number; canDemote: boolean }

const T = (name: string, promoteAt: number, lossOnLast: number, canDemote: boolean): Tier => ({ name, promoteAt, start: Math.floor(promoteAt / 2), lossOnLast, canDemote });

export const TIERS: Tier[] = [
  T('新人', 20, 0, false), T('見習い', 40, 0, false),
  ...['10級', '9級', '8級', '7級', '6級', '5級', '4級', '3級', '2級', '1級'].map((n, i) => T(n, 60 + i * 10, Math.floor(i / 2) * 5, false)),
  ...['初段', '二段', '三段', '四段', '五段', '六段', '七段', '八段', '九段'].map((n, i) => T(n, 400 + i * 200, 60 + i * 15, true)),
  T('雀聖', 3000, 200, true), T('雀帝', 4000, 230, true), { name: '雀神', promoteAt: Infinity, start: 2000, lossOnLast: 260, canDemote: true },
];

/** 順位ごとの基本ポイント（東南戦）。東風戦は 0.6 倍 */
export const RANK_BASE: Record<3 | 4, number[]> = { 4: [50, 20, 0, 0], 3: [50, 0, 0] };

/** 段位ポイント計算: 順位基本 + 素点/1000（半分） − ラス時の段位別減点 */
export function rankPointDelta(players: 3 | 4, length: 'tonpuu' | 'hanchan', rank: number, points: number, returnPoints: number, tier: number, cfg?: { base4: number[]; base3: number[]; tonpuuMult: number }): number {
  const mult = length === 'tonpuu' ? (cfg?.tonpuuMult ?? 0.6) : 1;
  const base = cfg ? (players === 4 ? cfg.base4 : cfg.base3) : RANK_BASE[players];
  let d = base[rank - 1] * mult + Math.round((points - returnPoints) / 2000);
  if (rank === players) d -= TIERS[tier].lossOnLast * mult;
  return Math.round(d);
}

export function applyRankPoints(tier: number, points: number, delta: number): { tier: number; points: number; change: 'up' | 'down' | null } {
  let p = points + delta;
  const t = TIERS[tier];
  if (p >= t.promoteAt && tier < TIERS.length - 1) return { tier: tier + 1, points: TIERS[tier + 1].start, change: 'up' };
  if (p < 0) {
    if (t.canDemote && tier > 0) return { tier: tier - 1, points: TIERS[tier - 1].start, change: 'down' };
    p = 0;
  }
  return { tier, points: p, change: null };
}

export const CURRENT_SEASON = '2026S1';

export type MissionEvent = 'game' | 'riichi' | 'win' | 'friendGame' | 'cpuGame' | 'rankGame';
export interface MissionDef { id: string; period: 'daily' | 'weekly' | 'long'; name: string; event: MissionEvent | 'allDaily' | 'allWeekly' | 'characters'; target: number; reward: number }

export const MISSIONS: MissionDef[] = [
  { id: 'd_game1', period: 'daily', name: '対局1回', event: 'game', target: 1, reward: 50 },
  { id: 'd_game2', period: 'daily', name: '対局2回', event: 'game', target: 2, reward: 50 },
  { id: 'd_riichi', period: 'daily', name: 'リーチ1回', event: 'riichi', target: 1, reward: 30 },
  { id: 'd_win', period: 'daily', name: '和了1回', event: 'win', target: 1, reward: 50 },
  { id: 'd_all', period: 'daily', name: 'デイリー全達成', event: 'allDaily', target: 4, reward: 100 },
  { id: 'w_game10', period: 'weekly', name: '対局10回', event: 'game', target: 10, reward: 300 },
  { id: 'w_game20', period: 'weekly', name: '対局20回', event: 'game', target: 20, reward: 300 },
  { id: 'w_friend3', period: 'weekly', name: '友人戦3回', event: 'friendGame', target: 3, reward: 200 },
  { id: 'w_cpu5', period: 'weekly', name: 'CPU戦5回', event: 'cpuGame', target: 5, reward: 200 },
  { id: 'w_all', period: 'weekly', name: 'ウィークリー全達成', event: 'allWeekly', target: 4, reward: 500 },
  { id: 'l_game100', period: 'long', name: '対局100回', event: 'game', target: 100, reward: 1000 },
  { id: 'l_game500', period: 'long', name: '対局500回', event: 'game', target: 500, reward: 2000 },
  { id: 'l_game1000', period: 'long', name: '対局1000回', event: 'game', target: 1000, reward: 3000 },
  { id: 'l_chara10', period: 'long', name: 'キャラクター10人獲得', event: 'characters', target: 10, reward: 500 },
  { id: 'l_win50', period: 'long', name: '通算50回和了', event: 'win', target: 50, reward: 500 },
];

export const GAME_COMPLETE_REWARD = 30;
/** 対局完了報酬の1日上限回数（放置・周回対策） */
export const GAME_REWARD_DAILY_CAP = 40;
export const LOGIN_DAILY = 100;
/** 30日サイクルの特別報酬 */
export function loginBonusFor(day: number, daily = LOGIN_DAILY): { cc: number; costume?: string } {
  if (day === 30) return { cc: daily, costume: 'rino_anniv' };
  if (day % 7 === 0) return { cc: daily + 300 };
  return { cc: daily };
}
export const FRIEND_LIMIT = 200;
export const INITIAL_CC = 3000;

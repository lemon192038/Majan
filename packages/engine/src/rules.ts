/** 採用ルール設定。値の根拠は docs/DECISIONS.md を参照。 */
export interface RuleConfig {
  players: 3 | 4;
  /** 'tonpuu' 東風戦 / 'hanchan' 東南戦 */
  length: 'tonpuu' | 'hanchan';
  startPoints: number;
  returnPoints: number;
  /** 順位ウマ（千点単位, 1位から） */
  uma: number[];
  aka: boolean;
  kuitan: boolean;
  /** true なら喰い替えを許可 */
  kuikae: boolean;
  abortiveDraws: boolean;
  /** 'atamahane' 頭ハネ / 'double' ダブロン可(三家和は流局) */
  multiRon: 'atamahane' | 'double';
  doubleYakuman: boolean;
  kazoeYakuman: boolean;
  doubleWindPairFu: 2 | 4;
  nagashiMangan: boolean;
  tobi: boolean;
  /** 本場1本あたりの総額 */
  honbaValue: number;
  /** 流局時の聴牌料総額 */
  notenPenalty: number;
  /** オーラス親トップで自動終了 */
  agariYame: boolean;
}

export const DEFAULT_RULES_4P: RuleConfig = {
  players: 4, length: 'hanchan', startPoints: 25000, returnPoints: 30000, uma: [20, 10, -10, -20],
  aka: true, kuitan: true, kuikae: false, abortiveDraws: true, multiRon: 'atamahane',
  doubleYakuman: false, kazoeYakuman: true, doubleWindPairFu: 4, nagashiMangan: true, tobi: false,
  honbaValue: 300, notenPenalty: 3000, agariYame: true,
};

export const DEFAULT_RULES_3P: RuleConfig = {
  ...DEFAULT_RULES_4P, players: 3, startPoints: 35000, returnPoints: 40000, uma: [15, 0, -15], notenPenalty: 2000,
};

export function makeRules(players: 3 | 4, overrides: Partial<RuleConfig> = {}): RuleConfig {
  const base = players === 3 ? DEFAULT_RULES_3P : DEFAULT_RULES_4P;
  const r = { ...base, ...overrides, players };
  validateRules(r);
  return r;
}

export function validateRules(r: RuleConfig) {
  if (r.uma.length !== r.players) throw new Error('uma length must equal players');
  if (r.uma.reduce((a, b) => a + b, 0) !== 0) throw new Error('uma must sum to 0');
  if (r.returnPoints < r.startPoints) throw new Error('returnPoints must be >= startPoints');
}

/** CPU 難易度（24段階）と性格の設定。難易度名・数値は設定値として変更可能。 */

export const LEVEL_NAMES = [
  '超初心者', '初心者', '初心者上位', '初級', '初級上位', '初中級', '中級', '中級上位', '中上級', '上級入口',
  '上級', '上級上位', '高段者入口', '高段者', '高段者上位', '強豪', '強豪上位', '最高峰入口', '最高峰', '最上位',
  '雀聖級', '雀帝級', '雀神級', '伝説',
];
export const MAX_LEVEL = LEVEL_NAMES.length;

export interface LevelParams {
  level: number;
  /** 評価ノイズの大きさ */
  noise: number;
  /** 最善以外を選ぶ確率 */
  mistakeRate: number;
  /** 受け入れ枚数を考慮 */
  useUkeire: boolean;
  /** 見えている牌を受け入れ計算から除外 */
  useVisible: boolean;
  /** 打点評価 */
  valueAware: boolean;
  /** 守備モデル 0=なし 1=現物 2=筋 3=壁・字牌枚数・副露者警戒 */
  defenseModel: 0 | 1 | 2 | 3;
  /** 2段階先の受け入れ（好形）評価 */
  twoStep: boolean;
  /** 順位・オーラス条件 */
  placementAware: boolean;
  /** リーチ/ダマ判断 */
  riichiJudgment: boolean;
}

export function levelParams(level: number): LevelParams {
  const L = Math.max(1, Math.min(MAX_LEVEL, Math.round(level)));
  const t = (L - 1) / (MAX_LEVEL - 1); // 0..1
  return {
    level: L,
    noise: Math.max(0, 60 * (1 - t) * (1 - t)),
    mistakeRate: Math.max(0, 0.3 * (1 - t * 1.6)),
    useUkeire: L >= 3,
    useVisible: L >= 8,
    valueAware: L >= 6,
    defenseModel: L >= 16 ? 3 : L >= 10 ? 2 : L >= 5 ? 1 : 0,
    twoStep: L >= 17,
    placementAware: L >= 13,
    riichiJudgment: L >= 10,
  };
}

export type PersonalityId =
  | 'attack' | 'defense' | 'balance' | 'speed' | 'value' | 'riichi' | 'call' | 'menzen' | 'careful' | 'comeback' | 'stable' | 'quirky';

export interface Personality {
  id: PersonalityId;
  name: string;
  description: string;
  /** 速度（受け入れ）重み */
  speed: number;
  /** 打点重み */
  value: number;
  /** 守備重み */
  defense: number;
  /** リーチ積極性 (0..1) */
  riichiBias: number;
  /** 鳴き積極性 (0..2) */
  callBias: number;
  /** 順位状況で高打点を狙う */
  comeback: number;
}

const P = (id: PersonalityId, name: string, description: string, w: Omit<Personality, 'id' | 'name' | 'description'>): Personality => ({ id, name, description, ...w });

export const PERSONALITIES: Record<PersonalityId, Personality> = {
  attack: P('attack', '攻撃型', '打点と和了を重視', { speed: 1.1, value: 1.3, defense: 0.5, riichiBias: 0.85, callBias: 1.1, comeback: 1 }),
  defense: P('defense', '守備型', '放銃回避を重視', { speed: 1, value: 0.9, defense: 1.8, riichiBias: 0.6, callBias: 0.8, comeback: 1 }),
  balance: P('balance', 'バランス型', '速度・打点・守備を均衡', { speed: 1, value: 1, defense: 1, riichiBias: 0.7, callBias: 1, comeback: 1 }),
  speed: P('speed', '速度型', '早い聴牌を重視', { speed: 1.4, value: 0.6, defense: 0.9, riichiBias: 0.7, callBias: 1.4, comeback: 1 }),
  value: P('value', '高打点型', '大きな手を狙う', { speed: 0.8, value: 1.8, defense: 0.9, riichiBias: 0.8, callBias: 0.8, comeback: 1.2 }),
  riichi: P('riichi', 'リーチ重視型', 'リーチ判断が積極的', { speed: 1, value: 1, defense: 0.9, riichiBias: 1, callBias: 0.6, comeback: 1 }),
  call: P('call', '鳴き重視型', '副露を活用', { speed: 1.2, value: 0.9, defense: 1, riichiBias: 0.6, callBias: 1.9, comeback: 1 }),
  menzen: P('menzen', '門前重視型', '門前手を重視', { speed: 1, value: 1.1, defense: 1, riichiBias: 0.85, callBias: 0.3, comeback: 1 }),
  careful: P('careful', '慎重型', '危険牌を避ける', { speed: 0.95, value: 0.9, defense: 1.5, riichiBias: 0.55, callBias: 0.9, comeback: 0.9 }),
  comeback: P('comeback', '逆転狙い型', '順位状況に応じて高打点を狙う', { speed: 0.95, value: 1.2, defense: 0.9, riichiBias: 0.8, callBias: 0.9, comeback: 2 }),
  stable: P('stable', '安定型', '期待値の安定を重視', { speed: 1.05, value: 0.9, defense: 1.2, riichiBias: 0.65, callBias: 1, comeback: 0.8 }),
  quirky: P('quirky', '個性型', '役牌・染め手を好む独特な判断', { speed: 0.9, value: 1.5, defense: 0.8, riichiBias: 0.5, callBias: 1.5, comeback: 1.1 }),
};

export interface CpuConfig { level: number; personality: PersonalityId }

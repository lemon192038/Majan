import { ACTION_FX, fxPool, validateActionFx } from './actionfx.js';
/** キャラクター・衣装・装飾・ガチャ・ショップの設定。対局性能には一切影響しない。 */

export type Rarity = 'N' | 'R' | 'SR' | 'SSR' | 'UR' | 'LR';
export const RARITIES: Rarity[] = ['N', 'R', 'SR', 'SSR', 'UR', 'LR'];

export interface Character {
  id: string; name: string; rarity: Rarity; world: string; attribute: string; profile: string; birthday: string;
  acquisition: 'gacha' | 'initial' | 'event'; releaseStatus: 'released' | 'hidden';
}

const C = (id: string, name: string, rarity: Rarity, world: string, attribute: string, profile: string, birthday: string, acquisition: Character['acquisition'] = 'gacha'): Character =>
  ({ id, name, rarity, world, attribute, profile, birthday, acquisition, releaseStatus: 'released' });

export const WORLDS = ['現代・学園', 'ファンタジー', '和風・神話', 'SF', 'ゴシック', 'スチームパンク', 'その他'];

export const CHARACTERS: Character[] = [
  C('rino', '星宮莉乃', 'N', '現代・学園', '星', '麻雀部の新入部員。明るく前向き。', '4/7', 'initial'),
  C('misaki', '桜庭美咲', 'N', '現代・学園', '桜', '図書委員。点数計算が得意。', '3/27'),
  C('yui', '朝比奈結衣', 'R', '現代・学園', '陽', '生徒会の書記。', '8/1'),
  C('ren', '神崎蓮', 'R', '現代・学園', '風', '物静かな転校生。', '11/3'),
  C('noa', '白雪乃愛', 'SR', '現代・学園', '雪', '雪のように白い髪の令嬢。', '12/24'),
  C('yuma', '黒瀬悠真', 'SR', '現代・学園', '影', '麻雀部の部長。', '10/10'),
  C('amane', '一ノ瀬天音', 'SSR', '現代・学園', '音', '天才肌のピアニスト雀士。', '6/6'),
  C('mio', '月城澪', 'UR', '現代・学園', '月', '月夜に現れる謎の雀士。', '9/15'),
  C('philia', 'フィリア', 'N', 'ファンタジー', '森', '森の見習い魔法使い。', '5/2'),
  C('lisette', 'リゼット', 'N', 'ファンタジー', '花', '花屋の娘。', '4/20'),
  C('albert', 'アルベルト', 'R', 'ファンタジー', '剣', '王国騎士団の若き騎士。', '2/14'),
  C('mireille', 'ミレーユ', 'R', 'ファンタジー', '水', '湖の歌姫。', '7/7'),
  C('celestia', 'セレスティア', 'SR', 'ファンタジー', '光', '光の神殿の巫女。', '1/1'),
  C('nox', 'ノクス', 'SR', 'ファンタジー', '闇', '夜を渡る旅人。', '10/31'),
  C('elsia', 'エルシア', 'SSR', 'ファンタジー', '精霊', 'エルフの女王。', '3/3'),
  C('asteria', 'アステリア', 'UR', 'ファンタジー', '星', '星を読む大賢者。', '8/8'),
  C('kohaku', 'こはく', 'N', '和風・神話', '琥珀', '茶屋の看板娘。', '9/9', 'initial'),
  C('chiyo', '白峰千代', 'R', '和風・神話', '雪', '雪山の巫女。', '1/20'),
  C('momiji', '鬼灯紅葉', 'R', '和風・神話', '炎', '鬼の血をひく少女。', '11/11'),
  C('hayate', '天狗颯', 'SR', '和風・神話', '風', '山を駆ける天狗。', '5/5'),
  C('tamamo', '玉藻', 'SR', '和風・神話', '狐', '九尾の狐。', '2/22'),
  C('shion', '八雲紫苑', 'SSR', '和風・神話', '雲', '境界を操る陰陽師。', '9/23'),
  C('amaterasu', '天照', 'LR', '和風・神話', '太陽', '日輪の女神。', '1/1'),
  C('airi', 'アイリ', 'N', 'SF', '電脳', 'アンドロイドの見習いオペレーター。', '6/1'),
  C('rei', 'レイ', 'R', 'SF', '光線', '宇宙港のパイロット。', '7/20'),
  C('no07', 'No.07', 'SR', 'SF', '機械', '研究所の試作機。', '7/7'),
  C('seraphim', 'セラフィム', 'SSR', 'SF', '天使', '軌道上の管理AI。', '12/1'),
  C('chronoa', 'クロノア', 'UR', 'SF', '時間', '時を旅する観測者。', '3/14'),
  C('meru', 'メル', 'N', 'ゴシック', '人形', '古城の人形。', '10/13'),
  C('veronica', 'ヴェロニカ', 'R', 'ゴシック', '薔薇', '薔薇園の主。', '6/13'),
  C('alicia', 'アリシア', 'SR', 'ゴシック', '月', '月下の吸血姫。', '2/29'),
  C('luciela', 'ルシエラ', 'SSR', 'ゴシック', '堕天', '堕ちた天使。', '4/13'),
  C('evangeline', 'エヴァンジェリン', 'SSR', 'ゴシック', '聖', '聖堂の歌姫。', '12/25'),
  C('pipi', 'ピピ', 'N', 'スチームパンク', '歯車', '機関工房の見習い。', '8/20', 'initial'),
  C('edgar', 'エドガー', 'R', 'スチームパンク', '蒸気', '飛行船の機関士。', '9/1'),
  C('victoria', 'ヴィクトリア', 'SR', 'スチームパンク', '時計', '時計塔の女主人。', '5/24'),
  C('michael', 'ミカエル', 'R', 'その他', '翼', '旅する郵便配達人。', '9/29'),
  C('lucien', 'リュシアン', 'SR', 'その他', '仮面', '仮面舞踏会の奇術師。', '4/1'),
  C('nova', 'ノヴァ', 'SSR', 'その他', '新星', '銀河のアイドル。', '11/22'),
  C('iris', 'イリス', 'UR', 'その他', '虹', '虹を渡る少女。', '6/21'),
];

export interface Costume { id: string; characterId: string; name: string; rarity: Rarity; category: string; acquisition: 'default' | 'gacha' | 'shop' | 'login' }

export const COSTUMES: Costume[] = [
  ...CHARACTERS.map((c) => ({ id: `${c.id}_default`, characterId: c.id, name: '通常衣装', rarity: c.rarity, category: '通常', acquisition: 'default' as const })),
  { id: 'rino_summer', characterId: 'rino', name: '夏の制服', rarity: 'SR', category: '季節', acquisition: 'gacha' },
  { id: 'misaki_yukata', characterId: 'misaki', name: '浴衣', rarity: 'SR', category: '和風', acquisition: 'gacha' },
  { id: 'noa_winter', characterId: 'noa', name: '冬のコート', rarity: 'SSR', category: '季節', acquisition: 'gacha' },
  { id: 'mio_dress', characterId: 'mio', name: '月光のドレス', rarity: 'UR', category: '特殊', acquisition: 'gacha' },
  { id: 'philia_academy', characterId: 'philia', name: '魔法学院の制服', rarity: 'SR', category: '学園', acquisition: 'gacha' },
  { id: 'celestia_festival', characterId: 'celestia', name: '星祭りの衣', rarity: 'SSR', category: 'イベント', acquisition: 'gacha' },
  { id: 'kohaku_miko', characterId: 'kohaku', name: '巫女装束', rarity: 'SR', category: '和風', acquisition: 'gacha' },
  { id: 'tamamo_kimono', characterId: 'tamamo', name: '振袖', rarity: 'SSR', category: '和風', acquisition: 'gacha' },
  { id: 'airi_casual', characterId: 'airi', name: '休日の私服', rarity: 'SR', category: '通常', acquisition: 'gacha' },
  { id: 'chronoa_suit', characterId: 'chronoa', name: '時空航行スーツ', rarity: 'UR', category: 'SF', acquisition: 'gacha' },
  { id: 'alicia_school', characterId: 'alicia', name: '学園制服', rarity: 'SSR', category: '学園', acquisition: 'gacha' },
  { id: 'pipi_work', characterId: 'pipi', name: '作業着', rarity: 'SR', category: '通常', acquisition: 'shop' },
  { id: 'nova_stage', characterId: 'nova', name: 'ステージ衣装', rarity: 'UR', category: 'イベント', acquisition: 'gacha' },
  { id: 'rino_anniv', characterId: 'rino', name: '30日記念ドレス', rarity: 'SSR', category: '特殊', acquisition: 'login' },
];

export type ItemType = 'character' | 'costume' | 'tileSkin' | 'table' | 'background' | 'stampSet' | 'frame' | 'title';

export interface Cosmetic { id: string; type: Exclude<ItemType, 'character' | 'costume'>; name: string; price: number; initial?: boolean; color?: string }

export const COSMETICS: Cosmetic[] = [
  { id: 'tile_classic', type: 'tileSkin', name: 'クラシック牌', price: 0, initial: true, color: '#f5f0e6' },
  { id: 'tile_sakura', type: 'tileSkin', name: '桜の牌', price: 1500, color: '#ffe4ec' },
  { id: 'tile_midnight', type: 'tileSkin', name: '深夜の牌', price: 1500, color: '#dfe6ff' },
  { id: 'table_blue', type: 'table', name: '青の卓', price: 0, initial: true, color: '#2f5aa8' },
  { id: 'table_green', type: 'table', name: '緑の卓', price: 0, initial: true, color: '#1d5c3a' },
  { id: 'table_indigo', type: 'table', name: '藍の卓', price: 2000, color: '#1c2a5c' },
  { id: 'table_crimson', type: 'table', name: '紅の卓', price: 2000, color: '#5c1c2a' },
  { id: 'bg_night', type: 'background', name: '星空', price: 0, initial: true, color: '#0b1030' },
  { id: 'bg_shrine', type: 'background', name: '神社', price: 1000, color: '#3a1020' },
  { id: 'bg_castle', type: 'background', name: '古城', price: 1000, color: '#20103a' },
  { id: 'stamp_basic', type: 'stampSet', name: '基本スタンプ', price: 0, initial: true },
  { id: 'stamp_mahjong', type: 'stampSet', name: '麻雀スタンプ', price: 500 },
  { id: 'stamp_cheer', type: 'stampSet', name: '応援スタンプ', price: 500 },
  { id: 'frame_basic', type: 'frame', name: '標準フレーム', price: 0, initial: true, color: '#8890a0' },
  { id: 'frame_gold', type: 'frame', name: '金のフレーム', price: 800, color: '#d4af37' },
  { id: 'frame_sakura', type: 'frame', name: '桜のフレーム', price: 800, color: '#ff9fbf' },
  { id: 'title_newbie', type: 'title', name: 'はじめての一局', price: 0, initial: true },
  { id: 'title_lover', type: 'title', name: '麻雀愛好家', price: 500 },
  { id: 'title_collector', type: 'title', name: 'コレクター', price: 500 },
];

export interface Stamp { id: string; setId: string; label: string; category: string; emoji: string }
export const STAMPS: Stamp[] = [
  { id: 's_hello', setId: 'stamp_basic', label: 'よろしく', category: '挨拶', emoji: '👋' },
  { id: 's_thanks', setId: 'stamp_basic', label: 'ありがとう', category: '感謝', emoji: '🙏' },
  { id: 's_wow', setId: 'stamp_basic', label: 'すごい', category: '驚き', emoji: '😲' },
  { id: 's_happy', setId: 'stamp_basic', label: 'やった', category: '喜び', emoji: '😆' },
  { id: 's_sad', setId: 'stamp_basic', label: 'しょんぼり', category: '悲しみ', emoji: '😢' },
  { id: 's_hmm', setId: 'stamp_basic', label: 'うーん', category: '困惑', emoji: '🤔' },
  { id: 's_ron', setId: 'stamp_mahjong', label: 'ロン！', category: '麻雀専用', emoji: '🀄' },
  { id: 's_riichi', setId: 'stamp_mahjong', label: 'リーチ！', category: '麻雀専用', emoji: '⚡' },
  { id: 's_tenpai', setId: 'stamp_mahjong', label: '聴牌', category: '麻雀専用', emoji: '🎯' },
  { id: 's_fight', setId: 'stamp_cheer', label: 'ファイト', category: '応援', emoji: '💪' },
  { id: 's_congrats', setId: 'stamp_cheer', label: 'おめでとう', category: 'お祝い', emoji: '🎉' },
  { id: 's_grr', setId: 'stamp_cheer', label: 'むむっ', category: '怒り', emoji: '😤' },
];

export const PHRASES: { id: string; category: string; text: string }[] = [
  { id: 'p1', category: '挨拶', text: 'よろしくお願いします！' },
  { id: 'p2', category: '挨拶', text: 'こんにちは！' },
  { id: 'p3', category: '挨拶', text: 'ありがとうございました！' },
  { id: 'p4', category: '誘い', text: '対局しましょう！' },
  { id: 'p5', category: '誘い', text: 'もう一局お願いします！' },
  { id: 'p6', category: '反応', text: 'すごい！' },
  { id: 'p7', category: '反応', text: 'お見事です！' },
  { id: 'p8', category: '反応', text: 'なるほど！' },
  { id: 'p9', category: '反応', text: 'やった！' },
  { id: 'p10', category: '反応', text: 'どんまい！' },
  { id: 'p11', category: '挨拶', text: 'お疲れさまでした！' },
];

/** ショップ価格（仕様 6.7） */
export const CHARACTER_PRICE: Record<Rarity, number> = { N: 1000, R: 2000, SR: 4000, SSR: 8000, UR: 15000, LR: 25000 };
export const COSTUME_PRICE: Record<Rarity, number> = { N: 1000, R: 1000, SR: 2500, SSR: 4000, UR: 6000, LR: 10000 };
/** 重複交換ポイント（仕様 6.6） */
export const DUPLICATE_POINTS: Record<Rarity, number> = { N: 100, R: 200, SR: 400, SSR: 800, UR: 1500, LR: 2500 };
/** 交換所: 交換ポイントでのキャラ交換コスト（D-030） */
export const EXCHANGE_COST: Record<Rarity, number> = { N: 300, R: 600, SR: 1200, SSR: 2400, UR: 4500, LR: 7500 };

export interface Banner {
  id: string; name: string; kind: 'character' | 'costume' | 'actionfx'; pool: string; status: 'open';
  startAt: string; endAt: string | null;
  /** 通常枠の排出率（%） */
  rates: Partial<Record<Rarity, number>>;
  /** 10連最終枠の確定枠の排出率（%） */
  guaranteedRates: Partial<Record<Rarity, number>>;
  pity: { lr?: number; ur?: number };
  costSingle: number; costTen: number; freeDaily: boolean; pickup?: string[];
}

export const BANNERS: Banner[] = [
  {
    id: 'standard', name: '恒常キャラクター募集', kind: 'character', pool: 'standard', status: 'open', startAt: '2026-01-01', endAt: null,
    rates: { LR: 0.5, UR: 2.0, SSR: 7.5, SR: 20.0, R: 40.0, N: 30.0 },
    guaranteedRates: { LR: 5.0, UR: 20.0, SSR: 75.0 },
    pity: { lr: 200, ur: 100 }, costSingle: 250, costTen: 2500, freeDaily: true,
  },
  {
    id: 'costume', name: '衣装募集', kind: 'costume', pool: 'costume', status: 'open', startAt: '2026-01-01', endAt: null,
    rates: { UR: 5.0, SSR: 25.0, SR: 70.0 },
    guaranteedRates: { UR: 16.7, SSR: 83.3 },
    pity: { ur: 100 }, costSingle: 250, costTen: 2500, freeDaily: false,
  },
  {
    // 麻雀アクション演出（装飾のみ・対局性能に影響なし）。D-054
    id: 'actionfx', name: 'アクション演出募集', kind: 'actionfx', pool: 'actionfx', status: 'open', startAt: '2026-12-05', endAt: null,
    rates: { LR: 0.5, UR: 2.0, SSR: 7.5, SR: 20.0, R: 40.0, N: 30.0 },
    guaranteedRates: { LR: 2.0, UR: 8.0, SSR: 30.0, SR: 60.0 },
    pity: { lr: 200, ur: 100 }, costSingle: 150, costTen: 1500, freeDaily: true,
  },
  {
    // 期間限定「巨人と城塞」演出ガチャ（オリジナル意匠・装飾のみ）。D-058。期間は日本時間の日付で判定（終了日当日まで）
    id: 'shingeki', name: '進撃ガチャ（演出）', kind: 'actionfx', pool: 'shingeki', status: 'open', startAt: '2026-12-06', endAt: '2027-01-01',
    rates: { UR: 3.0, SSR: 9.0, SR: 23.0, R: 35.0, N: 30.0 },
    guaranteedRates: { UR: 10.0, SSR: 30.0, SR: 60.0 },
    pity: { ur: 100 }, costSingle: 150, costTen: 1500, freeDaily: false,
  },
  {
    // 供託棒スキン専用の常設ガチャ（進撃以外の供託棒はすべてここで排出）。D-059
    id: 'stick', name: '供託棒ガチャ', kind: 'actionfx', pool: 'stick', status: 'open', startAt: '2026-12-06', endAt: null,
    rates: { LR: 0.5, UR: 2.0, SSR: 7.5, SR: 20.0, R: 40.0, N: 30.0 },
    guaranteedRates: { LR: 2.0, UR: 8.0, SSR: 30.0, SR: 60.0 },
    pity: { lr: 200, ur: 100 }, costSingle: 150, costTen: 1500, freeDaily: true,
  },
];

export function validateCatalog() {
  for (const b of BANNERS) {
    const sum = Object.values(b.rates).reduce((a, x) => a + (x ?? 0), 0);
    const gsum = Object.values(b.guaranteedRates).reduce((a, x) => a + (x ?? 0), 0);
    if (Math.abs(sum - 100) > 1e-9 || Math.abs(gsum - 100) > 1e-9) throw new Error(`banner ${b.id} rates must sum to 100`);
    for (const r of Object.keys(b.rates) as Rarity[]) if (poolItems(b, r).length === 0) throw new Error(`banner ${b.id} has no ${r} items`);
  }
  validateActionFx();
  const ids = new Set(CHARACTERS.map((c) => c.id));
  if (ids.size !== CHARACTERS.length) throw new Error('duplicate character id');
}

export function poolItems(b: Banner, r: Rarity): string[] {
  if (b.kind === 'character') return CHARACTERS.filter((c) => c.rarity === r && c.acquisition === 'gacha').map((c) => c.id);
  if (b.kind === 'actionfx') return ACTION_FX.filter((f) => f.rarity === r && f.acquisition === 'gacha' && fxPool(f) === b.pool).map((f) => f.id);
  return COSTUMES.filter((c) => c.rarity === r && c.acquisition === 'gacha').map((c) => c.id);
}

export const INITIAL_CHARACTERS = CHARACTERS.filter((c) => c.acquisition === 'initial').map((c) => c.id);

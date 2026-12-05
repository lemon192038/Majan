import { BG, MOVIES, MovieDef, WORLD_DEFAULT } from './movies';
import { seedFrom } from './GachaSequence';

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16];

/** キャラクター専用ムービーの解決（データ駆動・未定義は世界観の既定にフォールバック） */
export const CharacterMovieManager = {
  get(charId: string, info: { name: string; world: string; profile?: string }): MovieDef {
    const own = MOVIES[charId];
    const base = WORLD_DEFAULT[info.world] ?? WORLD_DEFAULT['その他'];
    const def: MovieDef = own ?? { ...base, line: `${info.name}です。${info.profile ?? ''}よろしくお願いします。` };
    // 固有モチーフ未指定ならキャラIDから一意に生成
    if (!def.motif) {
      const s = seedFrom(charId);
      def.motif = [0, 1, 2, 3].map((i) => PENTA[(s >>> (i * 3)) % PENTA.length]);
    }
    return def;
  },
  bg(def: MovieDef) { return BG[def.bg] ?? BG.cosmos; },
  /** 外部からの追加登録（イベントキャラ等） */
  register(charId: string, def: MovieDef) { MOVIES[charId] = def; },
};

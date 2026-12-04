import { PART1 } from './learn/part1.js';
import { PART2 } from './learn/part2.js';
import { PART3 } from './learn/part3.js';
import { PART4 } from './learn/part4.js';
import { PART5 } from './learn/part5.js';
import type { Lesson } from './learn/types.js';
export { PARTS } from './learn/types.js';
export type { Lesson } from './learn/types.js';

/** 学習モードの全章（初心者→上級者）。旧16章のIDは進捗互換のため維持 */
export const LESSONS: Lesson[] = [...PART1, ...PART2, ...PART3, ...PART4, ...PART5];
export const LESSON_IDS = LESSONS.map((l) => l.id);
/** 章の初回クリア報酬（CC） */
export const LEARN_REWARD_CC = 10;

/** クライアント送信用（クイズの正解・解説を除く） */
export const publicLessons = () => LESSONS.map((l) => ({ ...l, quiz: l.quiz.map((q) => ({ q: q.q, tiles: q.tiles, choices: q.choices })) }));

/** 教材データの整合性チェック（起動時・テスト） */
export function validateLessons() {
  const ids = new Set<string>();
  for (const l of LESSONS) {
    if (ids.has(l.id)) throw new Error(`duplicate lesson ${l.id}`);
    ids.add(l.id);
    if (l.quiz.length < 1) throw new Error(`no quiz ${l.id}`);
    for (const q of l.quiz) if (!(q.answer >= 0 && q.answer < q.choices.length)) throw new Error(`bad answer ${l.id}`);
  }
  for (const old of ['tiles', 'mentsu', 'agari', 'tenpai', 'yaku', 'riichi', 'naki', 'dora', 'han', 'fu', 'points', 'furiten', 'ryuukyoku', 'defense', 'efficiency', 'practice'])
    if (!ids.has(old)) throw new Error(`missing legacy lesson ${old}`);
}

/**
 * 学習モードの教材データ型。
 * 牌の表記: 数字＋種類（m=萬子 p=筒子 s=索子 z=字牌 1東2南3西4北5白6發7中）。空白は区切り。例: '123m 456p 77z'
 * クイズの正解・解説はサーバーだけが持ち、クライアントには送らない（正誤判定と CC 付与はサーバー権威）。
 */
export interface Example { t: string; c?: string }
export interface Section { h: string; p: string[]; ex?: Example[] }
export interface Question { q: string; tiles?: string; choices: string[]; answer: number; explain: string }
export interface Lesson { id: string; part: number; title: string; goal: string; secs: Section[]; quiz: Question[] }

export const PARTS = ['', '第1部 はじめての麻雀', '第2部 和了と役', '第3部 点数', '第4部 戦術の基礎', '第5部 上級者への道'];

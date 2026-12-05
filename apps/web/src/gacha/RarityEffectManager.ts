import { BY_RANK, RANK, Rarity, RevealItem } from './types';

/** レアリティ別の演出パラメータ（背景・光・粒子・カメラ・音響） */
export interface RarityFx {
  label: string;
  color: string;
  color2: string;
  /** 背景グラデーション */
  bg: string;
  /** 粒子数（品質 high 基準） */
  particles: number;
  rainbow: boolean;
  camera: 'still' | 'push' | 'shake' | 'spin' | 'transcend';
  /** 和音（周波数 Hz） */
  chord: number[];
  wave: OscillatorType;
  /** 公開時の光の時間(ms) */
  revealMs: number;
  /** 専用ムービー時間(ms) */
  movieMs: number;
}

export const RARITY_FX: Record<Rarity, RarityFx> = {
  N: { label: 'N', color: '#f4f6ff', color2: '#9fb0d0', bg: 'radial-gradient(circle at 50% 55%,#3a4466,#0b0e1c 70%)', particles: 40, rainbow: false, camera: 'still', chord: [523.25], wave: 'sine', revealMs: 500, movieMs: 2600 },
  R: { label: 'R', color: '#4da3ff', color2: '#1d4fb8', bg: 'radial-gradient(circle at 50% 55%,#1d4f9c,#050b20 70%)', particles: 70, rainbow: false, camera: 'push', chord: [523.25, 659.25, 783.99], wave: 'sine', revealMs: 600, movieMs: 3000 },
  SR: { label: 'SR', color: '#b46bff', color2: '#5a23b8', bg: 'radial-gradient(circle at 50% 55%,#5a2aa8,#0d0520 70%)', particles: 110, rainbow: false, camera: 'push', chord: [523.25, 659.25, 783.99, 1174.66], wave: 'triangle', revealMs: 750, movieMs: 3800 },
  SSR: { label: 'SSR', color: '#ffd04a', color2: '#ff8a1f', bg: 'radial-gradient(circle at 50% 55%,#a86a12,#1c0e02 72%)', particles: 170, rainbow: false, camera: 'shake', chord: [587.33, 739.99, 880, 1174.66, 1479.98], wave: 'triangle', revealMs: 950, movieMs: 5200 },
  UR: { label: 'UR', color: '#ff7ad9', color2: '#53e0ff', bg: 'conic-gradient(from 0deg at 50% 55%,#3b1060,#0a3a6a,#0a5a3a,#6a5a0a,#6a1a2a,#3b1060)', particles: 230, rainbow: true, camera: 'spin', chord: [659.25, 830.61, 987.77, 1318.51, 1661.22, 1975.53], wave: 'triangle', revealMs: 1150, movieMs: 6000 },
  LR: { label: 'LR', color: '#fff6dc', color2: '#ff3b5c', bg: 'radial-gradient(circle at 50% 50%,#fff 0%,#ffd7a0 12%,#5a0a1a 40%,#000 75%)', particles: 280, rainbow: true, camera: 'transcend', chord: [392, 493.88, 587.33, 783.99, 987.77, 1174.66, 1567.98], wave: 'sawtooth', revealMs: 1500, movieMs: 7200 },
};

export const maxRarity = (items: { rarity: Rarity }[]): Rarity => BY_RANK[Math.max(0, ...items.map((x) => RANK[x.rarity]))];
export const atLeast = (r: Rarity, min: Rarity) => RANK[r] >= RANK[min];

/** CSS 変数（--rc 主色 / --rc2 副色 / --rbg 背景） */
export function rarityVars(r: Rarity): Record<string, string> {
  const fx = RARITY_FX[r];
  return { '--rc': fx.color, '--rc2': fx.color2, '--rbg': fx.bg };
}

/** 10連の各カードに高レアの専用演出を挿入するか */
export const needsMovieInTen = (it: RevealItem) => RANK[it.rarity] >= RANK.SSR;

import type { FxKind } from './particles';

/**
 * キャラクター専用登場ムービーの定義（データ駆動）。
 * 新キャラは MOVIES に1行追加するだけで専用演出が付く。未定義のキャラは世界観の既定演出になる。
 */
export type BgKind = 'classroom' | 'sakura' | 'sky' | 'snow' | 'night' | 'stage' | 'moon' | 'forest' | 'garden' | 'castle' | 'water' | 'temple' | 'abyss'
  | 'cosmos' | 'teahouse' | 'flame' | 'shrine' | 'sun' | 'circuit' | 'clock' | 'gothic' | 'rose' | 'bloodmoon' | 'cathedral' | 'gears' | 'airship' | 'rainbow';
export type Motion = 'dash' | 'fade' | 'slideL' | 'slideR' | 'descend' | 'warp' | 'rise' | 'bloom' | 'burst' | 'spin';
export type Cam = 'pushIn' | 'panL' | 'panR' | 'tiltUp' | 'tiltDown' | 'shakeIn' | 'orbit';

export interface MovieDef {
  bg: BgKind;
  motion: Motion;
  fx: FxKind;
  cam: Cam;
  /** キャラのテーマ色 */
  color: string;
  /** 専用セリフ（字幕＋ボイス） */
  line: string;
  /** ボイスの声質（音声合成の pitch / rate） */
  voice: [number, number];
  /** 固有モチーフ（A4 からの半音） */
  motif?: number[];
}

/** 背景: 多層グラデーション＋装飾（天体） */
export const BG: Record<BgKind, { bg: string; orb?: { c: string; x: number; y: number; s: number } }> = {
  classroom: { bg: 'linear-gradient(180deg,#ffd9a8 0%,#f7b07a 35%,#7a4a6a 100%), repeating-linear-gradient(90deg,transparent 0 18%,rgba(255,255,255,.08) 18% 19%)' },
  sakura: { bg: 'radial-gradient(circle at 70% 20%,#fff0f6 0%,transparent 40%), linear-gradient(180deg,#ffc6dc,#d67aa8 60%,#4a2050)' },
  sky: { bg: 'linear-gradient(180deg,#5ac8ff 0%,#a8e6ff 45%,#ffffff 70%,#7fb8e0 100%)' },
  snow: { bg: 'radial-gradient(circle at 50% 30%,#ffffff 0%,transparent 45%), linear-gradient(180deg,#cfe8ff,#7fa8d8 55%,#2a3a6a)' },
  night: { bg: 'radial-gradient(circle at 50% 110%,#3a2a8a,transparent 60%), linear-gradient(180deg,#05060f,#141236 60%,#2a1a5a)' },
  stage: { bg: 'conic-gradient(from 180deg at 50% -10%,transparent 40%,rgba(255,240,180,.35) 46%,transparent 52%,rgba(255,180,240,.3) 58%,transparent 64%), linear-gradient(180deg,#2a0a3a,#6a1a6a 60%,#ff7ad9)' },
  moon: { bg: 'linear-gradient(180deg,#0a0f2a,#1a2a5a 60%,#3a4a8a)', orb: { c: '#f2f4ff', x: 72, y: 22, s: 26 } },
  forest: { bg: 'radial-gradient(ellipse at 50% 0%,rgba(255,255,200,.55),transparent 55%), linear-gradient(180deg,#5aa860,#1f5a32 60%,#0a2014)' },
  garden: { bg: 'radial-gradient(circle at 30% 70%,#ffd0e8 0 6%,transparent 7%), radial-gradient(circle at 75% 80%,#fff2a0 0 5%,transparent 6%), linear-gradient(180deg,#bff0ff,#9be0a0 60%,#4a9a5a)' },
  castle: { bg: 'linear-gradient(180deg,#8ab0ff,#d8e6ff 50%,#6a7aa0 51%,#3a4060)' },
  water: { bg: 'repeating-linear-gradient(180deg,rgba(255,255,255,.06) 0 3%,transparent 3% 7%), linear-gradient(180deg,#a0e8ff,#2a8ac8 50%,#0a2a5a)' },
  temple: { bg: 'radial-gradient(circle at 50% 30%,#fffbe0 0%,#ffe6a0 25%,transparent 55%), linear-gradient(180deg,#fff4d0,#d8b870 60%,#6a5020)' },
  abyss: { bg: 'radial-gradient(circle at 50% 60%,#5a1a8a 0%,#1a0630 45%,#000 80%)' },
  cosmos: { bg: 'radial-gradient(ellipse at 30% 30%,rgba(140,90,255,.5),transparent 50%), radial-gradient(ellipse at 75% 70%,rgba(60,180,255,.45),transparent 50%), #03040f', orb: { c: '#9ab8ff', x: 80, y: 18, s: 14 } },
  teahouse: { bg: 'linear-gradient(180deg,#ffcf8a,#e08a4a 55%,#6a3018), repeating-linear-gradient(90deg,transparent 0 10%,rgba(80,30,10,.15) 10% 11%)' },
  flame: { bg: 'radial-gradient(ellipse at 50% 110%,#ffd04a 0%,#ff5a1a 30%,#8a0a0a 60%,#200000 100%)' },
  shrine: { bg: 'linear-gradient(180deg,#2a0a3a 0%,#8a1a3a 50%,#ff6a3a 100%), repeating-linear-gradient(90deg,transparent 0 30%,rgba(200,20,20,.35) 30% 33%)' },
  sun: { bg: 'radial-gradient(circle at 50% 40%,#fff 0%,#ffe680 10%,#ff9a2a 30%,#8a2a0a 65%,#200400 100%)', orb: { c: '#fff7d0', x: 50, y: 32, s: 30 } },
  circuit: { bg: 'repeating-linear-gradient(90deg,rgba(90,255,200,.12) 0 1px,transparent 1px 40px), repeating-linear-gradient(0deg,rgba(90,255,200,.12) 0 1px,transparent 1px 40px), linear-gradient(180deg,#021a1a,#05303a 60%,#0a5a6a)' },
  clock: { bg: 'repeating-conic-gradient(from 0deg at 50% 45%,rgba(255,230,170,.12) 0 2deg,transparent 2deg 30deg), radial-gradient(circle at 50% 45%,#3a3a7a,#0a0a2a 70%)' },
  gothic: { bg: 'linear-gradient(180deg,#1a0a2a,#4a1a5a 60%,#2a0a1a), repeating-linear-gradient(90deg,transparent 0 22%,rgba(0,0,0,.35) 22% 25%)' },
  rose: { bg: 'radial-gradient(circle at 20% 80%,#ff2a5a 0 4%,transparent 5%), radial-gradient(circle at 80% 75%,#ff2a5a 0 5%,transparent 6%), linear-gradient(180deg,#3a0a1a,#8a1a3a 60%,#2a0410)' },
  bloodmoon: { bg: 'linear-gradient(180deg,#1a0006,#4a0a1a 60%,#1a0006)', orb: { c: '#ff4a5a', x: 70, y: 24, s: 24 } },
  cathedral: { bg: 'conic-gradient(from 180deg at 50% 0%,transparent 42%,rgba(255,255,230,.45) 47%,transparent 50%,rgba(255,255,230,.45) 53%,transparent 58%), linear-gradient(180deg,#fff8e0,#c8b0e0 55%,#3a2a5a)' },
  gears: { bg: 'repeating-radial-gradient(circle at 20% 30%,rgba(200,150,80,.25) 0 6px,transparent 6px 22px), linear-gradient(180deg,#5a3a1a,#2a1a0a)' },
  airship: { bg: 'linear-gradient(180deg,#ffb070 0%,#e8d0a0 45%,#6a8ab0 100%)' },
  rainbow: { bg: 'radial-gradient(circle at 50% 120%,transparent 40%,#ff5a7a 42%,#ffb347 45%,#ffe66b 48%,#6bff9a 51%,#5ad1ff 54%,#8a7bff 57%,transparent 60%), linear-gradient(180deg,#bfe8ff,#fff)' },
};

export const MOVIES: Record<string, MovieDef> = {
  rino: { bg: 'classroom', motion: 'dash', fx: 'stars', cam: 'pushIn', color: '#ffd36b', line: '星宮莉乃です！麻雀部、今日からよろしくお願いします！', voice: [1.4, 1.1] },
  misaki: { bg: 'sakura', motion: 'fade', fx: 'petals', cam: 'panR', color: '#ffb7d0', line: '桜庭美咲です。点数計算なら、任せてくださいね。', voice: [1.25, 0.95] },
  yui: { bg: 'classroom', motion: 'slideL', fx: 'light', cam: 'panL', color: '#ffcc66', line: '生徒会書記、朝比奈結衣。あなたの勝利、議事録に記しておくわ。', voice: [1.2, 1] },
  ren: { bg: 'sky', motion: 'slideR', fx: 'wind', cam: 'panR', color: '#9fe0ff', line: '……神崎蓮。風が、いい牌を運んでくる。', voice: [0.8, 0.9] },
  noa: { bg: 'snow', motion: 'descend', fx: 'snow', cam: 'tiltDown', color: '#dff3ff', line: '白雪乃愛と申します。冷たいのは、雪と私の打ち筋だけですわ。', voice: [1.3, 0.9] },
  yuma: { bg: 'night', motion: 'warp', fx: 'shadow', cam: 'shakeIn', color: '#6a5aff', line: '部長の黒瀬悠真だ。卓に着け、勝負はもう始まっている。', voice: [0.7, 0.95] },
  amane: { bg: 'stage', motion: 'rise', fx: 'notes', cam: 'orbit', color: '#ffe08a', line: '一ノ瀬天音。この卓を、私だけの協奏曲にしてあげる。', voice: [1.25, 0.95], motif: [3, 7, 10, 15, 12] },
  mio: { bg: 'moon', motion: 'fade', fx: 'moon', cam: 'tiltUp', color: '#cfd8ff', line: '……月が綺麗な夜ね。今宵、あなたの運命を読ませて。', voice: [1.05, 0.85], motif: [0, 3, 7, 12, 10] },
  philia: { bg: 'forest', motion: 'bloom', fx: 'leaves', cam: 'pushIn', color: '#8ee07a', line: 'フィリアです！見習いだけど、魔法みたいなアガリを見せちゃいます！', voice: [1.45, 1.1] },
  lisette: { bg: 'garden', motion: 'bloom', fx: 'petals', cam: 'panL', color: '#ffa0c8', line: 'リゼットです。お花と一緒に、幸運もお届けしますね。', voice: [1.35, 1] },
  albert: { bg: 'castle', motion: 'dash', fx: 'sparks', cam: 'shakeIn', color: '#c0d8ff', line: '王国騎士アルベルト、ここに参上！この剣と卓に誓って！', voice: [0.8, 1.05] },
  mireille: { bg: 'water', motion: 'rise', fx: 'bubbles', cam: 'tiltUp', color: '#7fd8ff', line: '湖の歌姫ミレーユ。私の歌声で、流れを変えてあげる。', voice: [1.3, 0.9] },
  celestia: { bg: 'temple', motion: 'descend', fx: 'light', cam: 'tiltDown', color: '#fff2b0', line: '光の神殿の巫女、セレスティア。あなたに祝福を。', voice: [1.2, 0.85] },
  nox: { bg: 'abyss', motion: 'warp', fx: 'shadow', cam: 'panL', color: '#7a5aff', line: '夜を渡る旅人、ノクス。闇の中にも、勝ち筋はある。', voice: [0.75, 0.9] },
  elsia: { bg: 'forest', motion: 'bloom', fx: 'light', cam: 'orbit', color: '#9affc8', line: 'エルフの女王エルシア。森の精霊たちが、汝の勝利を望んでいる。', voice: [1.1, 0.85], motif: [0, 5, 9, 12, 16] },
  asteria: { bg: 'cosmos', motion: 'descend', fx: 'stars', cam: 'orbit', color: '#b8a0ff', line: '大賢者アステリア。星々は告げている、汝の天運を。', voice: [0.95, 0.8], motif: [-5, 0, 4, 7, 11, 12] },
  kohaku: { bg: 'teahouse', motion: 'slideL', fx: 'leaves', cam: 'panR', color: '#ffb04a', line: 'いらっしゃいませ！こはくの茶屋へようこそ。一局いかがですか？', voice: [1.4, 1.05] },
  chiyo: { bg: 'snow', motion: 'fade', fx: 'snow', cam: 'tiltUp', color: '#e0f0ff', line: '白峰千代、雪山より参りました。清らかな一打を。', voice: [1.15, 0.9] },
  momiji: { bg: 'flame', motion: 'burst', fx: 'embers', cam: 'shakeIn', color: '#ff6a3d', line: '鬼灯紅葉！鬼の血が騒ぐ……燃えるような勝負をしようぜ！', voice: [1.2, 1.15] },
  hayate: { bg: 'sky', motion: 'dash', fx: 'feathers', cam: 'panL', color: '#a8f0c0', line: '天狗の颯、見参！山風よりも速く、アガってみせる！', voice: [0.95, 1.15] },
  tamamo: { bg: 'shrine', motion: 'spin', fx: 'embers', cam: 'orbit', color: '#ffb0ff', line: '九尾の玉藻じゃ。妾を引き当てるとは、なかなかの運よのう。', voice: [1.1, 0.85] },
  shion: { bg: 'shrine', motion: 'warp', fx: 'cards', cam: 'pushIn', color: '#c89bff', line: '陰陽師、八雲紫苑。境界の向こうから、勝利を招き入れよう。', voice: [0.9, 0.85], motif: [0, 2, 7, 9, 14] },
  amaterasu: { bg: 'sun', motion: 'rise', fx: 'light', cam: 'tiltUp', color: '#ffd24a', line: '我は日輪、天照。この世のすべてを照らし、汝に勝利をもたらそう。', voice: [1, 0.8], motif: [0, 7, 12, 14, 19, 24] },
  airi: { bg: 'circuit', motion: 'warp', fx: 'binary', cam: 'pushIn', color: '#5affc8', line: 'オペレーター見習い、アイリです。システム、オールグリーン！', voice: [1.5, 1.1] },
  rei: { bg: 'cosmos', motion: 'dash', fx: 'sparks', cam: 'panR', color: '#6ad0ff', line: 'パイロットのレイ。目標補足、最短ルートでアガりに行く。', voice: [1, 1.15] },
  no07: { bg: 'circuit', motion: 'warp', fx: 'binary', cam: 'shakeIn', color: '#7affff', line: '試作機ナンバーゼロセブン、起動完了。対局モードへ移行します。', voice: [0.9, 0.95] },
  seraphim: { bg: 'cosmos', motion: 'descend', fx: 'feathers', cam: 'tiltDown', color: '#e8f4ff', line: '軌道管理AIセラフィム。演算完了──あなたの勝率を、最大化します。', voice: [1.1, 0.85], motif: [12, 7, 4, 0, 7, 12] },
  chronoa: { bg: 'clock', motion: 'fade', fx: 'clock', cam: 'orbit', color: '#9ab0ff', line: '時の観測者、クロノア。この出会いは、何度目の未来かしら。', voice: [1.05, 0.85], motif: [0, 4, 7, 11, 7, 4] },
  meru: { bg: 'gothic', motion: 'spin', fx: 'stars', cam: 'pushIn', color: '#e8c8ff', line: 'メルは、お人形……でも、麻雀は打てるの。', voice: [1.5, 0.85] },
  veronica: { bg: 'rose', motion: 'bloom', fx: 'rose', cam: 'panL', color: '#ff4d6d', line: '薔薇園の主ヴェロニカ。棘があるのは、私の打ち筋も同じよ。', voice: [1.05, 0.9] },
  alicia: { bg: 'bloodmoon', motion: 'warp', fx: 'shadow', cam: 'tiltUp', color: '#ff5a7a', line: '月下の吸血姫アリシア。あなたの運、少しだけいただくわ。', voice: [1.15, 0.88] },
  luciela: { bg: 'abyss', motion: 'descend', fx: 'feathers', cam: 'shakeIn', color: '#b05aff', line: '堕ちた天使ルシエラ。翼を失っても、勝利だけは手放さない。', voice: [0.95, 0.85], motif: [0, 1, 5, 8, 7] },
  evangeline: { bg: 'cathedral', motion: 'rise', fx: 'light', cam: 'tiltUp', color: '#fff0c0', line: '聖堂の歌姫エヴァンジェリン。祈りの歌を、あなたの勝利に。', voice: [1.25, 0.85], motif: [0, 4, 7, 12, 16, 19] },
  pipi: { bg: 'gears', motion: 'dash', fx: 'gears', cam: 'panR', color: '#ffb060', line: 'ピピだよ！工房仕込みの手際で、ガンガンアガるからね！', voice: [1.55, 1.15] },
  edgar: { bg: 'airship', motion: 'slideL', fx: 'gears', cam: 'panL', color: '#d8a060', line: '機関士エドガー。蒸気圧よし、出航準備完了だ。', voice: [0.8, 1] },
  victoria: { bg: 'clock', motion: 'fade', fx: 'clock', cam: 'tiltUp', color: '#e8c890', line: '時計塔の女主人ヴィクトリア。時間は正確に、勝利は優雅に。', voice: [1.05, 0.9] },
  michael: { bg: 'sky', motion: 'descend', fx: 'feathers', cam: 'tiltDown', color: '#fff0d0', line: '郵便配達のミカエルです！あなた宛ての幸運、お届けに来ました！', voice: [1.1, 1.1] },
  lucien: { bg: 'stage', motion: 'spin', fx: 'cards', cam: 'orbit', color: '#ff6ad0', line: '仮面の奇術師リュシアン。種も仕掛けもございません──さあ、ご覧あれ。', voice: [0.9, 0.95] },
  nova: { bg: 'stage', motion: 'burst', fx: 'confetti', cam: 'pushIn', color: '#ff7ad9', line: '銀河のアイドル、ノヴァだよっ！今日の主役は、キミと私！', voice: [1.5, 1.1], motif: [0, 4, 7, 12, 11, 12] },
  iris: { bg: 'rainbow', motion: 'rise', fx: 'rainbow', cam: 'orbit', color: '#a0f0ff', line: '虹を渡ってきたの。イリスと一緒に、七色の未来を見に行こう。', voice: [1.35, 0.95], motif: [0, 2, 4, 7, 9, 12, 14] },
};

/** 世界観ごとの既定（専用定義がないキャラ用） */
export const WORLD_DEFAULT: Record<string, Omit<MovieDef, 'line'>> = {
  '現代・学園': { bg: 'classroom', motion: 'dash', fx: 'stars', cam: 'pushIn', color: '#ffd36b', voice: [1.2, 1] },
  'ファンタジー': { bg: 'forest', motion: 'bloom', fx: 'light', cam: 'tiltUp', color: '#9affc8', voice: [1.1, 0.95] },
  '和風・神話': { bg: 'shrine', motion: 'fade', fx: 'petals', cam: 'panR', color: '#ff8aa0', voice: [1.1, 0.9] },
  'SF': { bg: 'circuit', motion: 'warp', fx: 'binary', cam: 'pushIn', color: '#5affc8', voice: [1, 1] },
  'ゴシック': { bg: 'gothic', motion: 'fade', fx: 'rose', cam: 'tiltUp', color: '#e8c8ff', voice: [1.1, 0.9] },
  'スチームパンク': { bg: 'gears', motion: 'slideL', fx: 'gears', cam: 'panL', color: '#ffb060', voice: [1, 1] },
  'その他': { bg: 'cosmos', motion: 'rise', fx: 'stars', cam: 'orbit', color: '#ffe08a', voice: [1.1, 1] },
};

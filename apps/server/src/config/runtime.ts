/**
 * 管理画面から変更できる実行時設定（D-055）。
 * 既定値はソースのカタログ・定数。管理者が変更した値だけ game_config テーブルに保存し、起動時と変更時にメモリへ読み込む。
 * サーバーは単一インスタンス（Node 1プロセス / Durable Object 1個）なので、保存と同時に即時反映される。
 */
import type { DB } from '../db/index.js';
import { BANNERS, Banner, CHARACTERS, COSTUMES, RARITIES, Rarity } from './catalog.js';
import { ACTION_FX, ActionFx, FX_CATEGORIES, FxCategory, STICK_ANIMS, STICK_DECOS, STICK_PATTERNS, fxPool, fxSignature } from './actionfx.js';
import { GAME_COMPLETE_REWARD, GAME_REWARD_DAILY_CAP, INITIAL_CC, LOGIN_DAILY, RANK_BASE } from './progression.js';
import { MAX_LEVEL, PERSONALITIES } from '@mc/ai';

export interface GameSettings {
  /** 新規対局の既定ルール（段位戦は常にこの値。CPU戦・友人戦は作成者の指定が優先） */
  rules: { aka: boolean; kuitan: boolean; kuikae: boolean; abortiveDraws: boolean; multiRon: 'atamahane' | 'double' };
  rank: { base4: number[]; base3: number[]; tonpuuMult: number };
  rewards: {
    gameComplete: number; dailyCap: number; loginDaily: number;
    /** D-083: CPU戦・段位戦の歩合報酬。基本報酬 battleBase、開始点からの増加分×battleRate。battleAdd=true なら基本＋歩合、false なら多い方 */
    battleBase: number; battleRate: number; battleAdd: boolean;
  };
  cpu: { minLevel: number; maxLevel: number; personalities: string[]; botFillMs: number };
  fx: { afxDefaultOn: boolean; afxCallMaxMs: number };
  initial: { cc: number; items: { type: string; id: string }[] };
  maintenance: { on: boolean; message: string };
}

export const DEFAULT_SETTINGS: GameSettings = {
  rules: { aka: true, kuitan: true, kuikae: false, abortiveDraws: true, multiRon: 'atamahane' },
  rank: { base4: [...RANK_BASE[4]], base3: [...RANK_BASE[3]], tonpuuMult: 0.6 },
  rewards: { gameComplete: GAME_COMPLETE_REWARD, dailyCap: GAME_REWARD_DAILY_CAP, loginDaily: LOGIN_DAILY, battleBase: 300, battleRate: 0.1, battleAdd: true },
  cpu: { minLevel: 1, maxLevel: MAX_LEVEL, personalities: Object.keys(PERSONALITIES), botFillMs: 15000 },
  fx: { afxDefaultOn: true, afxCallMaxMs: 1500 },
  initial: { cc: INITIAL_CC, items: [] },
  maintenance: { on: false, message: '' },
};

/** 管理用に拡張した演出（公開設定・期間限定） */
export type RuntimeFx = ActionFx & { published?: boolean; from?: string | null; until?: string | null };
/** 管理用に拡張したガチャ（公開設定・排出対象の明示指定） */
export type RuntimeBanner = Banner & {
  visible?: boolean; items?: string[];
  /** Phase 5（D-065）: 同レアリティ内の個別排出比率（重み。未指定=1） */
  weights?: Record<string, number>;
  /** バナー画像・ロゴ（素材ID）・説明 */
  image?: string | null; logo?: string | null; description?: string;
  /** 1人あたりの抽選回数上限（無料分を含む。未指定=無制限） */
  limit?: number;
  /** Phase 6（D-066）: ガチャ演出に使う管理者作成アニメーション（未設定=標準演出） */
  anims?: { start?: string | null; result?: string | null; byRarity?: Record<string, string> };
  /**
   * D-085: ガチャ専用の交換ポイント（キャラガチャのみ）。重複はこのポイントになり、このガチャの管理者作成キャラと交換できる。
   * outsiderMult: 管理者作成ではない（標準）キャラが重複した時の倍率
   */
  exchange?: { name: string; outsiderMult: number } | null;
};

const state = {
  settings: structuredClone(DEFAULT_SETTINGS) as GameSettings,
  banners: BANNERS.map((b) => ({ ...b, visible: true })) as RuntimeBanner[],
  fx: ACTION_FX.map((f) => ({ ...f, published: true })) as RuntimeFx[],
  loaded: null as Promise<void> | null,
};

export const settings = () => state.settings;
export const banners = () => state.banners;
/** D-070: 管理者作成アニメーション（麻雀演出）由来の演出アイテム。animations.ts が登録する */
let derivedFx: () => RuntimeFx[] = () => [];
export const setDerivedFx = (f: () => RuntimeFx[]) => { derivedFx = f; };
/** 保存済み（レシピ）演出のみ。管理画面の演出編集で保存する対象 */
export const recipeFxItems = () => state.fx;
export const fxItems = (): RuntimeFx[] => { const d = derivedFx(); return d.length ? [...state.fx, ...d] : state.fx; };
export const fxFind = (id: string) => state.fx.find((f) => f.id === id) ?? derivedFx().find((f) => f.id === id);

const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10); // JST 日付
const nowJst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 16); // JST 'YYYY-MM-DDTHH:MM'
/** 期間判定（日本時間）。日付のみの終了日はその日の 23:59 まで、日時指定はその分まで */
const inPeriod = (from?: string | null, until?: string | null) => {
  const n = nowJst(), d = today();
  return (!from || from <= (from.length > 10 ? n : d)) && (!until || (until.length > 10 ? n < until : d <= until));
};
export const bannerOpen = (b: RuntimeBanner) => b.visible !== false && inPeriod(b.startAt, b.endAt);
/** ガチャ排出対象の演出（公開中・期間内・ガチャ入手） */
export const fxInPool = (f: RuntimeFx) => f.acquisition === 'gacha' && f.published !== false && inPeriod(f.from, f.until);

export function poolOf(b: RuntimeBanner, r: Rarity): string[] {
  const w = b.weights;
  return w ? rawPool(b, r).filter((id) => (w[id] ?? 1) > 0) : rawPool(b, r);
}
/** 同レアリティ内の重み（未指定=1） */
export const weightOf = (b: RuntimeBanner, id: string) => b.weights?.[id] ?? 1;
function rawPool(b: RuntimeBanner, r: Rarity): string[] {
  if (b.items?.length) {
    const fromList = (id: string) => b.kind === 'character' ? CHARACTERS.find((c) => c.id === id)?.rarity : b.kind === 'costume' ? COSTUMES.find((c) => c.id === id)?.rarity : (() => { const f = fxFind(id); return f && f.published !== false ? f.rarity : undefined; })();
    return b.items.filter((id) => fromList(id) === r);
  }
  if (b.kind === 'character') return CHARACTERS.filter((c) => c.rarity === r && c.acquisition === 'gacha').map((c) => c.id);
  if (b.kind === 'actionfx') return fxItems().filter((f) => f.rarity === r && fxInPool(f) && fxPool(f) === b.pool).map((f) => f.id);
  return COSTUMES.filter((c) => c.rarity === r && c.acquisition === 'gacha').map((c) => c.id);
}

// ---------------- 検証 ----------------
const HEX = /^#[0-9a-fA-F]{3,8}$/;
const isInt = (v: unknown, min = 0, max = 1e9) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const fail = (m: string): never => { throw Object.assign(new Error(m), { admin: true }); };
const DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;
const ASSET_ID = /^a_[0-9a-f]{24}$/;

export function validateBanners(list: RuntimeBanner[]) {
  if (!Array.isArray(list)) fail('ガチャ一覧が不正です');
  const ids = new Set<string>();
  for (const b of list) {
    if (typeof b.id !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(b.id)) fail(`ガチャIDが不正です: ${b.id}`);
    if (ids.has(b.id)) fail(`ガチャIDが重複しています: ${b.id}`);
    ids.add(b.id);
    if (typeof b.name !== 'string' || !b.name || b.name.length > 60) fail(`${b.id}: 名前が不正です`);
    if (!['character', 'costume', 'actionfx'].includes(b.kind)) fail(`${b.id}: 種類が不正です`);
    if (typeof b.pool !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(b.pool)) fail(`${b.id}: 天井プールIDが不正です`);
    if (!DATE.test(b.startAt) || (b.endAt !== null && !DATE.test(b.endAt))) fail(`${b.id}: 開催期間の日付が不正です（YYYY-MM-DD）`);
    if (b.endAt && b.endAt < b.startAt) fail(`${b.id}: 終了日が開始日より前です`);
    for (const [label, rates] of [['通常枠', b.rates], ['確定枠', b.guaranteedRates]] as const) {
      let sum = 0;
      for (const [r, v] of Object.entries(rates ?? {})) {
        if (!RARITIES.includes(r as Rarity) || typeof v !== 'number' || !(v >= 0)) fail(`${b.id}: ${label}の確率が不正です`);
        // 抽選は 0.001% 単位
        if (Math.abs(Math.round(v * 1000) - v * 1000) > 1e-6) fail(`${b.id}: ${label}の確率は小数第3位までです`);
        sum += Math.round(v * 1000);
      }
      if (sum !== 100_000) fail(`${b.id}: ${label}の排出率の合計が100%ではありません（${(sum / 1000).toFixed(3)}%）`);
    }
    if (b.items !== undefined && (!Array.isArray(b.items) || b.items.some((x) => typeof x !== 'string'))) fail(`${b.id}: 排出対象が不正です`);
    if (b.weights !== undefined) {
      if (typeof b.weights !== 'object' || b.weights === null || Array.isArray(b.weights)) fail(`${b.id}: 個別排出比率が不正です`);
      for (const [k, v] of Object.entries(b.weights)) if (typeof k !== 'string' || k.length > 60 || !isInt(v, 0, 10000)) fail(`${b.id}: 個別排出比率は0〜10000の整数です（${k}）`);
    }
    for (const k of ['image', 'logo'] as const) if (b[k] !== undefined && b[k] !== null && (typeof b[k] !== 'string' || !ASSET_ID.test(b[k] as string))) fail(`${b.id}: ${k === 'image' ? 'バナー画像' : 'ロゴ'}が不正です`);
    if (b.description !== undefined && (typeof b.description !== 'string' || b.description.length > 500)) fail(`${b.id}: 説明は500文字以内です`);
    if (b.limit !== undefined && b.limit !== null && !isInt(b.limit, 1, 100000)) fail(`${b.id}: 回数上限は1〜100000です`);
    if (b.anims !== undefined && b.anims !== null) {
      const A = /^an_[0-9a-f]{16}$/;
      const ok = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && A.test(v));
      if (typeof b.anims !== 'object' || !ok(b.anims.start) || !ok(b.anims.result)) fail(`${b.id}: 演出アニメーションの指定が不正です`);
      const br = b.anims.byRarity ?? {};
      if (typeof br !== 'object' || Array.isArray(br) || Object.entries(br).some(([k, v]) => !/^[A-Z0-9_]{1,12}$/.test(k) || !ok(v) || !v)) fail(`${b.id}: レアリティ別演出の指定が不正です`);
    }
    if (b.exchange !== undefined && b.exchange !== null) {
      const e = b.exchange;
      if (b.kind !== 'character') fail(`${b.id}: 専用交換ポイントはキャラクターガチャのみ設定できます`);
      if (typeof e !== 'object' || typeof e.name !== 'string' || !e.name.trim() || e.name.length > 20) fail(`${b.id}: 専用交換ポイントの名前は1〜20文字です`);
      if (typeof e.outsiderMult !== 'number' || !(e.outsiderMult >= 1 && e.outsiderMult <= 10)) fail(`${b.id}: 標準キャラ重複時の倍率は1〜10です`);
    }
    for (const [r, v] of Object.entries(b.rates)) if ((v ?? 0) > 0 && poolOf(b, r as Rarity).length === 0) fail(`${b.id}: ${r} の排出対象がありません`);
    for (const [r, v] of Object.entries(b.guaranteedRates)) if ((v ?? 0) > 0 && poolOf(b, r as Rarity).length === 0) fail(`${b.id}: 確定枠 ${r} の排出対象がありません`);
    if (b.pity.ur !== undefined && !isInt(b.pity.ur, 1, 10000)) fail(`${b.id}: UR天井が不正です`);
    if (b.pity.lr !== undefined && !isInt(b.pity.lr, 1, 10000)) fail(`${b.id}: LR天井が不正です`);
    if (!isInt(b.costSingle, 0, 1e6) || !isInt(b.costTen, 0, 1e7)) fail(`${b.id}: 価格が不正です`);
    if (typeof b.freeDaily !== 'boolean') fail(`${b.id}: 無料設定が不正です`);
  }
}

const PARTS = new Set(['rings', 'rays', 'glyph', 'slash', 'pillar', 'crack', 'portal', 'orb', 'grid', 'waves', 'shards', 'circle', 'bands', 'lightning', 'meteor', 'clock', 'gear', 'curtain', 'iris', 'eclipse', 'flash', 'mirror', 'hexes', 'pulse', 'wall', 'giant', 'smoke']);
export function validateFx(list: RuntimeFx[]) {
  if (!Array.isArray(list)) fail('演出一覧が不正です');
  const ids = new Set<string>();
  for (const f of list) {
    if (typeof f.id !== 'string' || !/^fx_[a-z]+_[a-z0-9_]{1,40}$/.test(f.id)) fail(`演出IDが不正です（fx_カテゴリ_英数字）: ${f.id}`);
    if (ids.has(f.id)) fail(`演出IDが重複しています: ${f.id}`);
    ids.add(f.id);
    if (!FX_CATEGORIES.includes(f.category)) fail(`${f.id}: カテゴリが不正です`);
    if (!RARITIES.includes(f.rarity)) fail(`${f.id}: レアリティが不正です`);
    if (typeof f.name !== 'string' || !f.name || f.name.length > 30) fail(`${f.id}: 名前が不正です`);
    if (typeof f.icon !== 'string' || f.icon.length > 8 || typeof f.color !== 'string' || !/^#[0-9a-fA-F]{3,8}$/.test(f.color)) fail(`${f.id}: アイコン・色が不正です`);
    if (!['default', 'gacha'].includes(f.acquisition)) fail(`${f.id}: 入手方法が不正です`);
    if (f.pool !== undefined && (typeof f.pool !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(f.pool))) fail(`${f.id}: ガチャプールIDが不正です`);
    if ((f.from && !DATE.test(f.from)) || (f.until && !DATE.test(f.until))) fail(`${f.id}: 期間の日付が不正です`);
    const r = f.recipe;
    if (!r || !isInt(r.dur, 300, 6000) || !r.bg || !Array.isArray(r.bg.c) || !Array.isArray(r.parts) || r.parts.length > 10 || !r.word || !r.sfx) fail(`${f.id}: 演出データ（レシピ）が不正です`);
    for (const p of r.parts) if (!PARTS.has(p.p) || typeof p.c !== 'string') fail(`${f.id}: 部品 ${p.p} が不正です`);
    if (f.category === 'stick') {
      const k = f.stick;
      if (!k || !STICK_PATTERNS.includes(k.pat) || !STICK_ANIMS.includes(k.anim) || !Array.isArray(k.body) || k.body.length !== 2 || !k.body.every((c) => HEX.test(c)) || !HEX.test(k.mark) || (k.glow !== undefined && !HEX.test(k.glow)) || (k.g !== undefined && (typeof k.g !== 'string' || k.g.length > 4)) || (k.deco !== undefined && !STICK_DECOS.includes(k.deco))) fail(`${f.id}: 供託棒スキンのデータが不正です`);
    } else if (f.stick) fail(`${f.id}: 供託棒以外にスキンデータは指定できません`);
    if (r.voice !== undefined && (typeof r.voice !== 'string' || r.voice.length > 60)) fail(`${f.id}: ボイスが不正です`);
  }
  for (const c of FX_CATEGORIES) {
    const std = list.find((f) => f.id === `fx_${c}_std`);
    if (!std || std.category !== c || std.acquisition !== 'default') fail(`標準演出 fx_${c}_std は削除・変更できません`);
  }
  // 同一カテゴリで部品構成まで同じ「色違い」は禁止
  for (const c of FX_CATEGORIES) {
    const sig = new Map<string, string>();
    for (const f of list.filter((x) => x.category === c)) {
      const s = fxSignature(f);
      if (sig.has(s)) fail(`${f.id} は ${sig.get(s)} と色違いの同じ構成です。部品・文字の動きなどを変えてください`);
      sig.set(s, f.id);
    }
  }
}

function num(v: unknown, min: number, max: number, label: string) { if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail(`${label}が不正です（${min}〜${max}）`); return v as number; }
export function validateSettings(s: GameSettings) {
  const r = s.rules;
  for (const k of ['aka', 'kuitan', 'kuikae', 'abortiveDraws'] as const) if (typeof r[k] !== 'boolean') fail(`ルール ${k} が不正です`);
  if (!['atamahane', 'double'].includes(r.multiRon)) fail('ダブロン設定が不正です');
  if (!Array.isArray(s.rank.base4) || s.rank.base4.length !== 4 || !Array.isArray(s.rank.base3) || s.rank.base3.length !== 3) fail('段位ポイントの配列長が不正です');
  for (const v of [...s.rank.base4, ...s.rank.base3]) num(v, -500, 500, '段位ポイント');
  num(s.rank.tonpuuMult, 0, 2, '東風戦倍率');
  num(s.rewards.gameComplete, 0, 10000, '対局報酬'); num(s.rewards.dailyCap, 0, 1000, '報酬の1日上限回数'); num(s.rewards.loginDaily, 0, 100000, 'ログイン報酬');
  num(s.rewards.battleBase, 0, 100000, '対局の基本報酬'); num(s.rewards.battleRate, 0, 10, '歩合（点あたりCC）');
  if (typeof s.rewards.battleAdd !== 'boolean') fail('歩合の加算方式が不正です');
  for (const k of ['gameComplete', 'dailyCap', 'loginDaily', 'battleBase'] as const) if (!Number.isInteger(s.rewards[k])) fail('報酬は整数で指定してください');
  num(s.cpu.minLevel, 1, MAX_LEVEL, 'CPU最小レベル'); num(s.cpu.maxLevel, 1, MAX_LEVEL, 'CPU最大レベル');
  if (s.cpu.minLevel > s.cpu.maxLevel) fail('CPUレベルの範囲が不正です');
  if (!Array.isArray(s.cpu.personalities) || !s.cpu.personalities.length || s.cpu.personalities.some((p) => !(p in PERSONALITIES))) fail('CPU性格の指定が不正です（1つ以上）');
  num(s.cpu.botFillMs, 3000, 120000, '段位戦ボット補充時間');
  if (typeof s.fx.afxDefaultOn !== 'boolean') fail('演出設定が不正です');
  num(s.fx.afxCallMaxMs, 300, 4000, '鳴き演出の最大時間');
  if (!Number.isInteger(s.initial.cc)) fail('初期CCは整数です');
  num(s.initial.cc, 0, 1e7, '初期CC');
  if (!Array.isArray(s.initial.items) || s.initial.items.length > 50) fail('初期配布アイテムが不正です');
  if (typeof s.maintenance.on !== 'boolean' || typeof s.maintenance.message !== 'string' || s.maintenance.message.length > 300) fail('メンテナンス設定が不正です');
}

// ---------------- 読み込み・保存 ----------------
async function readKey<T>(db: DB, key: string): Promise<T | null> {
  const r = await db.prepare('SELECT value FROM game_config WHERE key = ?').get(key) as { value: string } | undefined;
  if (!r) return null;
  try { return JSON.parse(r.value) as T; } catch { return null; }
}

/** 起動後最初のリクエストで1回だけ読み込む。保存値が壊れていたら既定値のまま（ログに記録） */
/** 保存済みの演出一覧に、保存後に追加されたカテゴリ（例: リーチ・供託棒）のカタログ分を補う（管理者の編集は保持） */
/** 保存済みの演出一覧に、未登録の「カテゴリ×プール」の演出を追記（新カテゴリ・新しい期間限定ガチャの追加時） */
export function withNewCategories(saved: RuntimeFx[]): RuntimeFx[] {
  const key = (f: { category: string; pool?: string }) => `${f.category}|${fxPool(f)}`;
  const have = new Set(saved.map(key));
  // 保存時にプール未指定だった演出は、カタログ側のプール移動（例: 供託棒→供託棒ガチャ）に追従する
  saved = saved.map((f) => { const c = f.pool === undefined ? ACTION_FX.find((x) => x.id === f.id) : undefined; return c?.pool ? { ...f, pool: c.pool } : f; });
  const ids = new Set(saved.map((f) => f.id));
  return [...saved, ...ACTION_FX.filter((f) => !have.has(key(f)) && !ids.has(f.id)).map((f) => ({ ...f, published: true }))];
}

/** 保存済みのガチャ一覧に、カタログへ新しく追加されたガチャを追記（保存後に追加された期間限定ガチャ用） */
export function withNewBanners(saved: RuntimeBanner[]): RuntimeBanner[] {
  const ids = new Set(saved.map((b) => b.id));
  return [...saved, ...BANNERS.filter((b) => !ids.has(b.id) && !KNOWN_BANNERS_AT_RELEASE.has(b.id)).map((b) => ({ ...b, visible: true }))];
}
/** 管理者が削除できる既存ガチャ（再追加しない）。新しく追加したガチャだけを自動追記する */
const KNOWN_BANNERS_AT_RELEASE = new Set(['standard', 'costume', 'actionfx']);

export function ensureLoaded(db: DB): Promise<void> {
  state.loaded ??= (async () => {
    try {
      const s = await readKey<Partial<GameSettings>>(db, 'settings');
      if (s) { const m = mergeSettings(s); validateSettings(m); state.settings = m; }
    } catch (e) { console.error('settings load failed', (e as Error).message); }
    try { const b = await readKey<RuntimeBanner[]>(db, 'banners'); if (b) { const m = withNewBanners(b); validateBanners(m); state.banners = m; } } catch (e) { console.error('banners load failed', (e as Error).message); }
    try {
      const f = await readKey<RuntimeFx[]>(db, 'actionfx');
      if (f) { const m = withNewCategories(f); validateFx(m); state.fx = m; try { validateBanners(state.banners); } catch { /* 演出変更で排出対象が空になった場合は表示のみ（抽選時に拒否） */ } }
    } catch (e) { console.error('actionfx load failed', (e as Error).message); }
  })();
  return state.loaded;
}

export function mergeSettings(p: Partial<GameSettings>): GameSettings {
  const d = structuredClone(DEFAULT_SETTINGS);
  const out = { ...d } as Record<string, unknown>;
  for (const k of Object.keys(d) as (keyof GameSettings)[]) {
    const v = (p as Record<string, unknown>)[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = { ...(d[k] as object), ...(v as object) };
  }
  return out as unknown as GameSettings;
}

/** 保存（呼び出し側で検証済みであること）。変更前の値を admin_backups に退避してから書き込む */
export async function saveKey(db: DB, key: 'settings' | 'banners' | 'actionfx', value: unknown, actorId: number) {
  const before = key === 'settings' ? state.settings : key === 'banners' ? state.banners : state.fx;
  await db.prepare('INSERT INTO admin_backups (kind, label, data, created_by, created_at) VALUES (?,?,?,?,?)').run('config', `before:${key}`, JSON.stringify(before), actorId, Date.now());
  await db.prepare('INSERT INTO game_config (key, value, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .run(key, JSON.stringify(value), Date.now(), actorId);
  if (key === 'settings') state.settings = value as GameSettings;
  else if (key === 'banners') state.banners = value as RuntimeBanner[];
  else state.fx = value as RuntimeFx[];
}

/** テスト用: メモリ上の設定を既定値へ戻す */
export function resetRuntimeForTests() {
  state.settings = structuredClone(DEFAULT_SETTINGS);
  state.banners = BANNERS.map((b) => ({ ...b, visible: true }));
  state.fx = ACTION_FX.map((f) => ({ ...f, published: true }));
  state.loaded = null;
}

export type { FxCategory };

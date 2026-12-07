/**
 * アニメーション制作（D-061 / Phase 2）。管理者が画像・ロゴ・効果音を並べて表示時間や動きを数値で設定する。
 * データは「レイヤー（素材）× 時間範囲」の形式で保存し、Phase 3 のタイムライン UI もこの形式をそのまま編集する。
 * 再生は Web の共通プレイヤー（AnimPlayer）が行い、サーバーは構造・数値範囲・素材の種類を検証する。
 */
import type { DB } from './db/index.js';
import type { Content } from './content.js';
import { err } from './util.js';
import { banners, setDerivedFx, type RuntimeFx } from './config/runtime.js';
import { ANIM_FX_CATEGORIES, type FxCategory } from './config/actionfx.js';
import { RARITIES, type Rarity } from './config/catalog.js';

export const ANIM_ACTIONS = ['pon', 'chi', 'kan', 'riichi', 'tsumo', 'ron', 'special'] as const;
export type AnimAction = typeof ANIM_ACTIONS[number];
/** video はガチャ演出のみ（D-073） */
export const LAYER_TYPES = ['image', 'text', 'effect', 'sound', 'video'] as const;
export const EFFECTS = ['flash', 'rays', 'rings', 'sparkle', 'darken', 'vignette', 'speedlines'] as const;
export const MOVES = ['none', 'left', 'right', 'up', 'down', 'zoomIn', 'zoomOut', 'custom'] as const;
export const EASES = ['linear', 'easeOut', 'easeIn', 'easeInOut', 'back', 'bounce'] as const;

export interface AnimLayer {
  id: string; type: typeof LAYER_TYPES[number]; name: string;
  asset: string | null; text: string; effect: typeof EFFECTS[number] | null; color: string;
  /** ミリ秒 */
  start: number; end: number; fadeIn: number; fadeOut: number;
  /** 画面中央からの位置（画面幅・高さに対する%）と幅（画面幅に対する%） */
  x: number; y: number; w: number;
  scaleFrom: number; scaleTo: number; rotateFrom: number; rotateTo: number; opacity: number;
  move: typeof MOVES[number]; dx: number; dy: number; ease: typeof EASES[number];
  glow: string | null; glowSize: number; shake: number; volume: number; hidden: boolean;
  /** 動画のみ: 表示時間が動画より長い場合に繰り返す */
  loop?: boolean;
}
export const ANIM_KINDS = ['gacha', 'mahjong'] as const;
export type AnimKind = typeof ANIM_KINDS[number];
export interface AnimData {
  /** 種類（D-069）: gacha=ガチャ演出（開始・登場・結果前）、mahjong=麻雀演出（D-070: 演出アイテムとして入手・装備） */
  kind: AnimKind;
  /** D-070: 麻雀演出のアイテム設定（所属カテゴリ・レアリティ・排出プール）。ガチャ演出は null */
  item: AnimItem | null;
  name: string; description: string; rarities: string[];
  thumb: string | null; logo: string | null; main: string | null; bg: string | null;
  dur: number; bgColor: string; bgm: string | null; bgmVolume: number; shake: number;
  layers: AnimLayer[];
  /** Phase 4 の自動挿入（D-070 で廃止。互換のため形だけ保持し常に OFF） */
  auto: { on: boolean; actions: AnimAction[]; timing: 'start' | 'replace'; priority: number; random: boolean; gachas: string[]; chars: string[] };
}
/** 対局中の表示位置: full=画面全体 / seat=演出したプレイヤーの手元（席の近く）（D-075） */
export const ANIM_DISPLAYS = ['full', 'seat'] as const;
export type AnimDisplay = typeof ANIM_DISPLAYS[number];
export interface AnimItem { category: FxCategory; rarity: Rarity; pool: string | null; icon: string; color: string; display: AnimDisplay }
export type AnimStatus = 'draft' | 'published' | 'hidden';
export interface AnimRow extends AnimData { id: string; status: AnimStatus; version: number; created_at: number; updated_at: number; created_by: number | null }

const HEX = /^#[0-9a-fA-F]{3,8}$/;
const ASSET = /^a_[0-9a-f]{24}$/;
const MAX_LAYERS = 40;
/** アニメーションの最大長（D-078: ガチャ演出を一括で最大60秒表示できるよう 30秒→60秒） */
const MAX_DUR = 60000;

/** 種類が未保存の旧データは、自動挿入ONなら麻雀演出、それ以外はガチャ演出とみなす。麻雀演出でアイテム設定が無ければ自動挿入の対象アクションから決める */
const withKind = (d: any) => {
  const kind = ANIM_KINDS.includes(d.kind) ? d.kind : d.auto?.on ? 'mahjong' : 'gacha';
  const act = d.auto?.actions?.[0];
  const item = kind === 'mahjong' ? d.item ? { display: 'full', ...d.item } : { category: act === 'special' || !ANIM_FX_CATEGORIES.includes(act) ? 'other' : act, rarity: 'N', pool: null, icon: '🎬', color: '#ffcc66', display: 'full' } : null;
  return { ...d, kind, item, auto: { ...d.auto, on: false } };
};
/** アニメーション → 演出アイテムID（カテゴリ変更でも変わらない） */
export const animFxId = (animId: string) => `fx_anim_${animId.slice(3)}`;

export function createAnimations(db: DB, content: Content) {
  const state = { list: [] as AnimRow[], loaded: null as Promise<void> | null };
  content.usageHooks.push((id) => state.list.filter((a) => JSON.stringify(a).includes(id)).map((a) => ({ type: 'animation', id: a.id, name: a.name })));

  function ensure() {
    state.loaded ??= (async () => {
      try {
        const rows = await db.prepare('SELECT * FROM admin_animations WHERE deleted_at IS NULL ORDER BY created_at').all() as any[];
        state.list = rows.map((r) => ({ ...withKind(JSON.parse(r.data)), id: r.id, status: r.status, version: Number(r.version), created_at: Number(r.created_at), updated_at: Number(r.updated_at), created_by: r.created_by === null ? null : Number(r.created_by) }));
      } catch (e) { console.error('animations load failed', (e as Error).message); }
    })();
    state.loaded.catch(() => { state.loaded = null; });
    return state.loaded;
  }

  const num = (v: unknown, d: number, min: number, max: number, name: string) => {
    if (v === undefined || v === null || v === '') return d;
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) throw err(400, 'invalid', `${name}は${min}〜${max}で指定してください。`);
    return Math.round(n * 1000) / 1000;
  };
  const str = (v: unknown, name: string, max: number, required = false) => {
    if (v === undefined || v === null || v === '') { if (required) throw err(400, 'invalid', `${name}を入力してください。`); return ''; }
    if (typeof v !== 'string' || v.length > max) throw err(400, 'invalid', `${name}は${max}文字以内で入力してください。`);
    return v.trim();
  };
  const color = (v: unknown, d: string, name: string) => { if (v === undefined || v === null || v === '') return d; if (typeof v !== 'string' || !HEX.test(v)) throw err(400, 'invalid', `${name}の色が不正です。`); return v; };
  const pick = <T extends string>(v: unknown, list: readonly T[], d: T, name: string): T => { if (v === undefined || v === null || v === '') return d; if (!list.includes(v as T)) throw err(400, 'invalid', `${name}が不正です。`); return v as T; };
  async function asset(v: unknown, name: string, kind: 'image' | 'audio' | 'video'): Promise<string | null> {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v !== 'string' || !ASSET.test(v)) throw err(400, 'invalid', `${name}の素材が不正です。`);
    const a = await content.getAsset(v);
    if (!a.mime.startsWith(`${kind}/`)) throw err(400, 'invalid', `${name}には${kind === 'image' ? '画像' : kind === 'audio' ? '音声' : '動画'}素材を指定してください。`);
    return v;
  }

  async function validate(x: Record<string, unknown>): Promise<AnimData> {
    const dur = num(x.dur, 3000, 300, MAX_DUR, '全体の長さ(ms)');
    const rawLayers = Array.isArray(x.layers) ? x.layers : [];
    if (rawLayers.length > MAX_LAYERS) throw err(400, 'invalid', `素材（レイヤー）は${MAX_LAYERS}個までです。`);
    const ids = new Set<string>();
    const layers: AnimLayer[] = [];
    for (const [i, raw] of rawLayers.entries()) {
      const l = (raw ?? {}) as Record<string, unknown>;
      const n = `素材${i + 1}`;
      const type = pick(l.type, LAYER_TYPES, 'image', `${n}の種類`);
      let id = typeof l.id === 'string' && /^[a-z0-9_-]{1,24}$/.test(l.id) ? l.id : `l${i}`;
      while (ids.has(id)) id += 'x';
      ids.add(id);
      const start = num(l.start, 0, 0, MAX_DUR, `${n}の表示開始`);
      const end = num(l.end, dur, 0, MAX_DUR, `${n}の表示終了`);
      if (end <= start && type !== 'sound') throw err(400, 'invalid', `${n}: 表示終了は表示開始より後にしてください。`);
      const fadeIn = num(l.fadeIn, 0, 0, MAX_DUR, `${n}のフェードイン`);
      const fadeOut = num(l.fadeOut, 0, 0, MAX_DUR, `${n}のフェードアウト`);
      if (type !== 'sound' && fadeIn + fadeOut > end - start) throw err(400, 'invalid', `${n}: フェードイン＋フェードアウトが表示時間を超えています。`);
      const layer: AnimLayer = {
        id, type, name: str(l.name, `${n}の名前`, 30) || n,
        asset: type === 'image' ? await asset(l.asset, n, 'image') : type === 'sound' ? await asset(l.asset, n, 'audio') : type === 'video' ? await asset(l.asset, n, 'video') : null,
        text: type === 'text' ? str(l.text, `${n}の文字`, 40, true) : '',
        effect: type === 'effect' ? pick(l.effect, EFFECTS, 'flash', `${n}のエフェクト`) : null,
        color: color(l.color, '#ffffff', n),
        start, end: type === 'sound' ? Math.max(end, start) : end, fadeIn, fadeOut,
        x: num(l.x, 0, -100, 100, `${n}の位置X`), y: num(l.y, 0, -100, 100, `${n}の位置Y`), w: num(l.w, 50, 1, 300, `${n}の幅`),
        scaleFrom: num(l.scaleFrom, 1, 0, 10, `${n}の拡大（開始）`), scaleTo: num(l.scaleTo, 1, 0, 10, `${n}の拡大（終了）`),
        rotateFrom: num(l.rotateFrom, 0, -3600, 3600, `${n}の回転（開始）`), rotateTo: num(l.rotateTo, 0, -3600, 3600, `${n}の回転（終了）`),
        opacity: num(l.opacity, 1, 0, 1, `${n}の透明度`),
        move: pick(l.move, MOVES, 'none', `${n}の移動`), dx: num(l.dx, 0, -200, 200, `${n}の移動量X`), dy: num(l.dy, 0, -200, 200, `${n}の移動量Y`),
        ease: pick(l.ease, EASES, 'easeOut', `${n}の動き方`),
        glow: l.glow ? color(l.glow, '#ffffff', `${n}の発光`) : null, glowSize: num(l.glowSize, 16, 0, 80, `${n}の発光の強さ`),
        shake: num(l.shake, 0, 0, 40, `${n}の揺れ`), volume: num(l.volume, 1, 0, 1, `${n}の音量`), hidden: l.hidden === true,
        ...(type === 'video' ? { loop: l.loop === true } : {}),
      };
      if (type === 'video' && !layer.asset) throw err(400, 'invalid', `${n}: 動画を選択してください。`);
      if (type === 'image' && !layer.asset) throw err(400, 'invalid', `${n}: 画像を選択してください。`);
      if (type === 'sound' && !layer.asset) throw err(400, 'invalid', `${n}: 効果音を選択してください。`);
      layers.push(layer);
    }
    const a = (x.auto ?? {}) as Record<string, unknown>;
    const actions = (Array.isArray(a.actions) ? a.actions : []).filter((v): v is AnimAction => ANIM_ACTIONS.includes(v as AnimAction));
    const rarities = (Array.isArray(x.rarities) ? x.rarities : []).filter((v): v is string => typeof v === 'string' && content.rarities().some((r) => r.id === v));
    const kind = pick(x.kind, ANIM_KINDS, (x.auto as any)?.on ? 'mahjong' : 'gacha', '種類');
    if (kind !== 'gacha' && layers.some((l) => l.type === 'video')) throw err(400, 'invalid', '動画はガチャ演出でのみ使えます。動画の素材を外すか、種類をガチャ演出にしてください。');
    let item: AnimItem | null = null;
    if (kind === 'mahjong') {
      const it = (x.item ?? {}) as Record<string, unknown>;
      if (!ANIM_FX_CATEGORIES.includes(it.category as FxCategory)) throw err(400, 'invalid', '所属（ポン・チー・カン・ツモ・ロン・リーチ・その他）を選択してください。');
      if (!RARITIES.includes(it.rarity as Rarity)) throw err(400, 'invalid', 'レアリティを選択してください。');
      if (it.pool !== undefined && it.pool !== null && it.pool !== '' && (typeof it.pool !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(it.pool))) throw err(400, 'invalid', '排出プールIDが不正です。');
      const icon = it.icon === undefined || it.icon === '' ? '🎬' : it.icon;
      if (typeof icon !== 'string' || [...icon].length > 4) throw err(400, 'invalid', 'アイコンは4文字以内です。');
      const display = it.display === undefined || it.display === null ? 'full' : it.display;
      if (!ANIM_DISPLAYS.includes(display as AnimDisplay)) throw err(400, 'invalid', '表示位置は「全画面」か「手元」を選択してください。');
      item = { category: it.category as FxCategory, rarity: it.rarity as Rarity, pool: (it.pool as string) || null, icon, color: color(it.color, '#ffcc66', 'アイコン色'), display: display as AnimDisplay };
    }
    return {
      kind, item,
      name: str(x.name, 'アニメーション名', 40, true), description: str(x.description, '説明', 300), rarities,
      thumb: await asset(x.thumb, 'サムネイル', 'image'), logo: await asset(x.logo, 'ロゴ', 'image'), main: await asset(x.main, 'メイン画像', 'image'), bg: await asset(x.bg, '背景画像', 'image'),
      dur, bgColor: color(x.bgColor, '#000000', '背景色'), bgm: await asset(x.bgm, 'BGM', 'audio'), bgmVolume: num(x.bgmVolume, 0.6, 0, 1, 'BGMの音量'), shake: num(x.shake, 0, 0, 40, '画面揺れ'),
      layers,
      auto: {
        on: false, actions: [...new Set(actions)], timing: a.timing === 'replace' ? 'replace' : 'start', priority: num(a.priority, 0, -1000, 1000, '優先順位'), random: a.random !== false,
        gachas: (Array.isArray(a.gachas) ? a.gachas : []).filter((v): v is string => typeof v === 'string').slice(0, 50).map((v) => v.slice(0, 40)),
        chars: (Array.isArray(a.chars) ? a.chars : []).filter((v): v is string => typeof v === 'string').slice(0, 200).map((v) => v.slice(0, 40)),
      },
    };
  }

  const newId = () => 'an_' + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
  const get = (id: string) => { const a = state.list.find((x) => x.id === id); if (!a) throw err(404, 'not_found', 'アニメーションが見つかりません。'); return a; };
  async function persist(a: AnimRow, actor: number) {
    const { id, status, version, created_at, created_by, updated_at, ...data } = a;
    await db.prepare('INSERT INTO admin_animations (id, data, status, version, created_by, created_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, status = excluded.status, version = excluded.version, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
      .run(id, JSON.stringify(data), status, version, created_by, created_at, updated_at, actor);
  }
  async function create(actor: number, body: Record<string, unknown>) {
    if (state.list.length >= 2000) throw err(400, 'limit', 'アニメーション数の上限です。');
    const data = await validate(body);
    const now = Date.now();
    const a: AnimRow = { ...data, id: newId(), status: 'draft', version: 1, created_at: now, updated_at: now, created_by: actor };
    await persist(a, actor);
    state.list.push(a);
    return a;
  }
  /** 演出アイテムとして所持しているプレイヤー数 */
  const owners = async (id: string) => Number((await db.prepare("SELECT COUNT(*) AS n FROM inventory WHERE item_type = 'actionfx' AND item_id = ?").get(animFxId(id)) as { n: number }).n);
  async function update(actor: number, id: string, body: Record<string, unknown>) {
    const a = get(id);
    if (body.version !== undefined && Number(body.version) !== a.version) throw err(409, 'conflict', '他の管理者が先に更新しました。再読み込みしてください。');
    const next = await validate(body);
    if (next.kind !== a.kind && usedBy(id).length) throw err(409, 'in_use', `使用中のため種類を変更できません（${usedBy(id).join('、')}）。`);
    if ((next.kind !== a.kind || next.item?.category !== a.item?.category || next.item?.rarity !== a.item?.rarity) && a.kind === 'mahjong' && await owners(id))
      throw err(409, 'in_use', '所持しているプレイヤーがいるため、種類・所属・レアリティは変更できません。');
    const before = structuredClone(a);
    Object.assign(a, next, { version: a.version + 1, updated_at: Date.now() });
    await persist(a, actor);
    return { before, after: a };
  }
  async function duplicate(actor: number, id: string) {
    const { id: _i, status: _s, version: _v, created_at: _c, updated_at: _u, created_by: _b, ...data } = get(id);
    return create(actor, { ...data, name: `${data.name.slice(0, 36)}（複製）` } as any);
  }
  async function setStatus(actor: number, id: string, status: AnimStatus) {
    if (!['draft', 'published', 'hidden'].includes(status)) throw err(400, 'invalid', '公開状態が不正です。');
    const a = get(id);
    if (status === 'published' && !a.layers.some((l) => l.type !== 'sound' && !l.hidden) && !a.bg && !a.main && !a.logo) throw err(400, 'invalid', '表示する素材がありません。');
    if (status === 'draft' && a.kind === 'mahjong' && a.status !== 'draft' && await owners(id)) throw err(409, 'in_use', '所持しているプレイヤーがいるため下書きに戻せません（非公開にすると排出だけ停止します）。');
    const before = a.status;
    Object.assign(a, { status, version: a.version + 1, updated_at: Date.now() });
    await persist(a, actor);
    return { before, after: status, anim: a };
  }
  /** 使用箇所（キャラ専用演出・レアリティの登場演出・ガチャ設定） */
  function usedBy(id: string) {
    const out: string[] = [];
    for (const c of content.chars()) if (c.fx.introAnim === id || c.fx.effect === id) out.push(`キャラ「${c.name}」`);
    for (const r of content.rarities()) if (r.introAnim === id) out.push(`レアリティ ${r.label}`);
    for (const b of banners()) if (b.anims && (b.anims.start === id || b.anims.result === id || Object.values(b.anims.byRarity ?? {}).includes(id))) out.push(`ガチャ「${b.name}」`);
    return out;
  }
  async function remove(actor: number, id: string) {
    const a = get(id);
    const used = usedBy(id);
    if (used.length) throw err(409, 'in_use', `使用中のため削除できません（${used.join('、')}）。非公開にしてください。`);
    if (a.kind === 'mahjong' && await owners(id)) throw err(409, 'in_use', '所持しているプレイヤーがいるため削除できません。非公開にしてください。');
    await db.prepare('UPDATE admin_animations SET deleted_at = ?, updated_by = ? WHERE id = ?').run(Date.now(), actor, id);
    state.list = state.list.filter((x) => x.id !== id);
    return a;
  }
  /** ゲームへ配信する公開分（再生に必要なデータのみ）。非公開の麻雀演出も所持者が再生できるよう配信する（排出は停止） */
  const published = () => state.list.filter((a) => a.status === 'published' || (a.status === 'hidden' && a.kind === 'mahjong')).map(({ created_by: _b, created_at: _c, ...a }) => a);
  /** D-070: 麻雀演出 → 演出アイテム（ガチャ・所持・装備・図鑑・交換は既存の演出アイテムの仕組みをそのまま使う） */
  function toFx(a: AnimRow): RuntimeFx {
    const it = a.item!;
    return {
      id: animFxId(a.id), name: a.name.slice(0, 30), category: it.category, rarity: it.rarity, icon: it.icon, color: it.color, acquisition: 'gacha', version: String(a.version),
      // レシピは再生時間のみ有効（表示はアニメーションで行う）。旧クライアント向けの最低限の内容
      recipe: { dur: Math.max(300, Math.min(6000, a.dur)), bg: { k: 'none', c: [] }, parts: [], word: { f: 'gothic', fill: '#ffffff', stroke: '#1a1240', glow: it.color, m: 'slam' }, sfx: { k: 'whoosh' } },
      pool: it.pool ?? 'anim', anim: a.id, published: a.status === 'published',
    };
  }
  let fxCache: RuntimeFx[] = [];
  let fxKey = '';
  setDerivedFx(() => {
    const src = state.list.filter((a) => a.kind === 'mahjong' && a.item && a.status !== 'draft');
    const key = src.map((a) => `${a.id}:${a.version}:${a.status}`).join('|');
    if (key !== fxKey) { fxKey = key; fxCache = src.map(toFx); }
    return fxCache;
  });

  /** ガチャ演出に指定できるか（存在し、種類が gacha）。null/空は可 */
  function assertGacha(ids: unknown[], where: string) {
    for (const v of ids) {
      // ID 形式でない値は従来どおり各保存処理側で null 化される
      if (typeof v !== 'string' || !/^an_[0-9a-f]{16}$/.test(v)) continue;
      const a = state.list.find((x) => x.id === v);
      if (!a) throw err(400, 'invalid', `${where}: アニメーションが見つかりません。`);
      if (a.kind !== 'gacha') throw err(400, 'invalid', `${where}: 「${a.name}」は麻雀演出のため、ガチャ演出には使えません。`);
    }
  }

  return { ensure, assertGacha, list: () => state.list, get, create, update, duplicate, setStatus, remove, usedBy, published, validate };
}
export type Animations = ReturnType<typeof createAnimations>;

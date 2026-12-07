/**
 * ノーコード コンテンツ制作（D-060）: 演出素材・レアリティ・管理者作成キャラクター。
 * - 素材ファイルは BlobStore（本番: R2 が有効ならR2、なければDB内の素材テーブル）に置き、DBにはメタデータのみ。
 * - アップロードはサーバーで実ファイル形式（先頭バイト）・容量・画像サイズを検証。SVG/HTML は受け付けない。
 * - 管理者作成キャラは公開時にカタログ（CHARACTERS/COSTUMES）へ合流し、既存のガチャ・所持・対局の仕組みをそのまま使う。
 * - 権限チェックは呼び出し側（admin.ts の staff()）で毎回サーバー検証する。
 */
import type { DB } from './db/index.js';
import { CHARACTERS, COSTUMES, Character, RARITIES, Rarity, WORLDS } from './config/catalog.js';
import { err } from './util.js';

// ---------------- ストレージ ----------------
export interface BlobStore {
  readonly kind: 'db' | 'r2' | 'memory';
  put(key: string, bytes: Uint8Array, mime: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  del(key: string): Promise<void>;
  /** 大容量の分割アップロード（R2 のみ, D-074）。未対応のストレージでは undefined */
  multipart?: {
    create(key: string, mime: string): Promise<string>;
    part(key: string, uploadId: string, n: number, bytes: Uint8Array): Promise<string>;
    complete(key: string, uploadId: string, parts: { n: number; etag: string }[]): Promise<{ size: number; etag: string }>;
    abort(key: string, uploadId: string): Promise<void>;
    /** 先頭 n バイト（形式判定用） */
    head(key: string, n: number): Promise<Uint8Array | null>;
  };
}
/** テスト・ローカル用: メモリ上に保存（分割アップロードも対応） */
export function memoryBlobStore(): BlobStore {
  const m = new Map<string, Uint8Array>();
  const ups = new Map<string, Map<number, Uint8Array>>();
  return {
    kind: 'memory',
    async put(k, b) { m.set(k, b); }, async get(k) { return m.get(k) ?? null; }, async del(k) { m.delete(k); },
    multipart: {
      async create(k) { const id = `u${Math.random().toString(36).slice(2)}`; ups.set(id, new Map()); return id; },
      async part(_k, u, n, b) { const p = ups.get(u); if (!p) throw new Error('no upload'); p.set(n, b); return `e${n}-${b.length}`; },
      async complete(k, u, parts) {
        const p = ups.get(u); if (!p) throw new Error('no upload');
        const chunks = parts.map((x) => { const c = p.get(x.n); if (!c || x.etag !== `e${x.n}-${c.length}`) throw new Error('bad part'); return c; });
        const all = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0)); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
        m.set(k, all); ups.delete(u); return { size: all.length, etag: `m${all.length}` };
      },
      async abort(_k, u) { ups.delete(u); },
      async head(k, n) { return m.get(k)?.slice(0, n) ?? null; },
    },
  };
}
/** 既定: DB の admin_asset_blobs に base64 で保存（R2 未設定時のフォールバック） */
export function dbBlobStore(db: DB): BlobStore {
  return {
    kind: 'db',
    async put(key, bytes) {
      await db.prepare('INSERT INTO admin_asset_blobs (asset_id, data) VALUES (?,?) ON CONFLICT(asset_id) DO UPDATE SET data = excluded.data').run(key, Buffer.from(bytes).toString('base64'));
    },
    async get(key) {
      const r = await db.prepare('SELECT data FROM admin_asset_blobs WHERE asset_id = ?').get(key) as { data: string } | undefined;
      return r ? new Uint8Array(Buffer.from(r.data, 'base64')) : null;
    },
    async del(key) { await db.prepare('DELETE FROM admin_asset_blobs WHERE asset_id = ?').run(key); },
  };
}

// ---------------- 素材の検証 ----------------
export const ASSET_KINDS = ['character', 'background', 'logo', 'effect', 'icon', 'se', 'bgm', 'video', 'other'] as const;
export type AssetKind = typeof ASSET_KINDS[number];
const IMAGE_MAX = 3 * 1024 * 1024;
const MEDIA_MAX = 4 * 1024 * 1024;
/** 動画（ガチャ演出用, D-073） */
const VIDEO_MAX = 8 * 1024 * 1024;
/** 分割アップロード（R2）の動画上限と1分割の大きさ（D-074）。Cloudflare のリクエスト上限 100MB 未満にする */
export const LARGE_VIDEO_MAX = 30 * 1024 ** 3;
export const PART_SIZE = 25 * 1024 ** 2;
const VIDEO_MIMES = ['video/mp4', 'video/webm'];
const MAX_PX = 4096;

/** 先頭バイトから実際の形式を判定（拡張子・クライアント申告の MIME は信用しない） */
export function sniff(b: Uint8Array): string | null {
  const at = (i: number, s: string) => s.split('').every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (b.length < 12) return null;
  if (b[0] === 0x89 && at(1, 'PNG')) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'audio/wav';
  if (at(0, 'OggS')) return 'audio/ogg';
  if (at(0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  if (at(4, 'ftyp')) return at(8, 'M4A') ? 'audio/mp4' : 'video/mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  return null;
}

/** 画像の縦横サイズ（PNG / JPEG / WEBP） */
export function imageSize(b: Uint8Array, mime: string): { w: number; h: number } | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const le16 = (i: number) => b[i] | (b[i + 1] << 8);
  const le24 = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  if (mime === 'image/png') return { w: ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0, h: ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0 };
  if (mime === 'image/jpeg') {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: u16(i + 7), h: u16(i + 5) };
      i += 2 + u16(i + 2);
    }
    return null;
  }
  if (mime === 'image/webp') {
    const t = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (t === 'VP8X') return { w: le24(24) + 1, h: le24(27) + 1 };
    if (t === 'VP8L') { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
    if (t === 'VP8 ') return { w: le16(26) & 0x3fff, h: le16(28) & 0x3fff };
  }
  return null;
}

const newId = (p: string) => p + Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('');
async function sha256hex(b: Uint8Array) {
  const d = await crypto.subtle.digest('SHA-256', b as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, '0')).join('');
}
const cleanTags = (v: unknown) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,、\s]+/) : []).map((t) => String(t).trim()).filter(Boolean).slice(0, 20).map((t) => t.slice(0, 20));
const txt = (v: unknown, name: string, max: number, required = false) => {
  if (v === undefined || v === null || v === '') { if (required) throw err(400, 'invalid', `${name}を入力してください。`); return ''; }
  if (typeof v !== 'string' || v.length > max) throw err(400, 'invalid', `${name}は${max}文字以内で入力してください。`);
  return v.trim();
};

export interface AssetRow { id: string; kind: AssetKind; name: string; mime: string; size: number; width: number | null; height: number | null; tags: string[]; storage: string; created_at: number; updated_at: number; url: string }
const rowOut = (r: any): AssetRow => ({ id: r.id, kind: r.kind, name: r.name, mime: r.mime, size: Number(r.size), width: r.width === null ? null : Number(r.width), height: r.height === null ? null : Number(r.height), tags: JSON.parse(r.tags || '[]'), storage: r.storage, created_at: Number(r.created_at), updated_at: Number(r.updated_at), url: `/api/assets/${r.id}` });
export const assetUrl = (id: string) => `/api/assets/${id}`;

// ---------------- レアリティ ----------------
export interface RarityDef { id: string; label: string; base: Rarity; color: string; frame: string; bgEffect: string; icon: string | null; rate: number; introAnim: string | null; builtin?: boolean; order: number }
const FRAMES = ['plain', 'silver', 'gold', 'prism', 'rainbow', 'dark'];
const BG_EFFECTS = ['none', 'glow', 'sparkle', 'aurora', 'flame', 'galaxy', 'rainbow'];
const DEF_RATE: Record<Rarity, number> = { N: 30, R: 40, SR: 20, SSR: 7.5, UR: 2, LR: 0.5 };
const DEF_COLOR: Record<Rarity, string> = { N: '#9aa0aa', R: '#4cc36a', SR: '#4a90ff', SSR: '#b06bff', UR: '#f1c232', LR: '#ffffff' };
export const DEFAULT_RARITIES: RarityDef[] = [
  ...RARITIES.map((r, i) => ({ id: r, label: r, base: r, color: DEF_COLOR[r], frame: ['plain', 'silver', 'silver', 'gold', 'prism', 'rainbow'][i], bgEffect: ['none', 'glow', 'glow', 'sparkle', 'aurora', 'rainbow'][i], icon: null, rate: DEF_RATE[r], introAnim: null, builtin: true, order: i })),
  { id: 'MR', label: 'MR', base: 'LR', color: '#ff4ad8', frame: 'rainbow', bgEffect: 'galaxy', icon: null, rate: 0, introAnim: null, builtin: true, order: 6 },
  { id: 'EX', label: 'EX', base: 'UR', color: '#ff6a2a', frame: 'dark', bgEffect: 'flame', icon: null, rate: 0, introAnim: null, builtin: true, order: 7 },
  { id: 'SP', label: 'SP', base: 'SSR', color: '#3ae0c0', frame: 'prism', bgEffect: 'aurora', icon: null, rate: 0, introAnim: null, builtin: true, order: 8 },
];
const HEX = /^#[0-9a-fA-F]{3,8}$/;
export function validateRarities(list: unknown): RarityDef[] {
  if (!Array.isArray(list) || list.length > 40) throw err(400, 'invalid', 'レアリティ一覧が不正です。');
  const ids = new Set<string>();
  const out = list.map((x: any, i) => {
    const id = String(x?.id ?? '');
    if (!/^[A-Z0-9_]{1,8}$/.test(id)) throw err(400, 'invalid', `レアリティIDは半角英大文字・数字8文字以内です: ${id}`);
    if (ids.has(id)) throw err(400, 'invalid', `レアリティIDが重複しています: ${id}`);
    ids.add(id);
    if (!RARITIES.includes(x.base)) throw err(400, 'invalid', `${id}: 基準レアリティ（排出・天井・重複ポイントの計算に使用）が不正です。`);
    if (!HEX.test(x.color)) throw err(400, 'invalid', `${id}: 表示色が不正です。`);
    if (!FRAMES.includes(x.frame) || !BG_EFFECTS.includes(x.bgEffect)) throw err(400, 'invalid', `${id}: 枠・背景エフェクトが不正です。`);
    const rate = Number(x.rate);
    if (!(rate >= 0 && rate <= 100)) throw err(400, 'invalid', `${id}: 初期排出確率は0〜100%です。`);
    return { id, label: txt(x.label, 'レアリティ名', 12, true), base: x.base, color: x.color, frame: x.frame, bgEffect: x.bgEffect, icon: typeof x.icon === 'string' && /^a_[0-9a-f]{24}$/.test(x.icon) ? x.icon : null, rate, introAnim: typeof x.introAnim === 'string' && /^an_[0-9a-f]{16}$/.test(x.introAnim) ? x.introAnim : null, builtin: DEFAULT_RARITIES.some((d) => d.id === id) || undefined, order: i } as RarityDef;
  });
  for (const d of DEFAULT_RARITIES) if (!ids.has(d.id)) throw err(400, 'invalid', `初期レアリティ ${d.id} は削除できません（非表示にする場合は使わないでください）。`);
  return out;
}

// ---------------- 管理者作成キャラクター ----------------
export type CharStatus = 'draft' | 'published' | 'hidden';
export interface CharImages { art: string | null; thumb: string | null; stand: string | null; bg: string | null; voice: string | null; logo: string | null; effect: string | null }
export interface CharFx { introAnim: string | null; effect: string | null; showMs: number; pos: 'center' | 'left' | 'right'; scale: number; order: number }
export interface CustomCharData { name: string; description: string; profile: string; world: string; faction: string; attribute: string; tags: string[]; rarity: string; birthday: string; images: CharImages; fx: CharFx; inStandard: boolean }
export interface CustomCharRow extends CustomCharData { id: string; status: CharStatus; version: number; created_at: number; updated_at: number; created_by: number | null }
export type CatalogChar = Character & { custom?: true; art?: string; face?: string; rarityId?: string; rarityLabel?: string; rarityColor?: string; description?: string; faction?: string; tags?: string[]; fx?: CharFx; bg?: string; logo?: string };

const IMG_KEYS: (keyof CharImages)[] = ['art', 'thumb', 'stand', 'bg', 'voice', 'logo', 'effect'];

export function createContent(db: DB, blobs: BlobStore = dbBlobStore(db)) {
  // 既存の DB 保存素材は R2 導入後も DB から読む（storage 列で振り分け）
  const dbStore = blobs.kind === 'db' ? blobs : dbBlobStore(db);
  const storeOf = (storage: string) => (storage === 'db' ? dbStore : blobs);
  const state = { rarities: DEFAULT_RARITIES.map((r) => ({ ...r })), chars: [] as CustomCharRow[], loaded: null as Promise<void> | null };

  async function readConfig<T>(key: string): Promise<T | null> {
    const r = await db.prepare('SELECT value FROM game_config WHERE key = ?').get(key) as { value: string } | undefined;
    return r ? JSON.parse(r.value) as T : null;
  }
  const rarityOf = (id: string) => state.rarities.find((r) => r.id === id);
  /** 他モジュール（アニメーション等）の素材使用箇所 */
  const usageHooks: ((assetId: string) => { type: string; id: string; name: string }[])[] = [];

  /** 公開・非公開のキャラをカタログへ合流（下書き・削除済みは含めない） */
  function applyCatalog() {
    for (let i = CHARACTERS.length - 1; i >= 0; i--) if ((CHARACTERS[i] as CatalogChar).custom) CHARACTERS.splice(i, 1);
    for (let i = COSTUMES.length - 1; i >= 0; i--) if ((COSTUMES[i] as any).custom) COSTUMES.splice(i, 1);
    const list = state.chars.filter((c) => c.status !== 'draft').sort((a, b) => a.fx.order - b.fx.order);
    for (const c of list) {
      const rd = rarityOf(c.rarity) ?? rarityOf('N')!;
      const ch: CatalogChar = {
        id: c.id, name: c.name, rarity: rd.base, world: c.world, attribute: c.attribute, profile: c.profile, birthday: c.birthday,
        acquisition: c.status === 'published' && c.inStandard ? 'gacha' : 'event', releaseStatus: c.status === 'published' ? 'released' : 'hidden',
        custom: true, rarityId: rd.id, rarityLabel: rd.label, rarityColor: rd.color, description: c.description, faction: c.faction, tags: c.tags, fx: c.fx,
        ...(c.images.art || c.images.stand ? { art: assetUrl((c.images.stand ?? c.images.art)!) } : {}),
        ...(c.images.thumb || c.images.art ? { face: assetUrl((c.images.thumb ?? c.images.art)!) } : {}),
        ...(c.images.bg ? { bg: assetUrl(c.images.bg) } : {}), ...(c.images.logo ? { logo: assetUrl(c.images.logo) } : {}),
      };
      CHARACTERS.push(ch);
      COSTUMES.push({ id: `${c.id}_default`, characterId: c.id, name: '通常衣装', rarity: rd.base, category: '通常', acquisition: 'default', custom: true } as any);
    }
  }

  function ensure(): Promise<void> {
    state.loaded ??= (async () => {
      try { const r = await readConfig<RarityDef[]>('rarities'); if (r) state.rarities = validateRarities(r); } catch (e) { console.error('rarities load failed', (e as Error).message); }
      try {
        const rows = await db.prepare('SELECT * FROM admin_characters WHERE deleted_at IS NULL ORDER BY created_at').all() as any[];
        state.chars = rows.map((r) => ({ ...JSON.parse(r.data), id: r.id, status: r.status, version: Number(r.version), created_at: Number(r.created_at), updated_at: Number(r.updated_at), created_by: r.created_by === null ? null : Number(r.created_by) }));
        applyCatalog();
      } catch (e) { console.error('characters load failed', (e as Error).message); }
    })();
    state.loaded.catch(() => { state.loaded = null; });
    return state.loaded;
  }

  // ---- 素材 ----
  async function upload(actor: number, body: Record<string, unknown>) {
    const kind = body.kind as AssetKind;
    if (!ASSET_KINDS.includes(kind)) throw err(400, 'invalid', '素材の種類が不正です。');
    const name = txt(body.name, '素材名', 60, true);
    if (typeof body.data !== 'string' || !body.data) throw err(400, 'invalid', 'ファイルを選択してください。');
    const b64 = body.data.replace(/^data:[^,]*,/, '');
    if (!/^[A-Za-z0-9+/=\s]+$/.test(b64)) throw err(400, 'invalid', 'ファイルデータが不正です。');
    const bytes = new Uint8Array(Buffer.from(b64, 'base64'));
    const mime = sniff(bytes);
    if (!mime) throw err(400, 'bad_type', '対応していない形式です（画像: PNG/JPEG/WEBP、音声: MP3/OGG/WAV/M4A、動画: MP4/WEBM）。');
    const isImg = mime.startsWith('image/');
    const want = kind === 'se' || kind === 'bgm' ? 'audio/' : kind === 'video' ? 'video/' : kind === 'other' ? '' : 'image/';
    if (want && !mime.startsWith(want)) throw err(400, 'bad_type', `この種類（${kind}）には ${want === 'image/' ? '画像' : want === 'audio/' ? '音声' : '動画'} ファイルを指定してください。`);
    const isVideo = mime.startsWith('video/');
    if (bytes.length > (isImg ? IMAGE_MAX : isVideo ? VIDEO_MAX : MEDIA_MAX)) throw err(413, 'too_large', `ファイルが大きすぎます（${isImg ? '画像3MB' : isVideo ? '動画8MB' : '音声4MB'}まで）。`);
    let w: number | null = null; let h: number | null = null;
    if (isImg) {
      const s = imageSize(bytes, mime);
      if (!s || !s.w || !s.h) throw err(400, 'bad_type', '画像を読み込めませんでした。');
      if (s.w > MAX_PX || s.h > MAX_PX) throw err(400, 'too_large', `画像は縦横${MAX_PX}px以内にしてください。`);
      w = s.w; h = s.h;
    }
    const id = newId('a_');
    const now = Date.now();
    await blobs.put(id, bytes, mime);
    await db.prepare('INSERT INTO admin_assets (id, kind, name, mime, size, width, height, sha256, tags, storage, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, kind, name, mime, bytes.length, w, h, await sha256hex(bytes), JSON.stringify(cleanTags(body.tags)), blobs.kind, actor, now, now);
    return getAsset(id);
  }
  async function getAsset(id: string) {
    const r = await db.prepare('SELECT * FROM admin_assets WHERE id = ? AND deleted_at IS NULL').get(id);
    if (!r) throw err(404, 'not_found', '素材が見つかりません。');
    return rowOut(r);
  }
  async function listAssets(q: string, kind: string) {
    const rows = await db.prepare('SELECT * FROM admin_assets WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 1000').all() as any[];
    const s = q.trim().toLowerCase();
    return rows.map(rowOut).filter((a) => (!kind || a.kind === kind) && (!s || a.name.toLowerCase().includes(s) || a.tags.some((t) => t.toLowerCase().includes(s)) || a.id === s));
  }
  async function updateAsset(id: string, body: Record<string, unknown>) {
    const a = await getAsset(id);
    const kind = body.kind === undefined ? a.kind : body.kind as AssetKind;
    if (!ASSET_KINDS.includes(kind)) throw err(400, 'invalid', '素材の種類が不正です。');
    await db.prepare('UPDATE admin_assets SET name = ?, tags = ?, kind = ?, updated_at = ? WHERE id = ?')
      .run(body.name === undefined ? a.name : txt(body.name, '素材名', 60, true), JSON.stringify(body.tags === undefined ? a.tags : cleanTags(body.tags)), kind, Date.now(), id);
    return getAsset(id);
  }
  /** 使用箇所（キャラ・レアリティ・設定値） */
  async function usage(id: string) {
    const out: { type: string; id: string; name: string }[] = [];
    for (const c of state.chars) if (JSON.stringify(c).includes(id)) out.push({ type: 'character', id: c.id, name: c.name });
    for (const r of state.rarities) if (r.icon === id) out.push({ type: 'rarity', id: r.id, name: r.label });
    const cfg = await db.prepare('SELECT key FROM game_config WHERE value LIKE ?').all(`%${id}%`) as { key: string }[];
    for (const k of cfg) if (k.key !== 'rarities') out.push({ type: 'config', id: k.key, name: k.key });
    for (const f of usageHooks) out.push(...f(id));
    return out;
  }
  async function deleteAsset(id: string) {
    await getAsset(id);
    const u = await usage(id);
    if (u.length) throw err(409, 'in_use', `使用中のため削除できません（${u.map((x) => x.name).join('、')}）。`);
    const st = (await db.prepare('SELECT storage FROM admin_assets WHERE id = ?').get(id) as { storage: string }).storage;
    await db.prepare('UPDATE admin_assets SET deleted_at = ? WHERE id = ?').run(Date.now(), id);
    await storeOf(st).del(id);
  }

  // ---- 大容量動画の分割アップロード（D-074） ----
  async function startUpload(actor: number, body: Record<string, unknown>) {
    const mp = blobs.multipart;
    if (!mp) throw err(400, 'unsupported', `大容量アップロードにはファイル保存先（R2）の設定が必要です。現在は動画${VIDEO_MAX / 1048576}MBまでです。`);
    if (body.kind !== 'video') throw err(400, 'invalid', '分割アップロードは動画のみです。');
    const mime = String(body.mime ?? '');
    if (!VIDEO_MIMES.includes(mime)) throw err(400, 'bad_type', '動画は MP4 / WEBM にしてください。');
    const size = Number(body.size);
    if (!Number.isInteger(size) || size < 1) throw err(400, 'invalid', 'ファイルサイズが不正です。');
    if (size > LARGE_VIDEO_MAX) throw err(413, 'too_large', `動画は${LARGE_VIDEO_MAX / 1024 ** 3}GBまでです。`);
    const name = txt(body.name, '素材名', 60, true);
    // 放置された古いアップロード（7日超）を片付ける
    for (const o of await db.prepare('SELECT id, upload_id FROM admin_asset_uploads WHERE created_at < ?').all(Date.now() - 7 * 86400_000) as { id: string; upload_id: string }[]) {
      await mp.abort(o.id, o.upload_id).catch(() => {});
      await db.prepare('DELETE FROM admin_asset_uploads WHERE id = ?').run(o.id);
    }
    const id = newId('a_');
    const uploadId = await mp.create(id, mime);
    await db.prepare('INSERT INTO admin_asset_uploads (id, upload_id, kind, name, mime, size, part_size, tags, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id, uploadId, 'video', name, mime, size, PART_SIZE, JSON.stringify(cleanTags(body.tags)), actor, Date.now());
    return { id, partSize: PART_SIZE, parts: Math.ceil(size / PART_SIZE) };
  }
  async function uploadRow(id: string) {
    if (!/^a_[0-9a-f]{24}$/.test(id)) throw err(404, 'not_found', 'アップロードが見つかりません。');
    const u = await db.prepare('SELECT * FROM admin_asset_uploads WHERE id = ?').get(id) as any;
    if (!u) throw err(404, 'not_found', 'アップロードが見つかりません（期限切れの可能性があります）。');
    return { ...u, size: Number(u.size), part_size: Number(u.part_size) };
  }
  async function uploadPart(id: string, n: number, bytes: Uint8Array) {
    const u = await uploadRow(id);
    const total = Math.ceil(u.size / u.part_size);
    if (!Number.isInteger(n) || n < 1 || n > total) throw err(400, 'invalid', '分割番号が不正です。');
    const want = n < total ? u.part_size : u.size - u.part_size * (total - 1);
    if (bytes.length !== want) throw err(400, 'invalid', `分割${n}の大きさが不正です（${bytes.length} / ${want}）。`);
    return { n, etag: await blobs.multipart!.part(id, u.upload_id, n, bytes) };
  }
  async function completeUpload(actor: number, id: string, body: Record<string, unknown>) {
    const u = await uploadRow(id);
    const mp = blobs.multipart!;
    const total = Math.ceil(u.size / u.part_size);
    const parts = (Array.isArray(body.parts) ? body.parts : []).map((p: any) => ({ n: Number(p?.n), etag: String(p?.etag ?? '') })).sort((a, b) => a.n - b.n);
    if (parts.length !== total || parts.some((p, i) => p.n !== i + 1 || !p.etag || p.etag.length > 1000)) throw err(400, 'invalid', 'アップロードされていない分割があります。');
    const done = await mp.complete(id, u.upload_id, parts);
    await db.prepare('DELETE FROM admin_asset_uploads WHERE id = ?').run(id);
    const head = await mp.head(id, 64);
    const mime = head ? sniff(head) : null;
    if (done.size !== u.size || !mime || !mime.startsWith('video/')) {
      await blobs.del(id).catch(() => {});
      throw err(400, 'bad_type', done.size !== u.size ? 'ファイルサイズが一致しません。もう一度アップロードしてください。' : '動画ファイル（MP4/WEBM）ではありません。');
    }
    const now = Date.now();
    await db.prepare('INSERT INTO admin_assets (id, kind, name, mime, size, width, height, sha256, tags, storage, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, u.kind, u.name, mime, done.size, null, null, `etag:${done.etag}`.slice(0, 120), u.tags, blobs.kind, actor, now, now);
    return getAsset(id);
  }
  async function abortUpload(id: string) {
    const u = await uploadRow(id);
    await blobs.multipart?.abort(id, u.upload_id).catch(() => {});
    await db.prepare('DELETE FROM admin_asset_uploads WHERE id = ?').run(id);
  }
  /** 公開配信（ID は推測不可能な乱数。削除済みは 404） */
  async function serve(id: string, range?: string | null): Promise<Response> {
    if (!/^a_[0-9a-f]{24}$/.test(id)) return new Response('not found', { status: 404 });
    const r = await db.prepare('SELECT mime, sha256, storage, size FROM admin_assets WHERE id = ? AND deleted_at IS NULL').get(id) as { mime: string; sha256: string; storage: string; size: number } | undefined;
    // 大容量（R2）はエッジの Worker が R2 から直接配信する。ここで全体を読み込まない
    if (r && Number(r.size) > 64 * 1048576) return new Response('served at edge', { status: 404 });
    const bytes = r ? await storeOf(r.storage).get(id) : null;
    if (!r || !bytes) return new Response('not found', { status: 404 });
    const headers: Record<string, string> = { 'content-type': r.mime, 'cache-control': 'public, max-age=31536000, immutable', etag: `"${r.sha256}"`, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'accept-ranges': 'bytes' };
    // 部分取得（iPad/iPhone の Safari は動画再生に Range 対応が必須, D-073）
    const m = range?.match(/^bytes=(\d*)-(\d*)$/);
    if (range && m && (m[1] || m[2])) {
      const size = bytes.length;
      const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
      const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' } });
      return new Response(bytes.slice(start, end + 1) as unknown as BodyInit, { status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1) } });
    }
    return new Response(bytes as unknown as BodyInit, { headers });
  }

  // ---- キャラクター ----
  async function assetIdOk(v: unknown, name: string, audio = false): Promise<string | null> {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v !== 'string' || !/^a_[0-9a-f]{24}$/.test(v)) throw err(400, 'invalid', `${name}の素材が不正です。`);
    const a = await getAsset(v);
    if (audio ? !a.mime.startsWith('audio/') : !a.mime.startsWith('image/')) throw err(400, 'invalid', `${name}には${audio ? '音声' : '画像'}素材を指定してください。`);
    return v;
  }
  async function validateChar(x: Record<string, unknown>): Promise<CustomCharData> {
    const img = (x.images ?? {}) as Record<string, unknown>;
    const fx = (x.fx ?? {}) as Record<string, unknown>;
    const rarity = String(x.rarity ?? 'N');
    if (!rarityOf(rarity)) throw err(400, 'invalid', 'レアリティが不正です。');
    const world = txt(x.world, '所属世界', 20) || 'その他';
    const images = {} as CharImages;
    for (const k of IMG_KEYS) images[k] = await assetIdOk(img[k], { art: 'キャラクター画像', thumb: 'サムネイル', stand: '立ち絵', bg: '背景', voice: 'ボイス', logo: 'ロゴ', effect: 'エフェクト' }[k], k === 'voice');
    const num = (v: unknown, d: number, min: number, max: number, name: string) => { if (v === undefined || v === null || v === '') return d; const n = Number(v); if (!(n >= min && n <= max)) throw err(400, 'invalid', `${name}は${min}〜${max}で指定してください。`); return n; };
    const pos = fx.pos === 'left' || fx.pos === 'right' ? fx.pos : 'center';
    return {
      name: txt(x.name, 'キャラクター名', 30, true), description: txt(x.description, '説明', 300), profile: txt(x.profile, 'プロフィール', 1000),
      world: WORLDS.includes(world) ? world : world, faction: txt(x.faction, '勢力', 30), attribute: txt(x.attribute, '属性', 10) || '無', tags: cleanTags(x.tags),
      rarity, birthday: txt(x.birthday, '誕生日', 10), images, inStandard: x.inStandard === true,
      fx: { introAnim: typeof fx.introAnim === 'string' && /^an_[0-9a-f]{16}$/.test(fx.introAnim) ? fx.introAnim : null, effect: typeof fx.effect === 'string' && /^an_[0-9a-f]{16}$/.test(fx.effect) ? fx.effect : null, showMs: num(fx.showMs, 3000, 500, 15000, '表示時間(ms)'), pos, scale: num(fx.scale, 1, 0.3, 3, '表示サイズ'), order: num(fx.order, 100, 0, 100000, '表示順') },
    };
  }
  const charOf = (id: string) => { const c = state.chars.find((x) => x.id === id); if (!c) throw err(404, 'not_found', 'キャラクターが見つかりません。'); return c; };
  async function persist(c: CustomCharRow, actor: number) {
    const { id, status, version, created_at, created_by, updated_at: _u, ...data } = c;
    await db.prepare('INSERT INTO admin_characters (id, data, status, version, created_by, created_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, status = excluded.status, version = excluded.version, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
      .run(id, JSON.stringify(data), status, version, created_by, created_at, c.updated_at, actor);
  }
  async function createChar(actor: number, body: Record<string, unknown>) {
    if (state.chars.length >= 1000) throw err(400, 'limit', 'キャラクター数の上限です。');
    const data = await validateChar(body);
    const now = Date.now();
    const c: CustomCharRow = { ...data, id: newId('u_').slice(0, 14), status: 'draft', version: 1, created_at: now, updated_at: now, created_by: actor };
    await persist(c, actor);
    state.chars.push(c);
    return c;
  }
  async function updateChar(actor: number, id: string, body: Record<string, unknown>) {
    const c = charOf(id);
    if (body.version !== undefined && Number(body.version) !== c.version) throw err(409, 'conflict', '他の管理者が先に更新しました。再読み込みしてください。');
    const before = { ...c };
    Object.assign(c, await validateChar(body), { version: c.version + 1, updated_at: Date.now() });
    await persist(c, actor);
    applyCatalog();
    return { before, after: c };
  }
  async function duplicateChar(actor: number, id: string) {
    const c = charOf(id);
    const { id: _i, status: _s, version: _v, created_at: _c, updated_at: _u, created_by: _b, ...data } = c;
    return createChar(actor, { ...data, name: `${c.name.slice(0, 26)}（複製）` } as any);
  }
  async function setStatus(actor: number, id: string, status: CharStatus) {
    if (!['draft', 'published', 'hidden'].includes(status)) throw err(400, 'invalid', '公開状態が不正です。');
    const c = charOf(id);
    if (status === 'published' && !(c.images.art || c.images.stand)) throw err(400, 'invalid', '公開するにはキャラクター画像（または立ち絵）が必要です。');
    if (status === 'draft' && c.status !== 'draft' && await ownedCount(id) > 0) throw err(409, 'owned', '所持しているプレイヤーがいるため下書きに戻せません（非公開にしてください）。');
    const before = c.status;
    Object.assign(c, { status, version: c.version + 1, updated_at: Date.now() });
    await persist(c, actor);
    applyCatalog();
    return { before, after: status, char: c };
  }
  async function ownedCount(id: string) {
    const r = await db.prepare("SELECT COUNT(*) AS n FROM inventory WHERE item_type = 'character' AND item_id = ?").get(id) as { n: number };
    return Number(r.n);
  }
  async function deleteChar(actor: number, id: string) {
    const c = charOf(id);
    if (await ownedCount(id) > 0) throw err(409, 'owned', '所持しているプレイヤーがいるため削除できません（非公開にしてください）。');
    await db.prepare('UPDATE admin_characters SET deleted_at = ?, updated_by = ? WHERE id = ?').run(Date.now(), actor, id);
    state.chars = state.chars.filter((x) => x.id !== id);
    applyCatalog();
    return c;
  }
  async function saveRarities(actor: number, list: unknown) {
    const v = validateRarities(list);
    for (const r of v) if (r.icon) await assetIdOk(r.icon, `${r.id} のアイコン`);
    const before = state.rarities;
    await db.prepare('INSERT INTO game_config (key, value, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
      .run('rarities', JSON.stringify(v), Date.now(), actor);
    state.rarities = v;
    applyCatalog();
    return { before, after: v };
  }
  /** 使用中のレアリティは削除不可 */
  function checkRarityRemoval(next: { id: string }[]) {
    const ids = new Set(next.map((r) => r.id));
    const used = state.chars.find((c) => !ids.has(c.rarity));
    if (used) throw err(409, 'in_use', `レアリティ ${used.rarity} は「${used.name}」で使用中のため削除できません。`);
  }

  return {
    ensure, blobs, usageHooks, startUpload, uploadPart, completeUpload, abortUpload,
    rarities: () => state.rarities, chars: () => state.chars, ownedCount,
    upload, listAssets, getAsset, updateAsset, deleteAsset, usage, serve,
    createChar, updateChar, duplicateChar, setStatus, deleteChar, charOf,
    saveRarities: async (actor: number, list: unknown) => { checkRarityRemoval(validateRarities(list)); return saveRarities(actor, list); },
    /** テスト用 */
    reset: () => { state.chars = []; state.rarities = DEFAULT_RARITIES.map((r) => ({ ...r })); state.loaded = null; applyCatalog(); },
  };
}
export type Content = ReturnType<typeof createContent>;

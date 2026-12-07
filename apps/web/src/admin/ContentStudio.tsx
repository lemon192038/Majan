import { useEffect, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { showToast, token } from '../api';
import { A, Panel, confirmOp } from './AdminConsole';

/**
 * ノーコード コンテンツ制作（D-060）: 演出素材管理・キャラクター管理・レアリティ設定。
 * 表示の出し分けは利便性のためだけで、権限・ファイル検証はすべてサーバーで行う。
 */
const KINDS: [string, string][] = [['character', 'キャラクター画像'], ['background', '背景'], ['logo', 'ロゴ'], ['effect', 'エフェクト'], ['icon', 'アイコン'], ['se', '効果音'], ['bgm', 'BGM'], ['video', '動画'], ['other', 'その他']];
const KIND_JA = Object.fromEntries(KINDS) as Record<string, string>;
const ACCEPT: Record<string, string> = { se: 'audio/*', bgm: 'audio/*', video: 'video/mp4,video/webm,video/quicktime', other: 'image/*,audio/*,video/*' };
const isAudio = (k: string) => k === 'se' || k === 'bgm';
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.ceil(n / 1024)}KB`);
const STATUS_JA: Record<string, string> = { draft: '下書き', published: '公開中', hidden: '非公開' };
const POS_JA: [string, string][] = [['center', '中央'], ['left', '左'], ['right', '右']];
const FRAMES = ['plain', 'silver', 'gold', 'prism', 'rainbow', 'dark'];
const BG_FX = ['none', 'glow', 'sparkle', 'aurora', 'flame', 'galaxy', 'rainbow'];
const BASES = ['N', 'R', 'SR', 'SSR', 'UR', 'LR'];
const assetSrc = (id: string | null | undefined) => (id ? `/api/assets/${id}` : '');

// ---------------- アップロード（画像は端末側で最適化してから送信） ----------------
const readDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
async function optimizeImage(file: File): Promise<Blob> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const max = 2048;
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  if (k === 1 && file.size <= 1.5 * 1048576) return file; // 十分小さければそのまま
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height);
  const enc = (t: string, q?: number) => new Promise<Blob | null>((r) => cv.toBlob(r, t, q));
  // WEBP 非対応の端末（古い Safari）は PNG（透過維持）/ JPEG にフォールバック
  const webp = await enc('image/webp', 0.9);
  if (webp && webp.type === 'image/webp') return webp;
  return (file.type === 'image/jpeg' ? await enc('image/jpeg', 0.9) : await enc('image/png')) ?? file;
}
/** 大容量動画アップロードの可否と上限（GET /api/admin/assets が返す。R2 未設定なら null, D-074） */
let largeUpload: { max: number; partSize: number } | null = null;
export const noteStorage = (r: any) => { largeUpload = r?.largeUpload ?? null; };
/** アップロード進捗（%）。null=アップロードしていない */
export const upProgress = signal<{ name: string; pct: number } | null>(null);
const SMALL_VIDEO = 8 * 1048576;
// MOV(iPad) も中身は ISO BMFF なので MP4 として扱う（サーバーで先頭バイトを再判定）
const videoMime = (f: File) => (f.type === 'video/webm' || /\.webm$/i.test(f.name) ? 'video/webm' : 'video/mp4');
const gb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(n >= 10 * 1024 ** 3 ? 0 : 1)}GB` : `${Math.round(n / 1048576)}MB`);

/** 大容量動画: 25MB ごとに分割して送信（各分割は3回まで再試行）。失敗・中断時はサーバー側のアップロードを破棄 */
async function uploadLarge(file: File, name: string, tags: string): Promise<any | null> {
  if (!largeUpload) { showToast(`「${file.name}」は大きすぎます。大容量動画（最大30GB）にはファイル保存先（R2）の設定が必要です。現在は動画8MBまでです`); return null; }
  if (file.size > largeUpload.max) { showToast(`「${file.name}」は大きすぎます（動画は${gb(largeUpload.max)}まで）`); return null; }
  const s = await A('/api/admin/assets/uploads', { kind: 'video', name, tags, mime: videoMime(file), size: file.size });
  if (!s) return null;
  const parts: { n: number; etag: string }[] = [];
  const put = async (n: number, b: Blob) => {
    const r = await fetch(`/api/admin/assets/uploads/${s.id}/parts/${n}`, { method: 'PUT', headers: { authorization: `Bearer ${token.value}`, 'content-type': 'application/octet-stream' }, body: b });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error(j?.error?.message ?? `HTTP ${r.status}`), { fatal: r.status >= 400 && r.status < 500 && r.status !== 429 });
    return j as { n: number; etag: string };
  };
  try {
    upProgress.value = { name: file.name, pct: 0 };
    for (let n = 1; n <= s.parts; n++) {
      const b = file.slice((n - 1) * s.partSize, Math.min(file.size, n * s.partSize));
      let last: any = null;
      for (let k = 0; k < 3; k++) {
        try { parts.push(await put(n, b)); last = null; break; } catch (e) { last = e; if ((e as any).fatal) break; await new Promise((r) => setTimeout(r, 1500 * (k + 1))); }
      }
      if (last) throw last;
      upProgress.value = { name: file.name, pct: Math.floor((n / s.parts) * 100) };
    }
    return await A(`/api/admin/assets/uploads/${s.id}/complete`, { parts });
  } catch (e) {
    void A(`/api/admin/assets/uploads/${s.id}`, undefined, 'DELETE');
    showToast(`「${file.name}」のアップロードに失敗しました（${(e as Error).message}）。通信の安定した環境で、画面を閉じずに再度お試しください`);
    return null;
  } finally { upProgress.value = null; }
}
export const progressText = (busy: boolean, idle: string) => (upProgress.value ? `アップロード中… ${upProgress.value.pct}%（${upProgress.value.name}）` : busy ? 'アップロード中…' : idle);

export async function uploadAsset(file: File, kind: string, name?: string, tags = ''): Promise<any | null> {
  const nm = (name || file.name.replace(/\.[^.]+$/, '')).slice(0, 60);
  if (kind === 'video' && file.size > SMALL_VIDEO) return uploadLarge(file, nm, tags);
  const blob = kind === 'se' || kind === 'bgm' || kind === 'video' ? file : await optimizeImage(file);
  if (blob.size > (blob.type.startsWith('image/') ? 3 : kind === 'video' ? 8 : 4) * 1048576) { showToast(`「${file.name}」は大きすぎます（画像3MB・音声4MB・動画は${largeUpload ? gb(largeUpload.max) : '8MB'}まで。大きな動画は素材の種類を「動画」にしてください）`); return null; }
  return A('/api/admin/assets', { kind, name: (name || file.name.replace(/\.[^.]+$/, '')).slice(0, 60), tags, data: await readDataUrl(blob) });
}

function AssetThumb(p: { a: any; size?: number }) {
  const s = p.size ?? 96;
  if (p.a.mime.startsWith('image/')) return <img class="cs-thumb" src={p.a.url} alt={p.a.name} loading="lazy" style={{ width: `${s}px`, height: `${s}px` }} />;
  if (p.a.mime.startsWith('audio/')) return <div class="cs-thumb cs-media" style={{ width: `${s}px`, height: `${s}px` }}>🔊</div>;
  return <div class="cs-thumb cs-media" style={{ width: `${s}px`, height: `${s}px` }}>🎞</div>;
}

// ---------------- 演出素材管理 ----------------
export function AssetsAdmin() {
  const [items, setItems] = useState<any[] | null>(null);
  const [storage, setStorage] = useState('');
  const [q, setQ] = useState(''); const [kind, setKind] = useState('');
  const [upKind, setUpKind] = useState('character'); const [tags, setTags] = useState('');
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<any | null>(null);
  const load = () => void A(`/api/admin/assets?q=${encodeURIComponent(q)}&kind=${kind}`).then((r) => { if (r) { noteStorage(r); setItems(r.items); setStorage(r.storage); } });
  useEffect(load, [kind]);
  const onFiles = async (fs: FileList | null) => {
    if (!fs?.length) return;
    setBusy(true);
    let n = 0;
    for (const f of Array.from(fs)) if (await uploadAsset(f, upKind, undefined, tags)) n++;
    setBusy(false);
    if (n) showToast(`${n}件アップロードしました`);
    load();
  };
  return (
    <>
      <Panel title="素材をアップロード" right={<span class="adm-muted">保存先: {storage === 'r2' ? 'オブジェクトストレージ(R2)' : storage === 'db' ? 'データベース（R2未設定）' : '-'}</span>}>
        <div class="adm-form">
          <label>種類<select value={upKind} onChange={(e) => setUpKind((e.target as HTMLSelectElement).value)}>{KINDS.map(([k, l]) => <option value={k}>{l}</option>)}</select></label>
          <label>タグ（カンマ区切り）<input value={tags} onInput={(e) => setTags((e.target as HTMLInputElement).value)} placeholder="例: 春イベント, ロゴ" /></label>
          <label class="cs-drop full">{progressText(busy, `ファイルを選択（複数可）。画像は2048px・WEBPへ自動で最適化します。動画は${largeUpload ? `${gb(largeUpload.max)}まで（大きい動画は分割して送信）` : '8MBまで'}`)}
            <input type="file" multiple accept={ACCEPT[upKind] ?? 'image/png,image/jpeg,image/webp'} disabled={busy} onChange={(e) => { const t = e.target as HTMLInputElement; void onFiles(t.files).then(() => { t.value = ''; }); }} />
          </label>
        </div>
        <p class="adm-muted">対応形式: 画像 PNG/JPEG/WEBP（3MB・4096px以内）、音声 MP3/OGG/WAV/M4A（4MB以内）、動画 MP4/WEBM/MOV（{largeUpload ? `${gb(largeUpload.max)}以内・ガチャ演出のみ` : "8MB以内。30GBまでにはR2の設定が必要"}）。SVG・HTMLは安全のため受け付けません。</p>
      </Panel>
      <Panel title={`素材一覧（${items?.length ?? 0}件）`} right={<div class="adm-row">
        <select value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value)}><option value="">すべて</option>{KINDS.map(([k, l]) => <option value={k}>{l}</option>)}</select>
        <input value={q} placeholder="名前・タグで検索" onInput={(e) => setQ((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.key === 'Enter' && load()} /><button class="adm-btn sm" onClick={load}>検索</button></div>}>
        {!items ? <p>読み込み中…</p> : !items.length ? <p class="adm-muted">素材がありません。</p> : (
          <div class="cs-assets">{items.map((a) => (
            <button class={`cs-asset ${sel?.id === a.id ? 'on' : ''}`} onClick={() => setSel(a)}>
              <AssetThumb a={a} /><b>{a.name}</b><span class="adm-muted">{KIND_JA[a.kind]}・{kb(a.size)}{a.width ? `・${a.width}×${a.height}` : ''}</span>
            </button>))}</div>)}
      </Panel>
      {sel && <AssetDetail a={sel} onClose={() => setSel(null)} onChanged={() => { setSel(null); load(); }} />}
    </>
  );
}

function AssetDetail(p: { a: any; onClose: () => void; onChanged: () => void }) {
  const [name, setName] = useState(p.a.name); const [tags, setTags] = useState(p.a.tags.join(', ')); const [kind, setKind] = useState(p.a.kind);
  const [usage, setUsage] = useState<any[] | null>(null);
  useEffect(() => { void A(`/api/admin/assets/${p.a.id}/usage`).then((r) => r && setUsage(r.usage)); }, [p.a.id]);
  return (
    <div class="adm-modal" onClick={p.onClose}><div class="adm-dialog cs-wide" onClick={(e) => e.stopPropagation()}>
      <h3>素材の詳細</h3>
      <div class="cs-detail">
        <div class="cs-preview">{p.a.mime.startsWith('image/') ? <img src={p.a.url} alt="" /> : p.a.mime.startsWith('audio/') ? <audio controls src={p.a.url} /> : <video controls src={p.a.url} playsInline />}</div>
        <div class="adm-form">
          <label>名前<input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
          <label>種類<select value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value)}>{KINDS.map(([k, l]) => <option value={k}>{l}</option>)}</select></label>
          <label class="full">タグ<input value={tags} onInput={(e) => setTags((e.target as HTMLInputElement).value)} /></label>
          <p class="full adm-muted">ID: {p.a.id} ／ {p.a.mime} ／ {kb(p.a.size)}{p.a.width ? ` ／ ${p.a.width}×${p.a.height}px` : ''}</p>
          <div class="full"><b>使用箇所</b>{!usage ? ' 確認中…' : !usage.length ? <span class="adm-muted"> なし</span> : <ul>{usage.map((u) => <li>{u.type === 'character' ? 'キャラクター' : u.type === 'rarity' ? 'レアリティ' : '設定'}: {u.name}</li>)}</ul>}</div>
        </div>
      </div>
      <div class="adm-row">
        <button class="adm-btn primary" onClick={async () => { if (await A(`/api/admin/assets/${p.a.id}`, { name, tags, kind }, 'PUT')) { showToast('保存しました'); p.onChanged(); } }}>保存</button>
        <button class="adm-btn red" disabled={!usage || usage.length > 0} title={usage?.length ? '使用中のため削除できません' : ''} onClick={() => confirmOp({ title: '素材を削除', danger: true, lines: <p>「{p.a.name}」を削除します。元に戻せません。</p>, run: async () => { const r = await A(`/api/admin/assets/${p.a.id}`, undefined, 'DELETE'); if (r) { showToast('削除しました'); p.onChanged(); } return !!r; } })}>削除</button>
        <button class="adm-btn" onClick={p.onClose}>閉じる</button>
      </div>
    </div></div>
  );
}

/** 素材選択（一覧から選ぶ／その場でアップロード） */
function AssetPicker(p: { kind: string; audio?: boolean; video?: boolean; onPick: (id: string | null) => void; onClose: () => void }) {
  const media = p.video ? 'video/' : p.audio ? 'audio/' : 'image/';
  const [items, setItems] = useState<any[] | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => void A(`/api/admin/assets?kind=${all ? '' : p.kind}`).then((r) => r && (noteStorage(r), setItems(r.items.filter((a: any) => a.mime.startsWith(media)))));
  useEffect(load, [all]);
  return (
    <div class="adm-modal" onClick={p.onClose}><div class="adm-dialog cs-wide" onClick={(e) => e.stopPropagation()}>
      <h3>素材を選択（{KIND_JA[p.kind]}）</h3>
      <div class="adm-row">
        <label class="cs-drop">{progressText(busy, p.video ? `新しくアップロード（動画${largeUpload ? gb(largeUpload.max) : '8MB'}まで）` : '新しくアップロード')}<input type="file" accept={p.video ? 'video/mp4,video/webm,video/quicktime' : p.audio ? 'audio/*' : 'image/png,image/jpeg,image/webp'} disabled={busy} onChange={async (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return; setBusy(true); const a = await uploadAsset(f, p.kind); setBusy(false); if (a) { p.onPick(a.id); p.onClose(); } }} /></label>
        <label class="adm-chk"><input type="checkbox" checked={all} onChange={(e) => setAll((e.target as HTMLInputElement).checked)} />すべての種類を表示</label>
        <button class="adm-btn sm" onClick={() => { p.onPick(null); p.onClose(); }}>未設定にする</button>
      </div>
      {!items ? <p>読み込み中…</p> : !items.length ? <p class="adm-muted">素材がありません。上のボタンからアップロードしてください。</p> : (
        <div class="cs-assets">{items.map((a) => <button class="cs-asset" onClick={() => { p.onPick(a.id); p.onClose(); }}><AssetThumb a={a} size={80} /><b>{a.name}</b></button>)}</div>)}
      <div class="adm-row"><button class="adm-btn" onClick={p.onClose}>閉じる</button></div>
    </div></div>
  );
}

export function AssetSlot(p: { label: string; kind: string; value: string | null; audio?: boolean; video?: boolean; onChange: (id: string | null) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div class="cs-slot">
      <span>{p.label}</span>
      <button class="cs-slot-btn" onClick={() => setOpen(true)} aria-label={`${p.label}を選択`}>
        {p.value ? (p.audio ? <span>🔊 設定済み</span> : p.video ? <video src={assetSrc(p.value)} muted playsInline preload="metadata" /> : <img src={assetSrc(p.value)} alt="" />) : <span class="adm-muted">＋ 選択</span>}
      </button>
      {p.value && p.audio && <audio controls src={assetSrc(p.value)} />}
      {open && <AssetPicker kind={p.kind} audio={p.audio} video={p.video} onPick={p.onChange} onClose={() => setOpen(false)} />}
    </div>
  );
}

// ---------------- キャラクター管理 ----------------
const EMPTY = { name: '', description: '', profile: '', world: 'その他', faction: '', attribute: '', tags: [] as string[], rarity: 'N', birthday: '', inStandard: false,
  images: { art: null, thumb: null, stand: null, bg: null, voice: null, logo: null, effect: null } as Record<string, string | null>,
  fx: { introAnim: null as string | null, effect: null as string | null, showMs: 3000, pos: 'center', scale: 1, order: 100 } };
const WORLDS = ['現代・学園', 'ファンタジー', '和風・神話', 'SF', 'ゴシック', 'スチームパンク', 'その他'];

export function CharactersAdmin(p: { can: (perm: string) => boolean }) {
  const [tab, setTab] = useState<'list' | 'rarity'>('list');
  const [data, setData] = useState<{ items: any[]; rarities: any[] } | null>(null);
  const [edit, setEdit] = useState<any | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [gacha, setGacha] = useState<any | null>(null);
  const [filter, setFilter] = useState('');
  const load = () => void A('/api/admin/characters').then((r) => r && setData(r));
  useEffect(load, []);
  if (!data) return <p>読み込み中…</p>;
  const rar = (id: string) => data.rarities.find((r) => r.id === id);
  const status = (c: any, s: string) => A(`/api/admin/characters/${c.id}/status`, { status: s }).then((r) => { if (r) { showToast(`${STATUS_JA[s]}にしました`); load(); } });
  const list = data.items.filter((c) => !filter || c.status === filter);
  return (
    <>
      <div class="adm-row cs-tabs">
        <button class={`adm-btn ${tab === 'list' ? 'primary' : ''}`} onClick={() => setTab('list')}>キャラクター一覧</button>
        <button class={`adm-btn ${tab === 'rarity' ? 'primary' : ''}`} onClick={() => setTab('rarity')}>レアリティ設定</button>
      </div>
      {tab === 'rarity' ? <RarityAdmin items={data.rarities} onSaved={load} /> : (
        <Panel title={`管理者作成キャラクター（${data.items.length}体）`} right={<div class="adm-row">
          <select value={filter} onChange={(e) => setFilter((e.target as HTMLSelectElement).value)}><option value="">すべて</option>{Object.entries(STATUS_JA).map(([k, l]) => <option value={k}>{l}</option>)}</select>
          <button class="adm-btn primary" onClick={() => setEdit({ ...structuredClone(EMPTY) })}>＋ 新規キャラクター</button></div>}>
          <p class="adm-muted">画像をアップロードして設定するだけでキャラクターを追加できます。「公開」でゲームの図鑑・ショップに表示され、「ガチャ登録」で排出対象になります。既存の初期キャラクターはここには表示されません（変更されません）。</p>
          {!list.length ? <p class="adm-muted">まだありません。「＋ 新規キャラクター」から作成してください。</p> : (
            <div class="cs-chars">{list.map((c) => { const r = rar(c.rarity); return (
              <div class={`cs-char st-${c.status}`} style={{ '--rc': r?.color ?? '#999' } as any}>
                <div class="cs-char-img">{c.images.thumb || c.images.art ? <img src={assetSrc(c.images.thumb ?? c.images.art)} alt="" loading="lazy" /> : <span>🧝</span>}<i class="cs-rar">{r?.label ?? c.rarity}</i></div>
                <b>{c.name}</b>
                <span class="adm-muted">{c.world}{c.attribute ? `・${c.attribute}` : ''} ／ v{c.version}</span>
                <span><i class={`cs-st ${c.status}`}>{STATUS_JA[c.status]}</i> 所持{c.owned}人{c.inStandard || c.banners.length ? ' ／ 🎰ガチャ登録済' : ''}</span>
                <div class="cs-acts">
                  <button class="adm-btn sm" onClick={() => setEdit(structuredClone(c))}>編集</button>
                  <button class="adm-btn sm" onClick={() => setPreview(c)}>プレビュー</button>
                  {c.status !== 'published' ? <button class="adm-btn sm primary" onClick={() => void status(c, 'published')}>公開</button> : <button class="adm-btn sm" onClick={() => void status(c, 'hidden')}>非公開</button>}
                  {p.can('gacha') && c.status === 'published' && <button class="adm-btn sm" onClick={() => setGacha(c)}>ガチャ登録</button>}
                  <button class="adm-btn sm" onClick={() => void A(`/api/admin/characters/${c.id}/duplicate`, {}).then((r) => { if (r) { showToast('複製しました（下書き）'); load(); } })}>複製</button>
                  <button class="adm-btn sm red" disabled={c.owned > 0} title={c.owned > 0 ? '所持者がいるため削除できません（非公開にしてください）' : ''} onClick={() => confirmOp({ title: 'キャラクターを削除', danger: true, lines: <p>「{c.name}」を削除します。ガチャの排出対象からも外れます。</p>, run: async () => { const x = await A(`/api/admin/characters/${c.id}`, undefined, 'DELETE'); if (x) { showToast('削除しました'); load(); } return !!x; } })}>削除</button>
                </div>
              </div>); })}</div>)}
        </Panel>
      )}
      {edit && <CharEditor c={edit} rarities={data.rarities} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      {preview && <CharPreview c={preview} r={rar(preview.rarity)} onClose={() => setPreview(null)} />}
      {gacha && <GachaRegister c={gacha} onClose={() => setGacha(null)} onDone={() => { setGacha(null); load(); }} />}
    </>
  );
}

function CharEditor(p: { c: any; rarities: any[]; onClose: () => void; onSaved: () => void }) {
  const [c, setC] = useState<any>({ ...structuredClone(EMPTY), ...p.c, images: { ...EMPTY.images, ...p.c.images }, fx: { ...EMPTY.fx, ...p.c.fx }, tags: (p.c.tags ?? []).join(', ') });
  const [busy, setBusy] = useState(false);
  const [anims, setAnims] = useState<any[]>([]);
  useEffect(() => { void A('/api/admin/animations').then((r) => r && setAnims(r.items)); }, []);
  const set = (k: string, v: unknown) => setC({ ...c, [k]: v });
  const img = (k: string, v: string | null) => setC({ ...c, images: { ...c.images, [k]: v } });
  const fx = (k: string, v: unknown) => setC({ ...c, fx: { ...c.fx, [k]: v } });
  const inp = (k: string, label: string, max: number, cls = '') => <label class={cls}>{label}<input value={c[k]} maxLength={max} onInput={(e) => set(k, (e.target as HTMLInputElement).value)} /></label>;
  const save = async () => {
    setBusy(true);
    const body = { ...c, tags: c.tags };
    const r = p.c.id ? await A(`/api/admin/characters/${p.c.id}`, body, 'PUT') : await A('/api/admin/characters', body);
    setBusy(false);
    if (r) { showToast(p.c.id ? '保存しました' : '作成しました（下書き）'); p.onSaved(); }
  };
  return (
    <div class="adm-modal" onClick={p.onClose}><div class="adm-dialog cs-wide" onClick={(e) => e.stopPropagation()}>
      <h3>{p.c.id ? `キャラクター編集（ID: ${p.c.id}）` : '新規キャラクター'}</h3>
      <h4>画像・素材</h4>
      <div class="cs-slots">
        <AssetSlot label="キャラクター画像" kind="character" value={c.images.art} onChange={(v) => img('art', v)} />
        <AssetSlot label="立ち絵" kind="character" value={c.images.stand} onChange={(v) => img('stand', v)} />
        <AssetSlot label="サムネイル" kind="icon" value={c.images.thumb} onChange={(v) => img('thumb', v)} />
        <AssetSlot label="背景" kind="background" value={c.images.bg} onChange={(v) => img('bg', v)} />
        <AssetSlot label="専用ロゴ" kind="logo" value={c.images.logo} onChange={(v) => img('logo', v)} />
        <AssetSlot label="専用エフェクト" kind="effect" value={c.images.effect} onChange={(v) => img('effect', v)} />
        <AssetSlot label="ボイス（任意）" kind="se" audio value={c.images.voice} onChange={(v) => img('voice', v)} />
      </div>
      <h4>基本情報</h4>
      <div class="adm-form">
        {inp('name', 'キャラクター名（必須）', 30)}
        <label>レアリティ<select value={c.rarity} onChange={(e) => set('rarity', (e.target as HTMLSelectElement).value)}>{p.rarities.map((r) => <option value={r.id}>{r.label}（基準 {r.base}）</option>)}</select></label>
        <label>所属世界<select value={c.world} onChange={(e) => set('world', (e.target as HTMLSelectElement).value)}>{WORLDS.map((w) => <option>{w}</option>)}</select></label>
        {inp('faction', '勢力', 30)}
        {inp('attribute', '属性（例: 星・炎）', 10)}
        {inp('birthday', '誕生日（例: 4/7）', 10)}
        <label class="full">タグ（カンマ区切り）<input value={c.tags} onInput={(e) => set('tags', (e.target as HTMLInputElement).value)} /></label>
        <label class="full">説明<textarea rows={2} maxLength={300} value={c.description} onInput={(e) => set('description', (e.target as HTMLTextAreaElement).value)} /></label>
        <label class="full">プロフィール<textarea rows={3} maxLength={1000} value={c.profile} onInput={(e) => set('profile', (e.target as HTMLTextAreaElement).value)} /></label>
      </div>
      <h4>ガチャ演出での表示</h4>
      <div class="adm-form">
        <label>排出時の表示時間（ミリ秒）<input type="number" min={500} max={15000} step={100} value={c.fx.showMs} onInput={(e) => fx('showMs', Number((e.target as HTMLInputElement).value))} /></label>
        <label>表示位置<select value={c.fx.pos} onChange={(e) => fx('pos', (e.target as HTMLSelectElement).value)}>{POS_JA.map(([k, l]) => <option value={k}>{l}</option>)}</select></label>
        <label>表示サイズ（倍率）<input type="number" min={0.3} max={3} step={0.05} value={c.fx.scale} onInput={(e) => fx('scale', Number((e.target as HTMLInputElement).value))} /></label>
        <label>表示順（小さいほど先）<input type="number" min={0} max={100000} value={c.fx.order} onInput={(e) => fx('order', Number((e.target as HTMLInputElement).value))} /></label>
        <label>専用登場アニメーション<select value={c.fx.introAnim ?? ''} onChange={(e) => fx('introAnim', (e.target as HTMLSelectElement).value || null)}><option value="">なし（標準演出）</option>{anims.filter((a) => a.kind === 'gacha' || a.id === c.fx.introAnim).map((a) => <option value={a.id}>{a.name}{a.status !== 'published' ? `（${STATUS_JA[a.status]}）` : ''}</option>)}</select></label>
        <label>専用演出<select value={c.fx.effect ?? ''} onChange={(e) => fx('effect', (e.target as HTMLSelectElement).value || null)}><option value="">なし</option>{anims.map((a) => <option value={a.id}>{a.name}{a.status !== 'published' ? `（${STATUS_JA[a.status]}）` : ''}</option>)}</select></label>
        <label class="full adm-muted">アニメーションは「アニメーション制作」で作成・公開したものを選べます（ゲーム内での自動再生は次の段階で有効になります）。</label>
      </div>
      <div class="adm-row">
        <button class="adm-btn primary" disabled={busy || !c.name.trim()} onClick={() => void save()}>{busy ? '保存中…' : '保存'}</button>
        <button class="adm-btn" onClick={p.onClose}>キャンセル</button>
      </div>
    </div></div>
  );
}

/** 排出時の見え方のプレビュー（レアリティ枠・背景エフェクト・表示位置/サイズ/時間を反映） */
function CharPreview(p: { c: any; r: any; onClose: () => void }) {
  const [k, setK] = useState(0);
  const art = p.c.images.stand ?? p.c.images.art;
  return (
    <div class="adm-modal" onClick={p.onClose}><div class="adm-dialog cs-wide" onClick={(e) => e.stopPropagation()}>
      <h3>プレビュー：{p.c.name}</h3>
      <div key={k} class={`cs-stage fr-${p.r?.frame ?? 'plain'} bg-${p.r?.bgEffect ?? 'none'} pos-${p.c.fx.pos}`} style={{ '--rc': p.r?.color ?? '#fff', '--show': `${p.c.fx.showMs}ms`, '--sc': p.c.fx.scale, backgroundImage: p.c.images.bg ? `url(${assetSrc(p.c.images.bg)})` : undefined } as any}>
        <i class="cs-bgfx" />
        {art ? <img class="cs-art" src={assetSrc(art)} alt="" /> : <div class="cs-art cs-noart">画像未設定</div>}
        {p.c.images.logo && <img class="cs-logo" src={assetSrc(p.c.images.logo)} alt="" />}
        <div class="cs-plate"><i style={{ color: p.r?.color }}>{p.r?.label ?? p.c.rarity}</i><b>{p.c.name}</b><span>{p.c.world}{p.c.attribute ? ` ／ ${p.c.attribute}` : ''}</span></div>
      </div>
      <p class="adm-muted">表示時間 {(p.c.fx.showMs / 1000).toFixed(1)}秒・位置 {POS_JA.find((x) => x[0] === p.c.fx.pos)?.[1]}・サイズ ×{p.c.fx.scale}。ゲーム内では画像の読み込み完了後に表示されます。</p>
      <div class="adm-row">
        <button class="adm-btn primary" onClick={() => setK(k + 1)}>▶ もう一度</button>
        {p.c.images.voice && <button class="adm-btn" onClick={() => void new Audio(assetSrc(p.c.images.voice)).play().catch(() => {})}>🔊 ボイス</button>}
        <button class="adm-btn" onClick={p.onClose}>閉じる</button>
      </div>
    </div></div>
  );
}

function GachaRegister(p: { c: any; onClose: () => void; onDone: () => void }) {
  const [banners, setBanners] = useState<any[] | null>(null);
  useEffect(() => { void A('/api/admin/banners').then((r) => r && setBanners((r.banners ?? r.items ?? r).filter((b: any) => b.kind === 'character'))); }, []);
  const on = (b: any) => (b.items?.length ? b.items.includes(p.c.id) : p.c.inStandard);
  const toggle = async (b: any) => { if (await A(`/api/admin/characters/${p.c.id}/gacha`, { bannerId: b.id, on: !on(b) })) { showToast(on(b) ? '登録を外しました' : 'ガチャに登録しました'); p.onDone(); } };
  return (
    <div class="adm-modal" onClick={p.onClose}><div class="adm-dialog" onClick={(e) => e.stopPropagation()}>
      <h3>ガチャ登録：{p.c.name}</h3>
      <p class="adm-muted">排出確率はレアリティ（基準レアリティ）ごとの確率を、同じレアリティの排出対象で等分します。確率の個別設定は「ガチャ制作」（次の段階）で行えます。</p>
      {!banners ? <p>読み込み中…</p> : banners.map((b) => (
        <div class="adm-row"><b style={{ flex: 1 }}>{b.name}</b><span class="adm-muted">{b.items?.length ? '排出対象リスト指定' : '恒常プール'}</span>
          <button class={`adm-btn sm ${on(b) ? '' : 'primary'}`} onClick={() => void toggle(b)}>{on(b) ? '登録解除' : '登録'}</button></div>))}
      <div class="adm-row"><button class="adm-btn" onClick={p.onClose}>閉じる</button></div>
    </div></div>
  );
}

// ---------------- レアリティ設定 ----------------
function RarityAdmin(p: { items: any[]; onSaved: () => void }) {
  const [list, setList] = useState<any[]>(structuredClone(p.items));
  const [anims, setAnims] = useState<any[]>([]);
  useEffect(() => { void A('/api/admin/animations').then((r) => r && setAnims(r.items)); }, []);
  const upd = (i: number, k: string, v: unknown) => setList(list.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <Panel title="レアリティ設定" right={<button class="adm-btn sm" onClick={() => setList([...list, { id: `X${list.length}`, label: '新レア', base: 'SSR', color: '#ffffff', frame: 'gold', bgEffect: 'sparkle', icon: null, rate: 0, introAnim: null }])}>＋ 追加</button>}>
      <p class="adm-muted">「基準」は排出・天井・重複ポイントの計算に使う6段階（N〜LR）です。MR・EX・SP など独自のレアリティは見た目（表示名・色・枠・背景エフェクト）を変えられ、計算は基準レアリティで行います。初期レアリティは削除できません。</p>
      <div class="cs-rar-table">
        {list.map((r, i) => (
          <div class="cs-rar-row" style={{ '--rc': r.color } as any}>
            <i class="cs-rar-badge">{r.label}</i>
            <label>ID<input value={r.id} disabled={r.builtin} maxLength={8} onInput={(e) => upd(i, 'id', (e.target as HTMLInputElement).value.toUpperCase())} /></label>
            <label>表示名<input value={r.label} maxLength={12} onInput={(e) => upd(i, 'label', (e.target as HTMLInputElement).value)} /></label>
            <label>基準<select value={r.base} onChange={(e) => upd(i, 'base', (e.target as HTMLSelectElement).value)}>{BASES.map((b) => <option>{b}</option>)}</select></label>
            <label>色<input type="color" value={r.color.length === 7 ? r.color : '#ffffff'} onInput={(e) => upd(i, 'color', (e.target as HTMLInputElement).value)} /></label>
            <label>枠<select value={r.frame} onChange={(e) => upd(i, 'frame', (e.target as HTMLSelectElement).value)}>{FRAMES.map((b) => <option>{b}</option>)}</select></label>
            <label>背景効果<select value={r.bgEffect} onChange={(e) => upd(i, 'bgEffect', (e.target as HTMLSelectElement).value)}>{BG_FX.map((b) => <option>{b}</option>)}</select></label>
            <label>初期確率%<input type="number" min={0} max={100} step={0.1} value={r.rate} onInput={(e) => upd(i, 'rate', Number((e.target as HTMLInputElement).value))} /></label>
            <label>登場アニメーション<select value={r.introAnim ?? ''} onChange={(e) => upd(i, 'introAnim', (e.target as HTMLSelectElement).value || null)}><option value="">標準演出</option>{anims.filter((a) => a.kind === 'gacha' || a.id === r.introAnim).map((a) => <option value={a.id}>{a.name}{a.status !== 'published' ? `（${STATUS_JA[a.status]}）` : ''}</option>)}</select></label>
            <AssetSlot label="アイコン" kind="icon" value={r.icon} onChange={(v) => upd(i, 'icon', v)} />
            {!r.builtin && <button class="adm-btn sm red" onClick={() => setList(list.filter((_, j) => j !== i))}>削除</button>}
          </div>))}
      </div>
      <div class="adm-row"><button class="adm-btn primary" onClick={() => confirmOp({ title: 'レアリティ設定を保存', needReason: true, run: async (x) => { const r = await A('/api/admin/rarities', { items: list, reason: x.reason }, 'PUT'); if (r) { showToast('保存しました'); p.onSaved(); } return !!r; } })}>保存</button></div>
    </Panel>
  );
}

import { useEffect, useRef, useState } from 'preact/hooks';
import { catalog, reloadCatalog, showToast } from '../api';
import { A, Panel, confirmOp } from './AdminConsole';
import { AssetSlot } from './ContentStudio';
import { AnimPlayer, assetUrl, type AnimDef, type AnimLayer, KIND_JA } from '../anim/AnimPlayer';
import { SNAP, dragClip, snapMs } from '../anim/timeline';

/**
 * アニメーション制作（D-061 / Phase 2）: 基本情報の登録と、数値入力による表示設定、ゲーム内と同じプレイヤーでのプレビュー。
 * 入力値の検証・素材の存在確認・権限確認はすべてサーバーで行う。
 */
const STATUS_JA: Record<string, string> = { draft: '下書き', published: '公開中', hidden: '非公開' };
const TYPE_JA: Record<string, string> = { image: '🖼 画像', text: '🔤 文字', effect: '✨ エフェクト', sound: '🔊 効果音', video: '🎞 動画' };
const EFFECT_JA: [string, string][] = [['flash', '閃光'], ['rays', '放射光'], ['rings', '波紋'], ['sparkle', 'きらめき'], ['darken', '暗転'], ['vignette', '周辺減光'], ['speedlines', '集中線']];
const MOVE_JA: [string, string][] = [['none', 'なし'], ['left', '左から入る'], ['right', '右から入る'], ['up', '下から上へ'], ['down', '上から下へ'], ['zoomIn', 'ズームイン'], ['zoomOut', 'ズームアウト'], ['custom', '指定量だけ移動']];
const EASE_JA: [string, string][] = [['easeOut', 'だんだん遅く'], ['easeIn', 'だんだん速く'], ['easeInOut', 'ゆっくり→速く→ゆっくり'], ['linear', '一定'], ['back', '少し行き過ぎて戻る'], ['bounce', '弾む']];
/** 麻雀演出の所属（D-070）。その他＝役満・数え役満の和了時に再生 */
export const ITEM_CAT_JA: [string, string][] = [['pon', 'ポン'], ['chi', 'チー'], ['kan', 'カン'], ['tsumo', 'ツモ'], ['ron', 'ロン'], ['riichi', 'リーチ'], ['other', 'その他（役満・数え役満の和了）']];
const BASE_RARITIES = ['N', 'R', 'SR', 'SSR', 'UR', 'LR'];
const ITEM0 = () => ({ category: '', rarity: '', pool: '', icon: '🎬', color: '#ffcc66', display: 'full' });
/** 対局中の表示位置（D-075） */
const DISPLAY_JA: [string, string][] = [['full', '全画面（画面いっぱいに表示）'], ['seat', '手元（演出したプレイヤーの席の近くに表示）']];

let seq = 0;
const lid = () => `l${Date.now().toString(36).slice(-5)}${(seq++).toString(36)}`;
export function newLayer(type: AnimLayer['type'], dur: number, over: Partial<AnimLayer> = {}): AnimLayer {
  return { id: lid(), type, name: TYPE_JA[type].slice(2), asset: null, text: type === 'text' ? '文字' : '', effect: type === 'effect' ? 'flash' : null, color: '#ffffff',
    start: 0, end: dur, fadeIn: type === 'sound' ? 0 : 200, fadeOut: type === 'sound' ? 0 : 200, x: 0, y: 0, w: type === 'text' ? 40 : 50,
    scaleFrom: 1, scaleTo: 1, rotateFrom: 0, rotateTo: 0, opacity: 1, move: 'none', dx: 0, dy: 0, ease: 'easeOut', glow: null, glowSize: 16, shake: 0, volume: 1, hidden: false, ...over };
}
const EMPTY = (kind = 'gacha') => ({ kind, item: kind === 'mahjong' ? ITEM0() : null, name: '', description: '', rarities: [] as string[], thumb: null, logo: null, main: null, bg: null, dur: 3000, bgColor: '#000000', bgm: null, bgmVolume: 0.6, shake: 0, layers: [] as AnimLayer[],
  auto: { on: false, actions: [] as string[], timing: 'start', priority: 0, random: true, gachas: [] as string[], chars: [] as string[] } });

export function AnimationsAdmin() {
  const [items, setItems] = useState<any[] | null>(null);
  const [rarities, setRarities] = useState<any[]>([]);
  const [edit, setEdit] = useState<any | null>(null);
  const [view, setView] = useState<any | null>(null);
  const [filter, setFilter] = useState('');
  const [kind, setKind] = useState('');
  const load = () => void A('/api/admin/animations').then((r) => r && setItems(r.items));
  useEffect(() => { load(); void A('/api/admin/rarities').then((r) => r && setRarities(r.items ?? r.rarities ?? [])); }, []);
  if (!items) return <p>読み込み中…</p>;
  const status = (a: any, s: string) => A(`/api/admin/animations/${a.id}/status`, { status: s }).then((r) => { if (r) { showToast(a.kind === 'mahjong' && s === 'published' ? '公開しました（演出アイテムとして登録・ガチャの排出対象で選択できます）' : `${STATUS_JA[s]}にしました`); load(); void reloadCatalog(); } });
  const list = items.filter((a) => (!filter || a.status === filter) && (!kind || a.kind === kind));
  return (
    <>
      <Panel title={`アニメーション制作（${items.length}件）`} right={<div class="adm-row">
        <div class="an-kindtabs" role="tablist">{[['', 'すべて'], ['gacha', KIND_JA.gacha], ['mahjong', KIND_JA.mahjong]].map(([k, l]) => <button role="tab" aria-selected={kind === k} class={`adm-btn sm${kind === k ? ' primary' : ''}`} onClick={() => setKind(k)}>{l}</button>)}</div>
        <select value={filter} onChange={(e) => setFilter((e.target as HTMLSelectElement).value)}><option value="">全状態</option>{Object.entries(STATUS_JA).map(([k, l]) => <option value={k}>{l}</option>)}</select>
        <button class="adm-btn primary" onClick={() => setEdit(EMPTY(kind === 'mahjong' ? 'mahjong' : 'gacha'))}>＋ 新規アニメーション</button></div>}>
        <p class="adm-muted">素材（画像・文字・エフェクト・効果音）を重ね、表示時間・位置・大きさ・動きを数値で指定して演出を作れます。プレビューはゲーム内と同じプレイヤーで再生します。</p>
        {!list.length ? <p class="adm-muted">まだありません。「＋ 新規アニメーション」から作成してください。</p> : (
          <div class="cs-chars">{list.map((a) => (
            <div class={`cs-char st-${a.status}`}>
              <div class="cs-char-img an-thumb" style={{ background: a.bgColor }}>{a.thumb || a.main || a.logo || a.bg ? <img src={assetUrl(a.thumb ?? a.main ?? a.logo ?? a.bg)} alt="" loading="lazy" /> : <span>🎬</span>}</div>
              <b><i class={`an-kind k-${a.kind}`}>{KIND_JA[a.kind]}</i> {a.name}</b>
              {a.kind === 'mahjong' && a.item && <span class="an-item">{a.item.icon} 所属: {ITEM_CAT_JA.find(([k]) => k === a.item.category)?.[1].replace(/（.*/, '')} ／ <b class={`rar ${a.item.rarity}`}>{a.item.rarity}</b> ／ {a.item.display === 'seat' ? '手元' : '全画面'}</span>}
              <span class="adm-muted">{(a.dur / 1000).toFixed(1)}秒・素材{a.layers.length}個 ／ v{a.version}</span>
              <span><i class={`cs-st ${a.status}`}>{STATUS_JA[a.status]}</i>{a.usedBy.length ? ` 使用中: ${a.usedBy.join('、')}` : ''}</span>
              <div class="cs-acts">
                <button class="adm-btn sm" onClick={() => setEdit(structuredClone(a))}>編集</button>
                <button class="adm-btn sm" onClick={() => setView(a)}>プレビュー</button>
                {a.status !== 'published' ? <button class="adm-btn sm primary" onClick={() => void status(a, 'published')}>公開</button> : <button class="adm-btn sm" onClick={() => void status(a, 'hidden')}>非公開</button>}
                <button class="adm-btn sm" onClick={() => void A(`/api/admin/animations/${a.id}/duplicate`, {}).then((r) => { if (r) { showToast('複製しました（下書き）'); load(); } })}>複製</button>
                <button class="adm-btn sm red" disabled={a.usedBy.length > 0} title={a.usedBy.length ? '使用中のため削除できません' : ''} onClick={() => confirmOp({ title: 'アニメーションを削除', danger: true, lines: <p>「{a.name}」を削除します。</p>, run: async () => { const x = await A(`/api/admin/animations/${a.id}`, undefined, 'DELETE'); if (x) { showToast('削除しました'); load(); } return !!x; } })}>削除</button>
              </div>
            </div>))}</div>)}
      </Panel>
      {edit && <AnimEditor a={edit} rarities={rarities} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      {view && <AnimPreview a={view} onClose={() => setView(null)} />}
    </>
  );
}

/** 再生状態（プレビューとタイムラインで共有） */
function usePlayer() {
  const [playing, setPlaying] = useState(true);
  const [sound, setSound] = useState(false);
  const [t, setT] = useState(0);
  const [seek, setSeek] = useState<{ t: number; k: number } | undefined>();
  const [loop, setLoop] = useState(true);
  const seekTo = (v: number, play = false) => { setPlaying(play); setSeek({ t: v, k: Date.now() + Math.random() }); };
  return { playing, setPlaying, sound, setSound, t, setT, seek, loop, setLoop, seekTo };
}
type Player = ReturnType<typeof usePlayer>;

/** 再生・一時停止・シークつきプレビュー */
function PreviewBox(p: { a: AnimDef; pl?: Player }) {
  const own = usePlayer();
  const pl = p.pl ?? own;
  return (
    <div class="an-preview">
      <AnimPlayer anim={p.a} control={{ playing: pl.playing, seek: pl.seek }} loop={pl.loop} sound={pl.sound} onTime={pl.setT} onDone={() => pl.setPlaying(false)} class="an-stage" />
      <div class="adm-row an-ctl">
        <button class="adm-btn sm primary" onClick={() => pl.setPlaying(!pl.playing)} aria-label={pl.playing ? '一時停止' : '再生'}>{pl.playing ? '❚❚' : '▶'}</button>
        <button class="adm-btn sm" onClick={() => pl.seekTo(0, true)}>⏮ 最初から</button>
        <input type="range" min={0} max={p.a.dur} step={10} value={pl.t} aria-label="再生位置" onInput={(e) => pl.seekTo(Number((e.target as HTMLInputElement).value))} />
        <span class="an-time">{(pl.t / 1000).toFixed(2)} / {(p.a.dur / 1000).toFixed(2)}秒</span>
        <label class="adm-chk"><input type="checkbox" checked={pl.loop} onChange={(e) => pl.setLoop((e.target as HTMLInputElement).checked)} />繰り返し</label>
        <label class="adm-chk"><input type="checkbox" checked={pl.sound} onChange={(e) => pl.setSound((e.target as HTMLInputElement).checked)} />音を出す</label>
      </div>
    </div>
  );
}

/** タイムライン（トラック=素材、クリップ=表示範囲）。ドラッグで移動、両端で伸縮、目盛りで再生位置を指定 */
function Timeline(p: { a: any; sel: string | null; t: number; onSel: (id: string) => void; onSeek: (t: number) => void; onBegin: () => void;
  onDrag: (id: string, v: Pick<AnimLayer, 'start' | 'end'>) => void; onMove: (i: number, d: number) => void; onCopy: (id: string) => void; onRemove: (id: string) => void; onToggle: (id: string) => void }) {
  const [zoom, setZoom] = useState(1);
  const area = useRef<HTMLDivElement>(null);
  const dur = p.a.dur;
  const pct = (ms: number) => `${(ms / dur) * 100}%`;
  const msAt = (clientX: number) => { const r = area.current!.getBoundingClientRect(); return Math.max(0, Math.min(dur, ((clientX - r.left) / r.width) * dur)); };
  const grab = (e: PointerEvent, l: AnimLayer, mode: 'move' | 'l' | 'r') => {
    e.stopPropagation(); e.preventDefault();
    p.onSel(l.id); p.onBegin();
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const x0 = e.clientX, w = area.current!.getBoundingClientRect().width, orig = { ...l };
    const mv = (ev: PointerEvent) => p.onDrag(l.id, dragClip(orig, mode, ((ev.clientX - x0) / w) * dur, dur));
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  const scrub = (e: PointerEvent) => {
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    p.onSeek(snapMs(msAt(e.clientX)));
    const mv = (ev: PointerEvent) => p.onSeek(snapMs(msAt(ev.clientX)));
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
  };
  const step = dur <= 3000 ? 250 : dur <= 8000 ? 500 : 1000;
  const ticks = Array.from({ length: Math.floor(dur / step) + 1 }, (_, i) => i * step);
  return (
    <div class="tl">
      <div class="adm-row tl-bar">
        <span class="adm-muted">タイムライン（{SNAP}ms単位）</span>
        <span class="adm-sp" />
        <label>表示倍率<select value={zoom} onChange={(e) => setZoom(Number((e.target as HTMLSelectElement).value))}>{[1, 2, 4, 8].map((z) => <option value={z}>×{z}</option>)}</select></label>
      </div>
      <div class="tl-body">
        <div class="tl-heads">
          <div class="tl-rulerhead" />
          {p.a.layers.map((l: AnimLayer, i: number) => (
            <div class={`tl-head ${l.id === p.sel ? 'on' : ''} ${l.hidden ? 'off' : ''}`}>
              <button class="tl-name" onClick={() => p.onSel(l.id)} title={l.name}>{TYPE_JA[l.type].slice(0, 2)} {l.name}</button>
              <button class="tl-ib" aria-label="表示切替" onClick={() => p.onToggle(l.id)}>{l.hidden ? '🚫' : '👁'}</button>
              <button class="tl-ib" aria-label="奥へ" disabled={i === 0} onClick={() => p.onMove(i, -1)}>↑</button>
              <button class="tl-ib" aria-label="手前へ" disabled={i === p.a.layers.length - 1} onClick={() => p.onMove(i, 1)}>↓</button>
              <button class="tl-ib" aria-label="コピー" onClick={() => p.onCopy(l.id)}>⧉</button>
              <button class="tl-ib red" aria-label="削除" onClick={() => p.onRemove(l.id)}>✕</button>
            </div>))}
        </div>
        <div class="tl-scroll">
          <div class="tl-area" ref={area} style={{ width: `${zoom * 100}%` }}>
            <div class="tl-ruler" onPointerDown={scrub} aria-label="再生位置">
              {ticks.map((ms) => <i style={{ left: pct(ms) }} class={ms % 1000 === 0 ? 'major' : ''}>{ms % 1000 === 0 && <em>{ms / 1000}s</em>}</i>)}
            </div>
            {p.a.layers.map((l: AnimLayer) => (
              <div class={`tl-track ${l.id === p.sel ? 'on' : ''}`} onPointerDown={(e) => { p.onSel(l.id); scrub(e as any); }}>
                {l.type === 'sound' ? (
                  <div class={`tl-clip snd ${l.hidden ? 'off' : ''}`} style={{ left: pct(l.start) }} onPointerDown={(e) => grab(e as any, l, 'move')} aria-label={`${l.name} ${l.start}ms`}>🔊</div>
                ) : (
                  <div class={`tl-clip t-${l.type} ${l.hidden ? 'off' : ''}`} style={{ left: pct(l.start), width: pct(l.end - l.start) }} onPointerDown={(e) => grab(e as any, l, 'move')} aria-label={`${l.name} ${l.start}〜${l.end}ms`}>
                    <i class="tl-fade in" style={{ width: `${(l.fadeIn / Math.max(1, l.end - l.start)) * 100}%` }} />
                    <i class="tl-fade out" style={{ width: `${(l.fadeOut / Math.max(1, l.end - l.start)) * 100}%` }} />
                    <span>{l.name}</span>
                    <b class="tl-h l" onPointerDown={(e) => grab(e as any, l, 'l')} aria-label="開始を調整" />
                    <b class="tl-h r" onPointerDown={(e) => grab(e as any, l, 'r')} aria-label="終了を調整" />
                  </div>
                )}
              </div>))}
            <div class="tl-playhead" style={{ left: pct(p.t) }} />
          </div>
        </div>
      </div>
      {!p.a.layers.length && <p class="adm-muted">素材を追加するとここに表示されます。</p>}
    </div>
  );
}

function AnimPreview(p: { a: any; onClose: () => void }) {
  return (
    <div class="adm-modal" onClick={p.onClose}><div class="adm-dialog cs-wide" onClick={(e) => e.stopPropagation()}>
      <h3>プレビュー：{p.a.name}</h3>
      <PreviewBox a={p.a} />
      {p.a.description && <p class="adm-muted">{p.a.description}</p>}
      <div class="adm-row"><button class="adm-btn" onClick={p.onClose}>閉じる</button></div>
    </div></div>
  );
}

function Num(p: { label: string; v: number; min: number; max: number; step?: number; on: (n: number) => void; unit?: string }) {
  return <label>{p.label}{p.unit ? `（${p.unit}）` : ''}<input type="number" inputMode="decimal" min={p.min} max={p.max} step={p.step ?? 1} value={p.v} onInput={(e) => { const n = Number((e.target as HTMLInputElement).value); if (Number.isFinite(n)) p.on(n); }} /></label>;
}

function AnimEditor(p: { a: any; rarities: any[]; onClose: () => void; onSaved: () => void }) {
  const [a, setA] = useState<any>({ ...EMPTY(), ...p.a, item: p.a.kind === 'mahjong' ? { ...ITEM0(), ...p.a.item, pool: p.a.item?.pool ?? '' } : null });
  const [sel, setSel] = useState<string | null>(a.layers[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const pl = usePlayer();
  // 元に戻す（スナップショット。数値入力の連続変更は0.8秒ごとにまとめる）
  const hist = useRef<{ stack: any[]; last: number }>({ stack: [], last: 0 });
  const snap = (force = true) => { const h = hist.current; const now = Date.now(); if (force || now - h.last > 800) { h.stack.push(a); if (h.stack.length > 50) h.stack.shift(); } h.last = now; };
  const undo = () => { const prev = hist.current.stack.pop(); if (prev) { setA(prev); if (!prev.layers.some((l: AnimLayer) => l.id === sel)) setSel(prev.layers[0]?.id ?? null); } };
  const edit = (next: any, force = false) => { snap(force); setA(next); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); undo(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });
  const set = (k: string, v: unknown, force = false) => edit({ ...a, [k]: v }, force);
  const item = (k: string, v: unknown) => edit({ ...a, item: { ...a.item, [k]: v } });
  const fxPools = [...new Set(((catalog.value?.banners ?? []) as any[]).filter((b) => b.kind === 'actionfx').map((b) => b.pool))].map((pool) => [pool, ((catalog.value?.banners ?? []) as any[]).filter((b) => b.kind === 'actionfx' && b.pool === pool).map((b) => b.name).join('・')]);
  const layer = a.layers.find((l: AnimLayer) => l.id === sel) as AnimLayer | undefined;
  const setL = (k: keyof AnimLayer, v: unknown) => edit({ ...a, layers: a.layers.map((l: AnimLayer) => (l.id === sel ? { ...l, [k]: v } : l)) });
  const add = (l: AnimLayer) => { edit({ ...a, layers: [...a.layers, l] }, true); setSel(l.id); };
  const layersOp = (ls: AnimLayer[]) => edit({ ...a, layers: ls }, true);
  const copy = (id: string) => { const i = a.layers.findIndex((l: AnimLayer) => l.id === id); const c = { ...a.layers[i], id: newLayer('image', 0).id, name: `${a.layers[i].name.slice(0, 26)}のコピー` }; layersOp([...a.layers.slice(0, i + 1), c, ...a.layers.slice(i + 1)]); setSel(c.id); };
  const remove = (id: string) => { layersOp(a.layers.filter((x: AnimLayer) => x.id !== id)); if (sel === id) setSel(null); };
  const move = (i: number, d: number) => { const ls = [...a.layers]; const j = i + d; if (j < 0 || j >= ls.length) return; [ls[i], ls[j]] = [ls[j], ls[i]]; set('layers', ls, true); };
  /** 基本情報の画像からワンタップで素材を配置 */
  const preset = (kind: 'bg' | 'main' | 'logo') => {
    const id = a[kind]; if (!id) { showToast('先に画像を選択してください'); return; }
    if (kind === 'bg') add(newLayer('image', a.dur, { name: '背景', asset: id, w: 100, fadeIn: 300, fadeOut: 300, scaleFrom: 1.15, scaleTo: 1, ease: 'easeOut' }));
    if (kind === 'main') add(newLayer('image', a.dur, { name: 'メイン', asset: id, w: 55, y: 5, start: 300, fadeIn: 300, fadeOut: 300, move: 'up', dy: 30, glow: '#ffd36a', glowSize: 20 }));
    if (kind === 'logo') add(newLayer('image', a.dur, { name: 'ロゴ', asset: id, w: 60, y: -30, start: Math.min(800, a.dur - 400), fadeIn: 200, fadeOut: 300, scaleFrom: 2.2, scaleTo: 1, ease: 'back' }));
  };
  const save = async () => {
    setBusy(true);
    const r = p.a.id ? await A(`/api/admin/animations/${p.a.id}`, a, 'PUT') : await A('/api/admin/animations', a);
    setBusy(false);
    if (r) { showToast(p.a.id ? '保存しました' : '作成しました（下書き）'); p.onSaved(); void reloadCatalog(); }
  };
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <div class="adm-modal"><div class="adm-dialog cs-wide an-editor">
      <h3>{p.a.id ? `アニメーション編集（ID: ${p.a.id}）` : '新規アニメーション'}</h3>
      <div class="an-kindsel">
        <label>種類（用途）<select value={a.kind} onChange={(e) => { const k = (e.target as HTMLSelectElement).value; if (k === 'mahjong' && a.layers.some((l: AnimLayer) => l.type === 'video')) { (e.target as HTMLSelectElement).value = a.kind; showToast('動画素材があるため麻雀演出にはできません（動画はガチャ演出のみ）'); return; } edit({ ...a, kind: k, item: k === 'mahjong' ? { ...ITEM0(), ...a.item } : null }); }}>
          <option value="gacha">{KIND_JA.gacha}（ガチャ開始・キャラ登場・結果前）</option><option value="mahjong">{KIND_JA.mahjong}（演出アイテム：ガチャ等で入手し装備）</option></select></label>
        {a.kind === 'mahjong' && <>
          <label>所属<select value={a.item.category} onChange={(e) => item('category', (e.target as HTMLSelectElement).value)}><option value="">選択してください</option>{ITEM_CAT_JA.map(([k, l]) => <option value={k}>{l}</option>)}</select></label>
          <label>レアリティ<select value={a.item.rarity} onChange={(e) => item('rarity', (e.target as HTMLSelectElement).value)}><option value="">選択</option>{BASE_RARITIES.map((r) => <option value={r}>{r}</option>)}</select></label>
          <label>表示位置<select value={a.item.display ?? 'full'} onChange={(e) => item('display', (e.target as HTMLSelectElement).value)}>{DISPLAY_JA.map(([k, l]) => <option value={k}>{l}</option>)}</select></label>
        </>}
      </div>
      <div class="an-cols">
        <div class="an-left">
          <PreviewBox a={a} pl={pl} />
          <h4>素材（レイヤー）<small class="adm-muted"> タイムラインで下にあるほど手前に表示</small></h4>
          <div class="adm-row">
            <button class="adm-btn sm" onClick={() => add(newLayer('image', a.dur))}>＋画像</button>
            <button class="adm-btn sm" onClick={() => add(newLayer('text', a.dur))}>＋文字</button>
            <button class="adm-btn sm" onClick={() => add(newLayer('effect', a.dur))}>＋エフェクト</button>
            <button class="adm-btn sm" onClick={() => add(newLayer('sound', a.dur, { end: 0 }))}>＋効果音</button>
            {a.kind === 'gacha' ? <button class="adm-btn sm" onClick={() => add(newLayer('video', a.dur, { w: 100, fadeIn: 0, fadeOut: 0 }))}>＋動画</button> : <span class="adm-muted" title="動画はガチャ演出のみ">（動画はガチャ演出のみ）</span>}
          </div>
          <div class="adm-row">
            <span class="adm-muted">基本画像から配置:</span>
            <button class="adm-btn sm" onClick={() => preset('bg')}>背景</button>
            <button class="adm-btn sm" onClick={() => preset('main')}>メイン</button>
            <button class="adm-btn sm" onClick={() => preset('logo')}>ロゴ</button>
            <span class="adm-sp" />
            <button class="adm-btn sm" disabled={!hist.current.stack.length} onClick={undo}>↶ 元に戻す</button>
          </div>
        </div>
        <div class="an-right">
          {layer ? (
            <>
              <h4>選択中の素材：{layer.name}</h4>
              <div class="adm-form">
                <label>名前<input value={layer.name} maxLength={30} onInput={(e) => setL('name', (e.target as HTMLInputElement).value)} /></label>
                {layer.type === 'text' && <label>文字<input value={layer.text} maxLength={40} onInput={(e) => setL('text', (e.target as HTMLInputElement).value)} /></label>}
                {layer.type === 'effect' && <label>エフェクト<select value={layer.effect ?? 'flash'} onChange={(e) => setL('effect', (e.target as HTMLSelectElement).value)}>{EFFECT_JA.map(([k, l]) => <option value={k}>{l}</option>)}</select></label>}
                {(layer.type === 'text' || layer.type === 'effect') && <label>色<input type="color" value={layer.color} onInput={(e) => setL('color', (e.target as HTMLInputElement).value)} /></label>}
              </div>
              {layer.type === 'video' && <div class="cs-slots"><AssetSlot label="動画（MP4推奨・8MBまで）" kind="video" video value={layer.asset} onChange={(v) => setL('asset', v)} /></div>}
              {layer.type === 'video' && <div class="adm-form">
                <Num label="動画の音量" unit="0〜1（0=無音）" v={layer.volume} min={0} max={1} step={0.05} on={(n) => setL('volume', n)} />
                <label class="adm-chk"><input type="checkbox" checked={!!layer.loop} onChange={(e) => setL('loop', (e.target as HTMLInputElement).checked)} />動画が短い場合は繰り返す</label>
              </div>}
              {(layer.type === 'image' || layer.type === 'sound') && <div class="cs-slots"><AssetSlot label={layer.type === 'image' ? '画像' : '効果音'} kind={layer.type === 'image' ? 'effect' : 'se'} audio={layer.type === 'sound'} value={layer.asset} onChange={(v) => setL('asset', v)} /></div>}
              <h4>タイミング</h4>
              <div class="adm-form">
                <Num label={layer.type === 'sound' ? '再生開始' : '表示開始'} unit="ms" v={layer.start} min={0} max={a.dur} step={50} on={(n) => setL('start', n)} />
                {layer.type !== 'sound' && <Num label="表示終了" unit="ms" v={layer.end} min={0} max={a.dur} step={50} on={(n) => setL('end', n)} />}
                {layer.type !== 'sound' && <Num label="フェードイン" unit="ms" v={layer.fadeIn} min={0} max={a.dur} step={50} on={(n) => setL('fadeIn', n)} />}
                {layer.type !== 'sound' && <Num label="フェードアウト" unit="ms" v={layer.fadeOut} min={0} max={a.dur} step={50} on={(n) => setL('fadeOut', n)} />}
                {layer.type === 'sound' && <Num label="音量" unit="0〜1" v={layer.volume} min={0} max={1} step={0.05} on={(n) => setL('volume', n)} />}
              </div>
              {layer.type !== 'sound' && <>
                <h4>位置・大きさ</h4>
                <div class="adm-form">
                  <Num label="位置X" unit="中央0・左−/右+ %" v={layer.x} min={-100} max={100} on={(n) => setL('x', n)} />
                  <Num label="位置Y" unit="中央0・上−/下+ %" v={layer.y} min={-100} max={100} on={(n) => setL('y', n)} />
                  {layer.type !== 'effect' && <Num label={layer.type === 'text' ? '文字の大きさ' : '幅'} unit="画面幅の%" v={layer.w} min={1} max={300} on={(n) => setL('w', n)} />}
                  <Num label="拡大率（開始）" unit="倍" v={layer.scaleFrom} min={0} max={10} step={0.05} on={(n) => setL('scaleFrom', n)} />
                  <Num label="拡大率（終了）" unit="倍" v={layer.scaleTo} min={0} max={10} step={0.05} on={(n) => setL('scaleTo', n)} />
                  <Num label="回転（開始）" unit="度" v={layer.rotateFrom} min={-3600} max={3600} on={(n) => setL('rotateFrom', n)} />
                  <Num label="回転（終了）" unit="度" v={layer.rotateTo} min={-3600} max={3600} on={(n) => setL('rotateTo', n)} />
                  <Num label="不透明度" unit="0〜1" v={layer.opacity} min={0} max={1} step={0.05} on={(n) => setL('opacity', n)} />
                </div>
                <h4>動き・光・揺れ</h4>
                <div class="adm-form">
                  <label>移動<select value={layer.move} onChange={(e) => setL('move', (e.target as HTMLSelectElement).value)}>{MOVE_JA.map(([k, l]) => <option value={k}>{l}</option>)}</select></label>
                  <label>動き方<select value={layer.ease} onChange={(e) => setL('ease', (e.target as HTMLSelectElement).value)}>{EASE_JA.map(([k, l]) => <option value={k}>{l}</option>)}</select></label>
                  {layer.move !== 'none' && layer.move !== 'zoomIn' && layer.move !== 'zoomOut' && <>
                    <Num label="移動量X" unit="%" v={layer.dx} min={-200} max={200} on={(n) => setL('dx', n)} />
                    <Num label="移動量Y" unit="%" v={layer.dy} min={-200} max={200} on={(n) => setL('dy', n)} />
                  </>}
                  <label class="adm-chk"><input type="checkbox" checked={!!layer.glow} onChange={(e) => setL('glow', (e.target as HTMLInputElement).checked ? '#ffd36a' : null)} />発光</label>
                  {layer.glow && <label>発光色<input type="color" value={layer.glow} onInput={(e) => setL('glow', (e.target as HTMLInputElement).value)} /></label>}
                  {layer.glow && <Num label="発光の強さ" unit="px" v={layer.glowSize} min={0} max={80} on={(n) => setL('glowSize', n)} />}
                  <Num label="揺れ" unit="0〜40" v={layer.shake} min={0} max={40} on={(n) => setL('shake', n)} />
                </div>
              </>}
            </>
          ) : <p class="adm-muted">左の一覧から素材を選ぶと、表示設定を数値で編集できます。</p>}
          <h4>基本情報</h4>
          <div class="adm-form">
            <label>アニメーション名（必須）<input value={a.name} maxLength={40} onInput={(e) => set('name', (e.target as HTMLInputElement).value)} /></label>
            <Num label="全体の長さ" unit="ms" v={a.dur} min={300} max={30000} step={100} on={(n) => set('dur', n)} />
            <label>背景色<input type="color" disabled={a.bgColor === '#00000000'} value={a.bgColor.length === 7 ? a.bgColor : '#000000'} onInput={(e) => set('bgColor', (e.target as HTMLInputElement).value)} /></label>
            <label class="adm-chk"><input type="checkbox" checked={a.bgColor === '#00000000'} onChange={(e) => set('bgColor', (e.target as HTMLInputElement).checked ? '#00000000' : '#000000', true)} />背景を透明にする（対局画面に重ねて表示）</label>
            <Num label="画面揺れ（冒頭）" unit="0〜40" v={a.shake} min={0} max={40} on={(n) => set('shake', n)} />
            <Num label="BGM音量" unit="0〜1" v={a.bgmVolume} min={0} max={1} step={0.05} on={(n) => set('bgmVolume', n)} />
            <label class="full">説明<textarea rows={2} maxLength={300} value={a.description} onInput={(e) => set('description', (e.target as HTMLTextAreaElement).value)} /></label>
            <div class="full an-chips"><span>使用可能レアリティ（未選択=すべて）</span>{p.rarities.map((r) => <label class="adm-chk"><input type="checkbox" checked={a.rarities.includes(r.id)} onChange={() => set('rarities', toggle(a.rarities, r.id))} /><b style={{ color: r.color }}>{r.label}</b></label>)}</div>
          </div>
          <div class="cs-slots">
            <AssetSlot label="サムネイル" kind="icon" value={a.thumb} onChange={(v) => set('thumb', v)} />
            <AssetSlot label="ロゴ" kind="logo" value={a.logo} onChange={(v) => set('logo', v)} />
            <AssetSlot label="メイン画像" kind="character" value={a.main} onChange={(v) => set('main', v)} />
            <AssetSlot label="背景画像" kind="background" value={a.bg} onChange={(v) => set('bg', v)} />
            <AssetSlot label="BGM" kind="bgm" audio value={a.bgm} onChange={(v) => set('bgm', v)} />
          </div>
          {a.kind === 'mahjong' ? <>
          <h4>演出アイテムの設定 <small class="adm-muted">（公開すると演出アイテムになり、ガチャ排出・配布・図鑑・装備の対象になります。自動では再生されません）</small></h4>
          <div class="adm-form">
            <label>アイコン（記号・絵文字）<input value={a.item.icon} maxLength={4} onInput={(e) => item('icon', (e.target as HTMLInputElement).value)} /></label>
            <label>アイコン色<input type="color" value={a.item.color.slice(0, 7)} onInput={(e) => item('color', (e.target as HTMLInputElement).value)} /></label>
            <label class="full">排出されるガチャ（プール）<select value={a.item.pool ?? ''} onChange={(e) => item('pool', (e.target as HTMLSelectElement).value)}>
              <option value="">指定しない（ガチャ管理の「排出対象」で個別に配置）</option>{fxPools.map(([k, l]) => <option value={k}>{l}（{k}）</option>)}</select></label>
            <p class="full adm-muted">プレイヤーは「演出」画面で所属の枠（{ITEM_CAT_JA.find(([k]) => k === a.item.category)?.[1] ?? '未選択'}）に装備すると、対局でその場面に再生されます。所持者がいる演出は、種類・所属・レアリティの変更と削除ができません。</p>
          </div>
          </> : <p class="adm-muted">ガチャ演出は「ガチャ管理」（開始・結果前・レアリティ別）、「レアリティ」「キャラクター」の登場アニメーションで選択できます。</p>}
        </div>
      </div>
      <Timeline a={a} sel={sel} t={pl.t} onSel={setSel} onSeek={(v) => pl.seekTo(v)} onBegin={() => snap(true)}
        onDrag={(id, v) => setA((cur: any) => ({ ...cur, layers: cur.layers.map((l: AnimLayer) => (l.id === id ? { ...l, ...v } : l)) }))}
        onMove={move} onCopy={copy} onRemove={remove} onToggle={(id) => layersOp(a.layers.map((x: AnimLayer) => (x.id === id ? { ...x, hidden: !x.hidden } : x)))} />
      <div class="adm-row">
        <button class="adm-btn primary" disabled={busy || !a.name.trim()} onClick={() => void save()}>{busy ? '保存中…' : '保存'}</button>
        <button class="adm-btn" onClick={p.onClose}>キャンセル</button>
      </div>
    </div></div>
  );
}

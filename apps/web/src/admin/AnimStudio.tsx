import { useEffect, useState } from 'preact/hooks';
import { showToast } from '../api';
import { A, Panel, confirmOp } from './AdminConsole';
import { AssetSlot } from './ContentStudio';
import { AnimPlayer, assetUrl, type AnimDef, type AnimLayer } from '../anim/AnimPlayer';

/**
 * アニメーション制作（D-061 / Phase 2）: 基本情報の登録と、数値入力による表示設定、ゲーム内と同じプレイヤーでのプレビュー。
 * 入力値の検証・素材の存在確認・権限確認はすべてサーバーで行う。
 */
const STATUS_JA: Record<string, string> = { draft: '下書き', published: '公開中', hidden: '非公開' };
const TYPE_JA: Record<string, string> = { image: '🖼 画像', text: '🔤 文字', effect: '✨ エフェクト', sound: '🔊 効果音' };
const EFFECT_JA: [string, string][] = [['flash', '閃光'], ['rays', '放射光'], ['rings', '波紋'], ['sparkle', 'きらめき'], ['darken', '暗転'], ['vignette', '周辺減光'], ['speedlines', '集中線']];
const MOVE_JA: [string, string][] = [['none', 'なし'], ['left', '左から入る'], ['right', '右から入る'], ['up', '下から上へ'], ['down', '上から下へ'], ['zoomIn', 'ズームイン'], ['zoomOut', 'ズームアウト'], ['custom', '指定量だけ移動']];
const EASE_JA: [string, string][] = [['easeOut', 'だんだん遅く'], ['easeIn', 'だんだん速く'], ['easeInOut', 'ゆっくり→速く→ゆっくり'], ['linear', '一定'], ['back', '少し行き過ぎて戻る'], ['bounce', '弾む']];
const ACTION_JA: [string, string][] = [['pon', 'ポン'], ['chi', 'チー'], ['kan', 'カン'], ['riichi', 'リーチ'], ['tsumo', 'ツモ'], ['ron', 'ロン'], ['special', '特殊役']];

let seq = 0;
const lid = () => `l${Date.now().toString(36).slice(-5)}${(seq++).toString(36)}`;
export function newLayer(type: AnimLayer['type'], dur: number, over: Partial<AnimLayer> = {}): AnimLayer {
  return { id: lid(), type, name: TYPE_JA[type].slice(2), asset: null, text: type === 'text' ? '文字' : '', effect: type === 'effect' ? 'flash' : null, color: '#ffffff',
    start: 0, end: dur, fadeIn: type === 'sound' ? 0 : 200, fadeOut: type === 'sound' ? 0 : 200, x: 0, y: 0, w: type === 'text' ? 40 : 50,
    scaleFrom: 1, scaleTo: 1, rotateFrom: 0, rotateTo: 0, opacity: 1, move: 'none', dx: 0, dy: 0, ease: 'easeOut', glow: null, glowSize: 16, shake: 0, volume: 1, hidden: false, ...over };
}
const EMPTY = () => ({ name: '', description: '', rarities: [] as string[], thumb: null, logo: null, main: null, bg: null, dur: 3000, bgColor: '#000000', bgm: null, bgmVolume: 0.6, shake: 0, layers: [] as AnimLayer[],
  auto: { on: false, actions: [] as string[], timing: 'start', priority: 0, random: true, gachas: [] as string[], chars: [] as string[] } });

export function AnimationsAdmin() {
  const [items, setItems] = useState<any[] | null>(null);
  const [rarities, setRarities] = useState<any[]>([]);
  const [edit, setEdit] = useState<any | null>(null);
  const [view, setView] = useState<any | null>(null);
  const [filter, setFilter] = useState('');
  const load = () => void A('/api/admin/animations').then((r) => r && setItems(r.items));
  useEffect(() => { load(); void A('/api/admin/rarities').then((r) => r && setRarities(r.items ?? r.rarities ?? [])); }, []);
  if (!items) return <p>読み込み中…</p>;
  const status = (a: any, s: string) => A(`/api/admin/animations/${a.id}/status`, { status: s }).then((r) => { if (r) { showToast(`${STATUS_JA[s]}にしました`); load(); } });
  const list = items.filter((a) => !filter || a.status === filter);
  return (
    <>
      <Panel title={`アニメーション制作（${items.length}件）`} right={<div class="adm-row">
        <select value={filter} onChange={(e) => setFilter((e.target as HTMLSelectElement).value)}><option value="">すべて</option>{Object.entries(STATUS_JA).map(([k, l]) => <option value={k}>{l}</option>)}</select>
        <button class="adm-btn primary" onClick={() => setEdit(EMPTY())}>＋ 新規アニメーション</button></div>}>
        <p class="adm-muted">素材（画像・文字・エフェクト・効果音）を重ね、表示時間・位置・大きさ・動きを数値で指定して演出を作れます。プレビューはゲーム内と同じプレイヤーで再生します。</p>
        {!list.length ? <p class="adm-muted">まだありません。「＋ 新規アニメーション」から作成してください。</p> : (
          <div class="cs-chars">{list.map((a) => (
            <div class={`cs-char st-${a.status}`}>
              <div class="cs-char-img an-thumb" style={{ background: a.bgColor }}>{a.thumb || a.main || a.logo || a.bg ? <img src={assetUrl(a.thumb ?? a.main ?? a.logo ?? a.bg)} alt="" loading="lazy" /> : <span>🎬</span>}</div>
              <b>{a.name}</b>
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

/** 再生・一時停止・シークつきプレビュー */
function PreviewBox(p: { a: AnimDef }) {
  const [playing, setPlaying] = useState(true);
  const [sound, setSound] = useState(false);
  const [t, setT] = useState(0);
  const [seek, setSeek] = useState<{ t: number; k: number } | undefined>();
  const [loop, setLoop] = useState(true);
  return (
    <div class="an-preview">
      <AnimPlayer anim={p.a} control={{ playing, seek }} loop={loop} sound={sound} onTime={setT} onDone={() => setPlaying(false)} class="an-stage" />
      <div class="adm-row an-ctl">
        <button class="adm-btn sm primary" onClick={() => setPlaying(!playing)} aria-label={playing ? '一時停止' : '再生'}>{playing ? '❚❚' : '▶'}</button>
        <button class="adm-btn sm" onClick={() => { setSeek({ t: 0, k: Date.now() }); setPlaying(true); }}>⏮ 最初から</button>
        <input type="range" min={0} max={p.a.dur} step={10} value={t} aria-label="再生位置" onInput={(e) => { setPlaying(false); setSeek({ t: Number((e.target as HTMLInputElement).value), k: Date.now() }); }} />
        <span class="an-time">{(t / 1000).toFixed(2)} / {(p.a.dur / 1000).toFixed(2)}秒</span>
        <label class="adm-chk"><input type="checkbox" checked={loop} onChange={(e) => setLoop((e.target as HTMLInputElement).checked)} />繰り返し</label>
        <label class="adm-chk"><input type="checkbox" checked={sound} onChange={(e) => setSound((e.target as HTMLInputElement).checked)} />音を出す</label>
      </div>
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
  const [a, setA] = useState<any>({ ...EMPTY(), ...p.a, auto: { ...EMPTY().auto, ...p.a.auto } });
  const [sel, setSel] = useState<string | null>(a.layers[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setA({ ...a, [k]: v });
  const auto = (k: string, v: unknown) => setA({ ...a, auto: { ...a.auto, [k]: v } });
  const layer = a.layers.find((l: AnimLayer) => l.id === sel) as AnimLayer | undefined;
  const setL = (k: keyof AnimLayer, v: unknown) => setA({ ...a, layers: a.layers.map((l: AnimLayer) => (l.id === sel ? { ...l, [k]: v } : l)) });
  const add = (l: AnimLayer) => { setA({ ...a, layers: [...a.layers, l] }); setSel(l.id); };
  const move = (i: number, d: number) => { const ls = [...a.layers]; const j = i + d; if (j < 0 || j >= ls.length) return; [ls[i], ls[j]] = [ls[j], ls[i]]; set('layers', ls); };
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
    if (r) { showToast(p.a.id ? '保存しました' : '作成しました（下書き）'); p.onSaved(); }
  };
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <div class="adm-modal" onClick={p.onClose}><div class="adm-dialog cs-wide an-editor" onClick={(e) => e.stopPropagation()}>
      <h3>{p.a.id ? `アニメーション編集（ID: ${p.a.id}）` : '新規アニメーション'}</h3>
      <div class="an-cols">
        <div class="an-left">
          <PreviewBox a={a} />
          <h4>素材（レイヤー）<small class="adm-muted"> 下にあるほど手前に表示</small></h4>
          <div class="adm-row">
            <button class="adm-btn sm" onClick={() => add(newLayer('image', a.dur))}>＋画像</button>
            <button class="adm-btn sm" onClick={() => add(newLayer('text', a.dur))}>＋文字</button>
            <button class="adm-btn sm" onClick={() => add(newLayer('effect', a.dur))}>＋エフェクト</button>
            <button class="adm-btn sm" onClick={() => add(newLayer('sound', a.dur, { end: 0 }))}>＋効果音</button>
          </div>
          <div class="adm-row">
            <span class="adm-muted">基本画像から配置:</span>
            <button class="adm-btn sm" onClick={() => preset('bg')}>背景</button>
            <button class="adm-btn sm" onClick={() => preset('main')}>メイン</button>
            <button class="adm-btn sm" onClick={() => preset('logo')}>ロゴ</button>
          </div>
          <ul class="an-layers">{a.layers.map((l: AnimLayer, i: number) => (
            <li class={l.id === sel ? 'on' : ''}>
              <button class="an-lname" onClick={() => setSel(l.id)}>{TYPE_JA[l.type].slice(0, 2)} {l.name}<small>{(l.start / 1000).toFixed(1)}〜{(l.end / 1000).toFixed(1)}s</small></button>
              <button class="adm-btn sm" aria-label="表示切替" onClick={() => set('layers', a.layers.map((x: AnimLayer) => (x.id === l.id ? { ...x, hidden: !x.hidden } : x)))}>{l.hidden ? '🚫' : '👁'}</button>
              <button class="adm-btn sm" aria-label="奥へ" onClick={() => move(i, -1)}>↑</button>
              <button class="adm-btn sm" aria-label="手前へ" onClick={() => move(i, 1)}>↓</button>
              <button class="adm-btn sm red" aria-label="削除" onClick={() => { set('layers', a.layers.filter((x: AnimLayer) => x.id !== l.id)); if (sel === l.id) setSel(null); }}>✕</button>
            </li>))}</ul>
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
            <label>背景色<input type="color" value={a.bgColor.length === 7 ? a.bgColor : '#000000'} onInput={(e) => set('bgColor', (e.target as HTMLInputElement).value)} /></label>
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
          <h4>麻雀アクションへの自動挿入 <small class="adm-muted">（設定は保存されます。対局への反映は次の段階で有効になります）</small></h4>
          <div class="adm-form">
            <label class="adm-chk"><input type="checkbox" checked={a.auto.on} onChange={(e) => auto('on', (e.target as HTMLInputElement).checked)} />自動挿入を使う</label>
            <div class="full an-chips">{ACTION_JA.map(([k, l]) => <label class="adm-chk"><input type="checkbox" checked={a.auto.actions.includes(k)} onChange={() => auto('actions', toggle(a.auto.actions, k))} />{l}</label>)}</div>
            <label>タイミング<select value={a.auto.timing} onChange={(e) => auto('timing', (e.target as HTMLSelectElement).value)}><option value="start">アクション開始時に重ねる</option><option value="replace">標準演出と置き換える</option></select></label>
            <Num label="優先順位" unit="大きいほど優先" v={a.auto.priority} min={-1000} max={1000} on={(n) => auto('priority', n)} />
            <label class="adm-chk"><input type="checkbox" checked={a.auto.random} onChange={(e) => auto('random', (e.target as HTMLInputElement).checked)} />同順位はランダム</label>
          </div>
        </div>
      </div>
      <div class="adm-row">
        <button class="adm-btn primary" disabled={busy || !a.name.trim()} onClick={() => void save()}>{busy ? '保存中…' : '保存'}</button>
        <button class="adm-btn" onClick={p.onClose}>キャンセル</button>
      </div>
    </div></div>
  );
}

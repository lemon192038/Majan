import { useEffect, useState } from 'preact/hooks';
import { api, call, catalog, me, newKey, refreshMe, showToast, refreshCatalogSoon } from '../api';
import { Modal, Seg } from '../components/ui';
import { GachaController } from '../gacha/GachaController';
import { GachaResultManager } from '../gacha/GachaResultManager';
import { GachaAudioManager } from '../gacha/GachaAudioManager';
import type { PullRequest } from '../gacha/types';
import { ActionFxPlayer, FxIcon } from '../actionfx/ActionFxPlayer';
import { FX_CATEGORIES, FX_WORD, FxCategory, FxDef, fxGet, fxKindLabel, fxList } from '../actionfx/data';
import { StickView } from '../actionfx/StickView';

const RAR = ['LR', 'UR', 'SSR', 'SR', 'R', 'N'];
type Tab = 'gacha' | 'book' | 'equip' | 'exchange' | 'history';

/** 麻雀アクション演出：ガチャ・図鑑・装備・交換所・履歴 */
export function ActionFxScreen() {
  useEffect(() => refreshCatalogSoon(), []); // 公開直後の演出を反映
  const cat = catalog.value;
  const [tab, setTab] = useState<Tab>('gacha');
  const [st, setSt] = useState<any>(null);
  const [fcat, setFcat] = useState<FxCategory>('pon');
  const [preview, setPreview] = useState<FxDef | null>(null);
  const [gacha, setGacha] = useState<PullRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ label: string; run: () => void } | null>(null);
  const [rates, setRates] = useState(false);
  const [hist, setHist] = useState<any[] | null>(null);
  const [gstate, setGstate] = useState<any>(null);
  const [pending, setPending] = useState(() => GachaResultManager.pending());
  const load = () => Promise.all([call(api('/api/actionfx')).then((s) => s && setSt(s)), call(api('/api/gacha/state')).then((s) => s && setGstate(s))]);
  useEffect(() => { void load(); }, []);
  useEffect(() => { if (tab === 'history') void call(api('/api/actionfx/history')).then((h) => h && setHist(h)); }, [tab]);
  const fxBanners: any[] = (cat?.banners ?? []).filter((b: any) => b.kind === 'actionfx');
  const [bid, setBid] = useState<string>('');
  const banner = fxBanners.find((b) => b.id === bid) ?? fxBanners.find((b) => b.id === 'actionfx') ?? fxBanners[0];
  if (!st || !banner || !gstate) return <div class="page">読み込み中…</div>;
  const owned = new Set<string>(st.owned);
  const isOwned = (f: FxDef) => f.acquisition === 'default' || owned.has(f.id);
  const list = fxList();
  const inCat = (c: FxCategory) => list.filter((f) => f.category === c).sort((a, b) => (a.acquisition === 'default' ? -1 : b.acquisition === 'default' ? 1 : RAR.indexOf(a.rarity) - RAR.indexOf(b.rarity)));
  const gachaTotal = list.filter((f) => f.acquisition === 'gacha');
  const poolOf = (f: FxDef) => f.pool ?? 'actionfx';
  // 排出対象はサーバーが返すガチャの提供一覧を優先（排出対象を個別指定したガチャ・管理者作成の麻雀演出を含む, D-071）
  const listed = new Set<string>((banner.items ?? []).map((it: any) => it.itemId));
  const bannerItems = listed.size ? gachaTotal.filter((f) => listed.has(f.id)) : gachaTotal.filter((f) => poolOf(f) === banner.pool && f.published !== false);
  const bannerOwned = bannerItems.filter((f) => owned.has(f.id)).length;
  const perCat = Math.round(bannerItems.length / Math.max(1, new Set(bannerItems.map((f) => f.category)).size));
  const pity = st.pools?.[banner.pool] ?? { sinceLr: 0, sinceUr: 0 };
  const limited = banner.pool !== 'actionfx';
  /** 交換所: 期間限定の演出はそのガチャの開催中のみ */
  const exchangeable = (f: FxDef) => poolOf(f) === 'actionfx' || fxBanners.some((b) => b.pool === poolOf(f));
  const ownedCount = gachaTotal.filter((f) => owned.has(f.id)).length;
  const freeUsed = !banner.freeDaily || gstate.freeUsed.includes(banner.id);

  const pull = (count: 1 | 10, free = false) => {
    if (busy || gacha) return;
    GachaAudioManager.unlock();
    setBusy(true);
    setGacha({ bannerId: banner.id, count, free, key: newKey() });
  };
  const equip = async (f: FxDef) => {
    const r = await call(api('/api/actionfx/equip', { category: f.category, itemId: f.id }));
    if (r) { setSt({ ...st, loadout: r.loadout }); showToast(`${fxKindLabel(f.category)}「${f.name}」を装備しました`); }
  };
  const exchange = (f: FxDef) => setConfirm({
    label: `「${f.name}」(${FX_WORD[f.category]}・${f.rarity}) を演出P ${cat.actionFx.exchange[f.rarity]} で交換しますか？`,
    run: async () => { if (await call(api('/api/actionfx/exchange', { itemId: f.id }))) { showToast('交換しました'); void load(); } },
  });

  const grid = (fs: FxDef[], onPick: (f: FxDef) => void, extra?: (f: FxDef) => any) => (
    <div class="afx-list">{fs.map((f) => {
      const o = isOwned(f);
      const eq = st.loadout[f.category] === f.id;
      return (
        <button class={`afx-cell r-${f.rarity} ${o ? '' : 'locked'} ${eq ? 'eq' : ''}`} onClick={() => onPick(f)} data-id={f.id}>
          <FxIcon fx={f} locked={!o} />
          <span class={`rar ${f.rarity}`}>{f.acquisition === 'default' ? '標準' : f.rarity}</span>
          <span class="nm">{o ? f.name : '？？？'}</span>
          {eq && <span class="chip ok">装備中</span>}
          {extra?.(f)}
        </button>
      );
    })}</div>
  );

  return (
    <div class="page afx-page">
      <div class="row" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <Seg value={tab} options={[['gacha', 'ガチャ'], ['book', '図鑑'], ['equip', '装備'], ['exchange', '交換所'], ['history', '履歴']]} onChange={setTab} />
        <span class="spacer" /><span class="cc">{(me.value?.cc ?? 0).toLocaleString()} CC</span><span class="cc">演出P {st.fp.toLocaleString()}</span>
      </div>
      <p class="muted">ポン・チー・カン・ツモ・ロン・リーチ・その他（役満・数え役満の和了）の演出と、リーチ時の供託棒スキンを変更できます。演出は見た目だけで、対局の有利不利・牌・点数には一切影響しません。</p>

      {tab === 'gacha' && pending && !gacha && <div class="panel g-pending"><b>受け取っていない募集結果があります</b><p class="muted">結果はサーバーで保護されています。</p><button class="btn primary" onClick={() => { GachaAudioManager.unlock(); setBusy(true); setGacha({ bannerId: pending.bannerId, count: pending.count, free: pending.free, key: pending.key }); }}>結果を表示</button></div>}
      {tab === 'gacha' && (
        <>
        {fxBanners.length > 1 && <div class="row afx-banner-tabs" style={{ marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>{fxBanners.map((b) => <button class={`btn small ${b.id === banner.id ? 'primary' : ''}`} onClick={() => setBid(b.id)}>{b.name}{b.endAt && <span class="chip warn" style={{ marginLeft: 6 }}>期間限定</span>}</button>)}</div>}
        <div class={`panel afx-banner ${limited ? 'afx-limited' : ''}`} data-banner={banner.id}>
          <div class="row"><h2 style={{ margin: 0 }}>{banner.name}</h2><span class="spacer" /><button class="btn small" onClick={() => setRates(true)}>提供割合</button></div>
          {banner.endAt && <p class="afx-period">開催期間: 〜 {banner.endAt.replace(/-/g, '/')} 23:59（日本時間）。期間終了後は募集・交換できません（入手済みの演出は引き続き使えます）。</p>}
          <p class="muted">全{bannerItems.length}種（{new Set(bannerItems.map((f) => f.category)).size === 1 ? fxKindLabel(bannerItems[0]?.category ?? 'stick') : `各カテゴリ${perCat}種`}）／ 所持 {bannerOwned}/{bannerItems.length} ／ 10回募集の最後の1枠はSR以上確定</p>
          <p class="muted">天井: UR以上 {banner.pity.ur}回（あと{banner.pity.ur - pity.sinceUr}回）{banner.pity.lr ? <>／ LR {banner.pity.lr}回（あと{banner.pity.lr - pity.sinceLr}回）</> : null}。重複した演出は演出P（N{cat.actionFx.dupPoints.N} / R{cat.actionFx.dupPoints.R} / SR{cat.actionFx.dupPoints.SR} / SSR{cat.actionFx.dupPoints.SSR} / UR{cat.actionFx.dupPoints.UR} / LR{cat.actionFx.dupPoints.LR}）に変換されます。</p>
          <div class="afx-showcase">{RAR.map((r) => { const f = bannerItems.find((x) => x.rarity === r); return f ? <button class="afx-mini" onClick={() => setPreview(f)}><FxIcon fx={f} size={44} /><span class={`rar ${r}`}>{r}</span></button> : null; })}</div>
          <div class="row">
            {banner.freeDaily && <button class="btn primary" disabled={busy || freeUsed} onClick={() => pull(1, true)}>{freeUsed ? '本日の無料募集済み' : '無料で1回募集'}</button>}
            <button class="btn" disabled={busy} onClick={() => setConfirm({ label: `${banner.costSingle} CC で1回募集しますか？`, run: () => pull(1) })}>1回募集 {banner.costSingle} CC</button>
            <button class="btn primary" disabled={busy} onClick={() => setConfirm({ label: `${banner.costTen} CC で10回募集しますか？`, run: () => pull(10) })}>10回募集 {banner.costTen} CC</button>
          </div>
        </div>
        </>
      )}

      {(tab === 'book' || tab === 'equip' || tab === 'exchange') && (
        <div class="row" style={{ marginBottom: 8 }}>
          <Seg value={fcat} options={FX_CATEGORIES.map((c) => [c, FX_WORD[c]] as [FxCategory, string])} onChange={setFcat} />
          {tab === 'book' && <span class="muted">　{FX_WORD[fcat]}: {inCat(fcat).filter((f) => f.acquisition === 'gacha' && owned.has(f.id)).length}/{inCat(fcat).filter((f) => f.acquisition === 'gacha').length} ／ 全体 {ownedCount}/{gachaTotal.length}</span>}
        </div>
      )}
      {tab === 'book' && <div class="panel">{grid(inCat(fcat), setPreview)}</div>}
      {tab === 'equip' && (
        <>
          <div class="panel afx-loadout">{FX_CATEGORIES.map((c) => { const f = fxGet(st.loadout[c]) ?? inCat(c)[0]; return (
            <button class={`afx-slot ${c === fcat ? 'on' : ''}`} onClick={() => setFcat(c)}><b>{FX_WORD[c]}</b>{f && <FxIcon fx={f} size={40} />}<span class="nm">{f?.name}</span></button>); })}</div>
          <div class="panel"><p class="muted">タップでプレビュー、「装備」で{fxKindLabel(fcat)}を変更します（次の対局から反映。進行中の対局には影響しません）。</p>
            {grid(inCat(fcat).filter(isOwned), setPreview, (f) => st.loadout[f.category] !== f.id && <span class="btn small" role="button" onClick={(e) => { e.stopPropagation(); void equip(f); }}>装備</span>)}
          </div>
        </>
      )}
      {tab === 'exchange' && (
        <div class="panel"><h2>演出P交換所</h2>
          <p class="muted">所持 演出P {st.fp.toLocaleString()}。必要P: N{cat.actionFx.exchange.N} / R{cat.actionFx.exchange.R} / SR{cat.actionFx.exchange.SR} / SSR{cat.actionFx.exchange.SSR} / UR{cat.actionFx.exchange.UR} / LR{cat.actionFx.exchange.LR}</p>
          {grid(inCat(fcat).filter((f) => f.acquisition === 'gacha' && !owned.has(f.id) && exchangeable(f)), setPreview, (f) => <span class={`btn small ${st.fp < cat.actionFx.exchange[f.rarity] ? 'disabled' : ''}`} role="button" onClick={(e) => { e.stopPropagation(); if (st.fp >= cat.actionFx.exchange[f.rarity]) exchange(f); }}>{cat.actionFx.exchange[f.rarity]} P</span>)}
        </div>
      )}
      {tab === 'history' && (
        <div class="panel"><h2>演出ガチャ履歴</h2>
          {!hist ? <p>読み込み中…</p> : !hist.length ? <p class="muted">まだ履歴がありません。</p> : (
            <table class="stats"><tr><th>日時</th><th>回数</th><th>CC</th><th>結果</th></tr>
              {hist.map((h) => <tr><td>{new Date(h.at).toLocaleString()}</td><td>{h.count}</td><td>{h.cost}</td>
                <td>{h.results.map((r: any) => { const f = fxGet(r.itemId); return <span class={`rar ${r.rarity}`} title={f?.name} style={{ marginRight: 4 }}>{f?.icon}{r.isNew ? '🆕' : ''}</span>; })}</td></tr>)}
            </table>)}
        </div>
      )}

      {preview && (
        <Modal title={`${fxKindLabel(preview.category)}：${isOwned(preview) ? preview.name : '？？？'}`} onClose={() => setPreview(null)}>
          <FxPreview fx={preview} />
          <p><span class={`rar ${preview.rarity}`}>{preview.acquisition === 'default' ? '標準' : preview.rarity}</span>　入手: {preview.acquisition === 'default' ? '初期所持' : poolOf(preview) === 'actionfx' ? 'アクション演出募集・演出P交換所' : `${(cat.banners.find((b: any) => b.pool === poolOf(preview))?.name ?? '期間限定ガチャ')}（期間限定）・開催中の演出P交換所`}　<span class="muted">v{preview.version}</span></p>
          {!isOwned(preview) && <p class="muted">未所持の演出もプレビューできます（装備は所持後）。</p>}
          {isOwned(preview) && st.loadout[preview.category] !== preview.id && <button class="btn primary" onClick={() => { void equip(preview); setPreview(null); }}>この演出を装備</button>}
        </Modal>
      )}
      {confirm && <Modal title="確認" onClose={() => setConfirm(null)}><p>{confirm.label}</p><div class="row"><button class="btn primary" onClick={() => { confirm.run(); setConfirm(null); }}>はい</button><button class="btn" onClick={() => setConfirm(null)}>キャンセル</button></div></Modal>}
      {rates && <Modal title={`提供割合：${banner.name}`} onClose={() => setRates(false)}>
        <table class="stats"><tr><th>レアリティ</th><th>通常枠</th><th>確定枠（10回目）</th><th>種類</th></tr>
          {RAR.map((r) => <tr><td class={`rar ${r}`}>{r}</td><td>{banner.rates[r] ?? 0}%</td><td>{banner.guaranteedRates[r] ?? 0}%</td><td>{gachaTotal.filter((f) => f.rarity === r).length}</td></tr>)}</table>
        <h3>個別の提供割合</h3>
        <table class="stats">{banner.items.map((it: any) => { const f = fxGet(it.itemId); return <tr><td class={`rar ${it.rarity}`}>{it.rarity}</td><td>{f ? `${FX_WORD[f.category]}：${f.name}` : it.itemId}</td><td>{it.rate.toFixed(3)}%</td><td class="muted">{it.guaranteedRate ? `確定枠 ${it.guaranteedRate.toFixed(3)}%` : ''}</td></tr>; })}</table>
        <p class="muted">天井到達時はUR以上（UR:LR = 通常枠の比率）またはLRが確定します。表示確率はサーバーの抽選設定と同一です。</p>
      </Modal>}
      {gacha && <GachaController req={gacha} cat={cat}
        onSettled={() => { void refreshMe(); void load(); }}
        onClose={() => { setGacha(null); setBusy(false); setPending(GachaResultManager.pending()); }} />}
    </div>
  );
}

/** 供託棒スキンのプレビュー（卓に置く動きを再現） */
export function StickPreview(p: { fx: FxDef }) {
  const [n, setN] = useState(0);
  return (
    <div>
      <div class="stick-stage" onClick={() => setN((x) => x + 1)}>
        <StickView key={n} skin={p.fx.stick} class="drop" label={p.fx.name} />
        <span class="ss-tile">リーチ宣言時に卓へ置かれる棒の見た目です</span>
      </div>
      <div class="row" style={{ marginTop: 6 }}><button class="btn small" onClick={() => setN((x) => x + 1)}>▶ 置き直す</button></div>
    </div>
  );
}

/** プレビュー（対局と同じプレイヤー・同じデータで再生） */
function FxPreview(p: { fx: FxDef }) {
  if (p.fx.category === 'stick') return <StickPreview fx={p.fx} />;
  return <FxPlayPreview fx={p.fx} />;
}

function FxPlayPreview(p: { fx: FxDef }) {
  const [n, setN] = useState(0);
  const [mode, setMode] = useState<'seat' | 'full'>(p.fx.category === 'tsumo' || p.fx.category === 'ron' ? 'full' : 'seat');
  const [mul, setMul] = useState(1);
  const charId = me.value?.profile?.main_character_id;
  return (
    <div>
      <div class={`afx-stage mode-${mode}`} onClick={() => setN((x) => x + 1)}>
        <div class="afx-stage-felt" />
        <ActionFxPlayer key={`${p.fx.id}:${n}:${mode}:${mul}`} fx={p.fx} mode={mode === 'full' ? 'preview' : 'seat'} pos={mode === 'seat' ? 'bottom' : undefined} mul={mul} charId={charId} name={me.value?.account?.display_name} />
      </div>
      <div class="row" style={{ marginTop: 6, gap: 6, flexWrap: 'wrap' }}>
        <button class="btn small" onClick={() => setN((x) => x + 1)}>▶ もう一度</button>
        <Seg value={mode} options={[['seat', '対局（席）'], ['full', '全画面']]} onChange={setMode} />
        <Seg value={mul} options={[[1, '標準'], [0.6, '高速'], [0.3, '最速']]} onChange={setMul} />
      </div>
    </div>
  );
}

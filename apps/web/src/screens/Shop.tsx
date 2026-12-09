import { useEffect, useState } from 'preact/hooks';
import { api, call, catalog, newKey, refreshMe, settings, sfx, showToast } from '../api';
import { Chara, Modal, Seg } from '../components/ui';
import { useInventory } from './Collection';
import { GachaController } from '../gacha/GachaController';
import { go } from '../nav';
import { GachaResultManager } from '../gacha/GachaResultManager';
import { GachaAudioManager } from '../gacha/GachaAudioManager';
import type { PullRequest } from '../gacha/types';

const RAR_ORDER = ['LR', 'UR', 'SSR', 'SR', 'R', 'N'];

export function Shop() {
  const cat = catalog.value;
  const [tab, setTab] = useState<'gacha' | 'shop' | 'exchange'>('gacha');
  const { inv, owns, reload } = useInventory();
  const [state, setState] = useState<any>(null);
  const [rates, setRates] = useState<any>(null);
  const [gacha, setGacha] = useState<PullRequest | null>(null);
  const [pending, setPending] = useState(() => GachaResultManager.pending());
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ label: string; run: () => void } | null>(null);
  const loadState = () => call(api('/api/gacha/state')).then((s) => s && setState(s));
  useEffect(() => { void loadState(); }, []);
  if (!inv || !state) return <div class="page">読み込み中…</div>;

  // 募集: 演出コントローラーを開く（抽選はサーバーで確定。演出は結果に従うだけ）
  const pull = (bannerId: string, count: 1 | 10, free = false) => {
    if (busy || gacha) return;
    GachaAudioManager.unlock();
    setBusy(true);
    setGacha({ bannerId, count, free, key: newKey() });
  };
  const resume = () => { if (!pending || gacha) return; GachaAudioManager.unlock(); setBusy(true); setGacha({ bannerId: pending.bannerId, count: pending.count, free: pending.free, key: pending.key }); };
  const buy = (type: string, id: string, price: number, name: string) => setConfirm({
    label: `${name} を ${price.toLocaleString()} CC で購入しますか？`,
    run: async () => { if (await call(api('/api/shop/buy', { itemType: type, itemId: id, idempotencyKey: newKey() }))) { showToast('購入しました'); void refreshMe(); void reload(); } },
  });
  const nameOf = (b: any, id: string) => (b.kind === 'character' ? cat.characters.find((c: any) => c.id === id)?.name : (() => { const c = cat.costumes.find((x: any) => x.id === id); return `${cat.characters.find((x: any) => x.id === c?.characterId)?.name}「${c?.name}」`; })());

  return (
    <div class="page">
      <div class="row" style={{ marginBottom: 10 }}>
        <Seg value={tab} options={[['gacha', '募集（ガチャ）'], ['shop', 'ショップ'], ['exchange', '交換所']]} onChange={setTab} />
        <span class="spacer" /><span class="cc">交換P {inv.ep.toLocaleString()}</span>
      </div>
      <p class="muted">CC（クロニクルコイン）はプレイで獲得する唯一の通貨です。現金での購入・換金・譲渡はできません。</p>
      {tab === 'gacha' && pending && !gacha && <div class="panel g-pending"><b>受け取っていない募集結果があります</b><p class="muted">通信の切断などで表示できなかった募集です。結果はサーバーで保護されています。</p><button class="btn primary" onClick={resume}>結果を表示</button></div>}
      {tab === 'gacha' && <div class="panel afx-link" style={{ background: 'linear-gradient(135deg,#5a1a3a,#2a1a5c)' }}><div class="row"><div><h2 style={{ margin: 0 }}>アクション演出募集</h2><p class="muted" style={{ margin: '4px 0 0' }}>ポン・チー・カン・ツモ・ロン・リーチの演出と、供託棒スキン（供託棒ガチャ）。図鑑・装備・交換所もこちら。</p>{cat.banners.some((b: any) => b.kind === 'actionfx' && b.endAt) && <p style={{ margin: '4px 0 0', color: '#ffd9a0', fontWeight: 600 }}>期間限定「{cat.banners.find((b: any) => b.kind === 'actionfx' && b.endAt).name}」開催中（〜{cat.banners.find((b: any) => b.kind === 'actionfx' && b.endAt).endAt.replace(/-/g, '/')}）</p>}</div><span class="spacer" /><button class="btn primary" onClick={() => go('/actionfx')}>開く</button></div></div>}
      {tab === 'gacha' && cat.banners.filter((b: any) => b.kind !== 'actionfx').map((b: any) => {
        const pool = state.pools.find((p: any) => p.pool === b.pool) ?? { since_lr: 0, since_ur: 0 };
        const freeUsed = state.freeUsed.includes(b.id);
        const left = (x: any) => (x.limit ? x.limit - (state.used?.[x.id] ?? 0) : Infinity);
        return (
          <div class={`panel${b.image ? ' gb-has-img' : ''}`} style={{ background: 'linear-gradient(135deg,#3b2470,#1a1f5c)' }}>
            {b.image && <img class="gb-img" src={`/api/assets/${b.image}`} alt="" loading="lazy" />}
            <div class="row">{b.logo ? <img class="gb-logo" src={`/api/assets/${b.logo}`} alt={b.name} /> : <h2 style={{ margin: 0 }}>{b.name}</h2>}<span class="spacer" /><button class="btn small" onClick={() => setRates(b)}>提供割合</button></div>
            {b.description && <p class="gb-desc">{b.description}</p>}
            <p class="muted">開催期間: {period(b.startAt)} 〜 {b.endAt ? period(b.endAt, true) : '常設'} ／ 10回募集の最後の1枠は{guarMin(b)}以上確定</p>
            {b.limit && <p class="muted">1人{b.limit}回まで（残り{Math.max(0, b.limit - (state.used?.[b.id] ?? 0))}回）</p>}
            <p class="muted">天井: {b.pity.ur ? `UR以上 ${b.pity.ur}回（あと${b.pity.ur - pool.since_ur}回）` : ''}{b.pity.lr ? ` ／ LR ${b.pity.lr}回（あと${b.pity.lr - pool.since_lr}回）` : ''}（天井カウントは開催終了後も引き継がれます）</p>
            <div class="row">
              {b.freeDaily && <button class="btn primary" disabled={busy || freeUsed || left(b) < 1} onClick={() => pull(b.id, 1, true)}>{freeUsed ? '本日の無料募集済み' : '無料で1回募集'}</button>}
              <button class="btn" disabled={busy || left(b) < 1} onClick={() => setConfirm({ label: `${b.costSingle} CC で1回募集しますか？`, run: () => pull(b.id, 1) })}>1回募集 {b.costSingle} CC</button>
              <button class="btn primary" disabled={busy || left(b) < 10} onClick={() => setConfirm({ label: `${b.costTen} CC で10回募集しますか？`, run: () => pull(b.id, 10) })}>10回募集 {b.costTen} CC</button>
            </div>
          </div>
        );
      })}
      {tab === 'shop' && (
        <>
          <div class="panel"><h2>キャラクター（直接交換）</h2><div class="grid">
            {cat.characters.filter((c: any) => c.releaseStatus !== 'hidden' || owns('character', c.id)).map((c: any) => <div><Chara id={c.id} h={120} locked={!owns('character', c.id)} />
              {owns('character', c.id) ? <span class="chip ok">所持</span> : <button class="btn small" onClick={() => buy('character', c.id, cat.prices.character[c.rarity], c.name)}>{cat.prices.character[c.rarity].toLocaleString()} CC</button>}</div>)}
          </div></div>
          <div class="panel"><h2>衣装</h2><div class="grid">
            {cat.costumes.filter((c: any) => c.acquisition === 'gacha' || c.acquisition === 'shop').map((c: any) => {
              const ch = cat.characters.find((x: any) => x.id === c.characterId);
              return <div class="panel"><b>{ch.name}「{c.name}」</b> <span class={`rar ${c.rarity}`}>{c.rarity}</span><br />
                {owns('costume', c.id) ? <span class="chip ok">所持</span> : !owns('character', c.characterId) ? <span class="muted">キャラ未所持</span> : <button class="btn small" onClick={() => buy('costume', c.id, cat.prices.costume[c.rarity], c.name)}>{cat.prices.costume[c.rarity].toLocaleString()} CC</button>}</div>;
            })}
          </div></div>
          <div class="panel"><h2>装飾・スタンプ</h2><div class="grid">
            {cat.cosmetics.filter((c: any) => !c.initial).map((c: any) => <div class="panel" style={{ background: c.color ? `linear-gradient(135deg, ${c.color}, #1a1f5c)` : undefined }}><b>{c.name}</b><br />
              {owns(c.type, c.id) ? <span class="chip ok">所持</span> : <button class="btn small" onClick={() => buy(c.type, c.id, c.price, c.name)}>{c.price.toLocaleString()} CC</button>}</div>)}
          </div></div>
        </>
      )}
      {tab === 'exchange' && (cat.bannerExchanges ?? []).map((x: any) => {
        const bal = inv.bp?.[x.bannerId] ?? 0;
        const list = cat.characters.filter((c: any) => x.items.includes(c.id));
        return (
          <div class="panel"><h2>{x.name}<span class="spacer" /> <span class="cc">{x.name} {bal.toLocaleString()}</span></h2>
            <p class="muted">「{x.bannerName}」で重複したキャラクターは{x.name}になります（N100 / R200 / SR400 / SSR800 / UR1500 / LR2500{x.outsiderMult !== 1 ? `。このガチャ専用キャラ以外の重複は${x.outsiderMult}倍` : ''}）。{x.name}はこのガチャのキャラクターとの交換に使えます。</p>
            <div class="grid">{list.map((c: any) => <div><Chara id={c.id} h={120} locked={!owns('character', c.id)} />
              {owns('character', c.id) ? <span class="chip ok">所持</span> : <button class="btn small" disabled={bal < cat.prices.exchange[c.rarity]} onClick={() => setConfirm({ label: `${c.name} を${x.name} ${cat.prices.exchange[c.rarity]} で交換しますか？`, run: async () => { if (await call(api('/api/gacha/exchange', { bannerId: x.bannerId, characterId: c.id }))) { showToast('交換しました'); void reload(); } } })}>{cat.prices.exchange[c.rarity]} P</button>}</div>)}</div>
            {!list.length && <p class="muted">交換できるキャラクターはまだありません。</p>}
          </div>
        );
      })}
      {tab === 'exchange' && (
        <div class="panel"><h2>交換所（重複交換ポイント）</h2>
          <p class="muted">ガチャで重複したキャラクター・衣装は交換ポイントに変換されます（N100 / R200 / SR400 / SSR800 / UR1500 / LR2500）。</p>
          <div class="grid">{cat.characters.filter((c: any) => !owns('character', c.id) && c.releaseStatus !== 'hidden').map((c: any) => <div><Chara id={c.id} h={120} />
            <button class="btn small" disabled={inv.ep < cat.prices.exchange[c.rarity]} onClick={() => setConfirm({ label: `${c.name} を交換P ${cat.prices.exchange[c.rarity]} で交換しますか？`, run: async () => { if (await call(api('/api/exchange', { characterId: c.id }))) { showToast('交換しました'); void reload(); } } })}>{cat.prices.exchange[c.rarity]} P</button></div>)}</div>
        </div>
      )}
      {confirm && <Modal title="確認" onClose={() => setConfirm(null)}><p>{confirm.label}</p><div class="row"><button class="btn primary" onClick={() => { confirm.run(); setConfirm(null); }}>はい</button><button class="btn" onClick={() => setConfirm(null)}>キャンセル</button></div></Modal>}
      {rates && <Modal title={`提供割合：${rates.name}`} onClose={() => setRates(null)}>
        <table class="stats"><tr><th>レアリティ</th><th>通常枠</th><th>確定枠（10回目）</th></tr>
          {RAR_ORDER.filter((r) => rates.rates[r] !== undefined).map((r) => <tr><td class={`rar ${r}`}>{r}</td><td>{rates.rates[r]}%</td><td>{rates.guaranteedRates[r] ?? 0}%</td></tr>)}</table>
        <h3>個別の提供割合</h3>
        <table class="stats">{rates.items.map((it: any) => <tr><td class={`rar ${it.rarity}`}>{it.rarity}</td><td>{nameOf(rates, it.itemId)}</td><td>{it.rate.toFixed(3)}%</td><td class="muted">{it.guaranteedRate ? `確定枠 ${it.guaranteedRate.toFixed(3)}%` : ''}</td></tr>)}</table>
        <p class="muted">天井到達時はUR以上（UR:LR = 通常枠の比率）またはLRが確定します。表示確率はサーバーの抽選設定と同一です。</p>
      </Modal>}
      {gacha && <GachaController req={gacha} cat={cat}
        onSettled={() => { void refreshMe(); void reload(); void loadState(); }}
        onClose={() => { setGacha(null); setBusy(false); setPending(GachaResultManager.pending()); }} />}
    </div>
  );
}

/** 期間表示（日付のみ／日時指定。日本時間） */
function period(v: string, end = false) { return v.length > 10 ? `${v.slice(0, 10).replace(/-/g, '/')} ${v.slice(11)}` : `${v.replace(/-/g, '/')}${end ? ' 23:59' : ''}`; }
/** 確定枠の最低レアリティ */
function guarMin(b: any) { const order = ['N', 'R', 'SR', 'SSR', 'UR', 'LR']; const rs = Object.entries(b.guaranteedRates ?? {}).filter(([, v]) => (v as number) > 0).map(([r]) => r); return rs.sort((a, c) => order.indexOf(a) - order.indexOf(c))[0] ?? 'SSR'; }

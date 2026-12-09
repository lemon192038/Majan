import { NumInput } from './NumInput';
import { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { api, catalog, me, showToast, logout, reloadCatalog } from '../api';
import { go } from '../nav';
import { ActionFxPlayer, FxIcon } from '../actionfx/ActionFxPlayer';
import { StickView } from '../actionfx/StickView';
import type { FxDef } from '../actionfx/data';
import { AssetSlot, AssetsAdmin, CharactersAdmin } from './ContentStudio';
import { GachaController } from '../gacha/GachaController';
import { GachaAudioManager } from '../gacha/GachaAudioManager';
import { AnimationsAdmin } from './AnimStudio';

/**
 * 管理コンソール（一般画面とは別レイアウト）。
 * 表示の出し分けは利便性のためだけで、権限の判定と実行可否はすべてサーバーが毎回検証する。
 */
const RAR = ['LR', 'UR', 'SSR', 'SR', 'R', 'N'];
const CATS: [string, string][] = [['pon', 'ポン'], ['chi', 'チー'], ['kan', 'カン'], ['tsumo', 'ツモ'], ['ron', 'ロン'], ['riichi', 'リーチ'], ['stick', '供託棒'], ['other', 'その他']];
const CUR: [string, string][] = [['CC', 'CC（コイン）'], ['EP', '交換P（ガチャ）'], ['FP', '演出P（演出ガチャ）'], ['EVT', 'イベントP']];
const ROLE_JA: Record<string, string> = { super_admin: 'SUPER_ADMIN', admin: 'ADMIN', moderator: 'MODERATOR', user: 'USER' };
const PERM_JA: Record<string, string> = {
  dashboard: 'ダッシュボード', 'players.view': 'プレイヤー閲覧', 'players.suspend': '停止・復旧', 'players.delete': 'アカウント削除', economy: '通貨・報酬・配布',
  gacha: 'ガチャ管理', actionfx: '演出管理', ranking: '段位変更', matches: '対局管理', settings: 'ゲーム設定', news: 'お知らせ', events: 'イベント', reports: '通報対応', backup: 'バックアップ', content: 'コンテンツ制作',
};
const MENU: { k: string; label: string; icon: string; perm: string }[] = [
  { k: 'dashboard', label: 'ダッシュボード', icon: '📊', perm: 'dashboard' },
  { k: 'players', label: 'プレイヤー', icon: '👤', perm: 'players.view' },
  { k: 'grant', label: '一括配布', icon: '🎁', perm: 'economy' },
  { k: 'gacha', label: 'ガチャ', icon: '🎰', perm: 'gacha' },
  { k: 'actionfx', label: '演出・アイテム', icon: '✨', perm: 'actionfx' },
  { k: 'characters', label: 'キャラクター管理', icon: '🧝', perm: 'content' },
  { k: 'assets', label: '演出素材管理', icon: '🗂', perm: 'content' },
  { k: 'animations', label: 'アニメーション制作', icon: '🎬', perm: 'content' },
  { k: 'matches', label: '対局', icon: '🀄', perm: 'matches' },
  { k: 'settings', label: 'ゲーム設定', icon: '⚙', perm: 'settings' },
  { k: 'news', label: 'お知らせ', icon: '📢', perm: 'news' },
  { k: 'events', label: 'イベント', icon: '🎉', perm: 'events' },
  { k: 'reports', label: '通報', icon: '🚩', perm: 'reports' },
  { k: 'audit', label: '操作履歴', icon: '📜', perm: 'dashboard' },
  { k: 'backup', label: 'バックアップ', icon: '💾', perm: 'backup' },
];
const fmt = (t: number | null | undefined) => (t ? new Date(Number(t)).toLocaleString('ja-JP') : '-');
const num = (v: unknown) => Number(v ?? 0).toLocaleString();

/** API呼び出し（失敗はトースト表示して null） */
export async function A<T = any>(path: string, body?: unknown, method?: string): Promise<T | null> {
  try { return await api<T>(path, body, method); } catch (e) { showToast((e as Error).message); return null; }
}

// ---------------- 確認ダイアログ ----------------
interface ConfirmReq { title: string; lines?: ComponentChildren; needReason?: boolean; phrase?: string; danger?: boolean; run: (x: { reason: string; confirm?: string; password?: string }) => Promise<boolean | void> }
function ConfirmDialog(p: { req: ConfirmReq; onClose: () => void }) {
  const [reason, setReason] = useState(''); const [phrase, setPhrase] = useState(''); const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false);
  const r = p.req;
  const ok = (!r.needReason || reason.trim()) && (!r.phrase || (phrase === r.phrase && pw));
  return (
    <div class="adm-modal" role="dialog" aria-modal="true" onClick={p.onClose}>
      <div class={`adm-dialog ${r.danger ? 'danger' : ''}`} onClick={(e) => e.stopPropagation()}>
        <h3>{r.title}</h3>
        {r.lines && <div class="adm-dlines">{r.lines}</div>}
        {r.needReason && <label>変更理由（履歴に記録されます）<input value={reason} onInput={(e) => setReason((e.target as HTMLInputElement).value)} placeholder="例: 不具合のお詫び" /></label>}
        {r.phrase && <>
          <p class="adm-warn">この操作は重要です。確認のため <b>「{r.phrase}」</b> と入力し、あなたのパスワードを再入力してください。</p>
          <label>確認文字列<input value={phrase} onInput={(e) => setPhrase((e.target as HTMLInputElement).value)} /></label>
          <label>パスワード<input type="password" value={pw} onInput={(e) => setPw((e.target as HTMLInputElement).value)} autocomplete="current-password" /></label>
        </>}
        <div class="adm-row">
          <button class={`adm-btn ${r.danger ? 'red' : 'primary'}`} disabled={!ok || busy} onClick={async () => { setBusy(true); const res = await r.run({ reason: reason.trim(), confirm: r.phrase ? phrase : undefined, password: r.phrase ? pw : undefined }); setBusy(false); if (res !== false) p.onClose(); }}>実行</button>
          <button class="adm-btn" onClick={p.onClose}>キャンセル</button>
        </div>
      </div>
    </div>
  );
}

let openConfirm: (r: ConfirmReq) => void = () => {};
export const confirmOp = (r: ConfirmReq) => openConfirm(r);

// ---------------- 本体 ----------------
export function AdminConsole(p: { section?: string; id?: string }) {
  const [who, setWho] = useState<any>(null);
  const [denied, setDenied] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmReq | null>(null);
  const [menu, setMenu] = useState(false);
  openConfirm = setConfirm;
  useEffect(() => { setDenied(false); setWho(null); void api('/api/admin/me').then(setWho).catch(() => setDenied(true)); }, [me.value?.account?.id]);
  if (denied) return <div class="adm-denied"><h2>アクセスできません</h2><p>管理者権限がありません。</p><button class="adm-btn" onClick={() => go('/home')}>ゲームに戻る</button></div>;
  if (!who) return <div class="adm-denied">確認中…</div>;
  const items = MENU.filter((m) => who.perms.includes(m.perm));
  const sec = items.some((m) => m.k === p.section) ? p.section! : items[0]?.k ?? 'dashboard';
  const can = (perm: string) => who.perms.includes(perm);
  return (
    <div class="adm">
      <header class="adm-top">
        <button class="adm-burger" aria-label="メニュー" onClick={() => setMenu(!menu)}>☰</button>
        <b>MAHJONG CHRONICLE 管理コンソール</b>
        <span class={`adm-role r-${who.role}`}>{who.roleName}</span>
        <span class="adm-sp" /><span class="adm-muted">{who.name}</span>
        <button class="adm-btn sm" onClick={() => go('/home')}>ゲームへ戻る</button>
        <button class="adm-btn sm" onClick={() => void logout()}>ログアウト</button>
      </header>
      <nav class={`adm-nav ${menu ? 'open' : ''}`}>
        {items.map((m) => <button class={m.k === sec ? 'on' : ''} onClick={() => { setMenu(false); go(`/admin/${m.k}`); }}><span>{m.icon}</span>{m.label}</button>)}
      </nav>
      <main class="adm-main" onClick={() => menu && setMenu(false)}>
        {sec === 'dashboard' && <Dashboard />}
        {sec === 'players' && <Players id={p.id} can={can} who={who} />}
        {sec === 'grant' && <GrantAll />}
        {sec === 'gacha' && <Gacha />}
        {sec === 'actionfx' && <FxAdmin can={can} />}
        {sec === 'characters' && <CharactersAdmin can={can} />}
        {sec === 'assets' && <AssetsAdmin />}
        {sec === 'animations' && <AnimationsAdmin />}
        {sec === 'matches' && <Matches id={p.id} />}
        {sec === 'settings' && <SettingsAdmin />}
        {sec === 'news' && <News />}
        {sec === 'events' && <EventsAdmin />}
        {sec === 'reports' && <Reports />}
        {sec === 'audit' && <Audit />}
        {sec === 'backup' && <Backup />}
      </main>
      {confirm && <ConfirmDialog req={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}

function Card(p: { label: string; value: ComponentChildren; sub?: ComponentChildren; tone?: string }) {
  return <div class={`adm-card ${p.tone ?? ''}`}><span>{p.label}</span><b>{p.value}</b>{p.sub && <small>{p.sub}</small>}</div>;
}
export function Panel(p: { title: string; children: ComponentChildren; right?: ComponentChildren }) {
  return <section class="adm-panel"><div class="adm-ph"><h2>{p.title}</h2><span class="adm-sp" />{p.right}</div>{p.children}</section>;
}

// ---------------- ダッシュボード ----------------
function Dashboard() {
  const [d, setD] = useState<any>(null);
  const load = () => void A('/api/admin/dashboard').then(setD);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, []);
  if (!d) return <p>読み込み中…</p>;
  return (
    <>
      <div class="adm-cards">
        <Card label="総ユーザー数" value={num(d.users)} sub={`停止中 ${d.suspended}`} />
        <Card label="オンライン" value={num(d.online)} sub={`本日ログイン ${num(d.loggedInToday)}`} tone="ok" />
        <Card label="総対局数" value={num(d.matches)} sub={`進行中 ${d.playingNow}`} />
        <Card label="本日の対局数" value={num(d.matchesToday)} />
        <Card label="ガチャ利用" value={`${num(d.gacha.pullsTotal)} 回`} sub={`本日 ${num(d.gacha.pullsToday)} 回 ／ 消費 ${num(d.gacha.ccSpent)} CC`} />
        <Card label="演出アイテム" value={`${d.actionFx.total} 種`} sub={`公開 ${d.actionFx.published} ／ 所持総数 ${num(d.actionFx.owned)}`} />
        <Card label="システム" value={d.system.maintenance ? 'メンテナンス中' : '稼働中'} tone={d.system.maintenance ? 'warn' : 'ok'} sub={`稼働 ${Math.floor(d.system.uptimeSec / 3600)}時間${Math.floor(d.system.uptimeSec % 3600 / 60)}分 ／ DB ${d.system.dbMs}ms ／ 対局室 ${d.activeRooms}`} />
        <Card label="未対応の通報" value={d.reports} tone={d.reports ? 'warn' : ''} />
      </div>
      <div class="adm-grid2">
        <Panel title="ガチャ別利用回数"><table class="adm-t">{d.gacha.byBanner.map((b: any) => <tr><td>{b.id}</td><td class="r">{num(b.pulls)}</td></tr>)}</table></Panel>
        <Panel title="最近の管理操作" right={<button class="adm-btn sm" onClick={() => go('/admin/audit')}>すべて</button>}>
          <table class="adm-t">{d.recent.map((r: any) => <tr><td>{fmt(r.created_at)}</td><td>{r.actor ?? 'システム'}</td><td>{r.action}</td><td>{r.target ?? ''}</td><td class="adm-muted">{r.reason ?? ''}</td></tr>)}</table>
        </Panel>
      </div>
      <Panel title={`エラー情報（直近 ${d.errors.length} 件・サーバー再起動まで保持）`}>
        {d.errors.length ? <table class="adm-t">{d.errors.map((e: any) => <tr><td>{fmt(e.at)}</td><td>{e.path}</td><td class="adm-err">{e.message}</td></tr>)}</table> : <p class="adm-muted">エラーはありません。</p>}
      </Panel>
    </>
  );
}

// ---------------- プレイヤー ----------------
function Players(p: { id?: string; can: (x: string) => boolean; who: any }) {
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [list, setList] = useState<any>(null); const [page, setPage] = useState(0);
  const search = (pg = 0) => { setPage(pg); void A(`/api/admin/players?q=${encodeURIComponent(q)}&status=${status}&page=${pg}`).then(setList); };
  useEffect(() => { search(0); }, [status]);
  if (p.id) return <PlayerDetail id={p.id} can={p.can} who={p.who} />;
  return (
    <Panel title="プレイヤー管理">
      <form class="adm-row" onSubmit={(e) => { e.preventDefault(); search(0); }}>
        <input placeholder="名前・プレイヤーID・フレンドコード" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <select value={status} onChange={(e) => setStatus((e.target as HTMLSelectElement).value)}><option value="">すべて</option><option value="active">有効</option><option value="suspended">停止中</option><option value="deleted">削除済み</option></select>
        <button class="adm-btn primary">検索</button>
      </form>
      {list && <>
        <p class="adm-muted">{list.total} 件</p>
        <div class="adm-scroll"><table class="adm-t">
          <tr><th>名前</th><th>ID</th><th>権限</th><th>状態</th><th class="r">CC</th><th>登録</th><th>最終ログイン</th></tr>
          {list.rows.map((r: any) => <tr class="click" onClick={() => go(`/admin/players/${r.public_id}`)}>
            <td>{r.online && <i class="adm-dot" />}{r.display_name}</td><td>{r.public_id}</td><td><span class={`adm-role r-${r.role}`}>{ROLE_JA[r.role] ?? r.role}</span></td>
            <td class={`st-${r.status}`}>{r.status}</td><td class="r">{num(r.cc)}</td><td>{fmt(r.created_at)}</td><td>{fmt(r.last_login_at)}</td></tr>)}
        </table></div>
        <div class="adm-row"><button class="adm-btn sm" disabled={page === 0} onClick={() => search(page - 1)}>前へ</button><span>{page + 1} / {Math.max(1, Math.ceil(list.total / 50))}</span><button class="adm-btn sm" disabled={(page + 1) * 50 >= list.total} onClick={() => search(page + 1)}>次へ</button></div>
      </>}
    </Panel>
  );
}

function PlayerDetail(p: { id: string; can: (x: string) => boolean; who: any }) {
  const [d, setD] = useState<any>(null);
  const [cur, setCur] = useState({ currency: 'CC', amount: 100 });
  const [it, setIt] = useState({ type: 'actionfx', itemId: '' });
  const [rk, setRk] = useState({ players: 4, tier: 0, points: 0 });
  const [role, setRole] = useState({ role: 'user', perms: [] as string[] });
  const load = () => void A(`/api/admin/players/${p.id}`).then((x) => { setD(x); if (x) { const r4 = x.ranks.find((r: any) => Number(r.players) === 4); setRk({ players: 4, tier: Number(r4?.tier ?? 0), points: Number(r4?.points ?? 0) }); setRole({ role: x.account.role, perms: x.account.adminPerms }); } });
  useEffect(load, [p.id]);
  const cat = catalog.value;
  const tiers: string[] = cat?.tiers?.map((t: any) => t.name) ?? [];
  if (!d) return <p>読み込み中…</p>;
  const a = d.account; const P = `/api/admin/players/${a.public_id}`;
  const self = a.public_id === p.who.publicId;
  const itemOptions = it.type === 'actionfx' ? (cat.actionFx.items as FxDef[]).filter((f) => f.acquisition === 'gacha').map((f) => [f.id, `${f.rarity} ${CATS.find((c) => c[0] === f.category)?.[1]}：${f.name}`])
    : it.type === 'character' ? cat.characters.map((c: any) => [c.id, `${c.rarity} ${c.name}`]) : it.type === 'costume' ? cat.costumes.map((c: any) => [c.id, `${c.rarity} ${c.name}（${c.characterId}）`])
    : cat.cosmetics.filter((c: any) => c.type === it.type).map((c: any) => [c.id, c.name]);
  const types = ['actionfx', 'character', 'costume', ...new Set<string>(cat.cosmetics.map((c: any) => c.type))];
  const owned = new Set(d.items.map((x: any) => `${x.item_type}:${x.item_id}`));
  return (
    <>
      <div class="adm-row"><button class="adm-btn sm" onClick={() => go('/admin/players')}>← 一覧へ</button></div>
      <Panel title={`${a.display_name}（${a.public_id}）`} right={<span class={`adm-role r-${a.role}`}>{ROLE_JA[a.role]}</span>}>
        <div class="adm-cards">
          <Card label="状態" value={a.status} tone={a.status === 'active' ? 'ok' : 'warn'} sub={a.online ? 'オンライン' : 'オフライン'} />
          <Card label="CC" value={num(d.balances.cc)} /><Card label="交換P" value={num(d.balances.ep)} /><Card label="演出P" value={num(d.balances.fp)} /><Card label="イベントP" value={num(d.balances.evt)} />
          <Card label="登録 / 最終ログイン" value={fmt(a.created_at)} sub={fmt(a.last_login_at)} />
        </div>
        <div class="adm-row">
          {p.can('players.suspend') && !self && a.status === 'active' && <button class="adm-btn red" onClick={() => confirmOp({ title: `${a.display_name} を利用停止`, needReason: true, danger: true, lines: <p>ログイン中のセッションも即時無効になります。</p>, run: async (x) => !!(await A(`${P}/status`, { status: 'suspended', reason: x.reason })) && (load(), showToast('停止しました'), true) })}>利用停止</button>}
          {p.can('players.suspend') && a.status === 'suspended' && <button class="adm-btn primary" onClick={() => confirmOp({ title: `${a.display_name} を復旧`, needReason: true, run: async (x) => !!(await A(`${P}/status`, { status: 'active', reason: x.reason })) && (load(), showToast('復旧しました'), true) })}>アカウント復旧</button>}
          {p.can('players.delete') && !self && a.status !== 'deleted' && <button class="adm-btn red" onClick={() => confirmOp({ title: `${a.display_name} を削除`, needReason: true, danger: true, phrase: `${a.display_name}を削除`, lines: <p>ログイン不可・名前を匿名化・フレンド解除します（台帳と牌譜は監査のため保持）。元に戻せません。</p>, run: async (x) => !!(await A(`${P}/delete`, x)) && (load(), showToast('削除しました'), true) })}>アカウント削除</button>}
        </div>
      </Panel>
      <div class="adm-grid2">
        {p.can('economy') && <Panel title="通貨の増減">
          <div class="adm-row">
            <select value={cur.currency} onChange={(e) => setCur({ ...cur, currency: (e.target as HTMLSelectElement).value })}>{CUR.map(([k, l]) => <option value={k}>{l}</option>)}</select>
            <NumInput value={cur.amount} onValue={(__n) => setCur({ ...cur, amount: __n })} style={{ width: 120 }} />
            <button class="adm-btn primary" disabled={!cur.amount} onClick={() => confirmOp({ title: `${CUR.find((c) => c[0] === cur.currency)?.[1]} を ${cur.amount > 0 ? '+' : ''}${cur.amount.toLocaleString()}`, needReason: true, lines: <p>対象: {a.display_name}</p>, run: async (x) => { const r = await A(`${P}/currency`, { ...cur, reason: x.reason }); if (r) { showToast(`${r.before.toLocaleString()} → ${r.after.toLocaleString()}`); load(); } return !!r; } })}>実行</button>
          </div>
          <p class="adm-muted">マイナスで減少。残高を下回る減少はできません。</p>
        </Panel>}
        {p.can('economy') && <Panel title="アイテム配布・回収">
          <div class="adm-row">
            <select value={it.type} onChange={(e) => setIt({ type: (e.target as HTMLSelectElement).value, itemId: '' })}>{types.map((t) => <option value={t}>{t}</option>)}</select>
            <select value={it.itemId} onChange={(e) => setIt({ ...it, itemId: (e.target as HTMLSelectElement).value })}><option value="">選択…</option>{itemOptions.map(([id, l]: any) => <option value={id}>{owned.has(`${it.type}:${id}`) ? '✔ ' : ''}{l}</option>)}</select>
          </div>
          <div class="adm-row">
            <button class="adm-btn primary" disabled={!it.itemId} onClick={() => confirmOp({ title: `${it.itemId} を配布`, needReason: true, run: async (x) => !!(await A(`${P}/items`, { ...it, reason: x.reason })) && (load(), showToast('配布しました'), true) })}>配布</button>
            <button class="adm-btn" disabled={!it.itemId} onClick={() => confirmOp({ title: `${it.itemId} を回収`, needReason: true, danger: true, run: async (x) => !!(await A(`${P}/items`, { ...it, action: 'revoke', reason: x.reason })) && (load(), showToast('回収しました'), true) })}>回収</button>
          </div>
        </Panel>}
        {p.can('ranking') && <Panel title="段位・段位ポイント（今シーズン）">
          <div class="adm-row">
            <select value={rk.players} onChange={(e) => { const pl = Number((e.target as HTMLSelectElement).value); const r = d.ranks.find((x: any) => Number(x.players) === pl); setRk({ players: pl, tier: Number(r?.tier ?? 0), points: Number(r?.points ?? 0) }); }}><option value={4}>四麻</option><option value={3}>三麻</option></select>
            <select value={rk.tier} onChange={(e) => setRk({ ...rk, tier: Number((e.target as HTMLSelectElement).value) })}>{tiers.map((t, i) => <option value={i}>{t}</option>)}</select>
            <NumInput value={rk.points} onValue={(__n) => setRk({ ...rk, points: __n })} style={{ width: 100 }} />
            <button class="adm-btn primary" onClick={() => confirmOp({ title: `段位を ${tiers[rk.tier]} ${rk.points}pt に変更`, needReason: true, run: async (x) => !!(await A(`${P}/rank`, { ...rk, reason: x.reason })) && (load(), showToast('変更しました'), true) })}>変更</button>
          </div>
          <table class="adm-t">{d.ranks.map((r: any) => <tr><td>{r.season_id}</td><td>{Number(r.players) === 4 ? '四麻' : '三麻'}</td><td>{r.tierName}</td><td class="r">{r.points}pt</td><td class="r">{r.games}戦</td></tr>)}</table>
        </Panel>}
        {p.can('roles') && !self && <Panel title="権限（SUPER_ADMIN のみ）">
          <div class="adm-row"><select value={role.role} onChange={(e) => setRole({ ...role, role: (e.target as HTMLSelectElement).value })}>{Object.entries(ROLE_JA).map(([k, l]) => <option value={k}>{l}</option>)}</select></div>
          {role.role === 'admin' && <div class="adm-perms">{Object.entries(PERM_JA).map(([k, l]) => <label><input type="checkbox" checked={role.perms.includes(k)} onChange={(e) => setRole({ ...role, perms: (e.target as HTMLInputElement).checked ? [...role.perms, k] : role.perms.filter((x) => x !== k) })} />{l}</label>)}</div>}
          <button class="adm-btn red" onClick={() => confirmOp({ title: `権限を ${ROLE_JA[role.role]} に変更`, needReason: true, danger: true, phrase: `${a.display_name}を${ROLE_JA[role.role]}に変更`, run: async (x) => !!(await A(`${P}/role`, { ...role, ...x })) && (load(), showToast('変更しました'), true) })}>権限を変更</button>
        </Panel>}
      </div>
      <div class="adm-grid2">
        <Panel title={`所持アイテム（${d.items.length}）`}><div class="adm-scroll short"><table class="adm-t">{d.items.map((x: any) => <tr><td>{x.item_type}</td><td>{x.item_id}</td><td class="adm-muted">{x.source}</td><td>{fmt(x.acquired_at)}</td></tr>)}</table></div></Panel>
        <Panel title="対局履歴（直近30）"><div class="adm-scroll short"><table class="adm-t">{d.matches.map((m: any) => <tr class="click" onClick={() => go(`/admin/matches/${m.id}`)}><td>{fmt(m.started_at)}</td><td>{m.mode}</td><td>{m.players}人</td><td>{m.rank ?? '-'}位</td><td class="r">{num(m.final_points)}</td><td>{m.status}</td></tr>)}</table></div></Panel>
        <Panel title="通貨履歴（直近40）"><div class="adm-scroll short"><table class="adm-t">{d.ledger.map((l: any) => <tr><td>{fmt(l.created_at)}</td><td>{l.currency}</td><td class={`r ${l.amount < 0 ? 'adm-err' : 'adm-ok'}`}>{l.amount > 0 ? '+' : ''}{num(l.amount)}</td><td class="r">{num(l.balance_after)}</td><td>{l.transaction_type}</td><td class="adm-muted">{l.reference_id}</td></tr>)}</table></div></Panel>
        <Panel title="このプレイヤーへの管理操作"><div class="adm-scroll short"><table class="adm-t">{d.logs.map((l: any) => <tr><td>{fmt(l.created_at)}</td><td>{l.actor ?? 'システム'}</td><td>{l.action}</td><td class="adm-muted">{l.before_value ?? ''} → {l.after_value ?? ''}</td><td>{l.reason}</td></tr>)}</table></div></Panel>
      </div>
    </>
  );
}

// ---------------- 一括配布 ----------------
function GrantAll() {
  const cat = catalog.value;
  const [kind, setKind] = useState<'currency' | 'item'>('currency');
  const [v, setV] = useState({ currency: 'CC', amount: 100, type: 'actionfx', itemId: '' });
  const fx = (cat.actionFx.items as FxDef[]).filter((f) => f.acquisition === 'gacha');
  return (
    <Panel title="全プレイヤーへの配布（報酬・お詫び）">
      <div class="adm-row"><select value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value as any)}><option value="currency">通貨</option><option value="item">アイテム・演出</option></select></div>
      {kind === 'currency' ? <div class="adm-row">
        <select value={v.currency} onChange={(e) => setV({ ...v, currency: (e.target as HTMLSelectElement).value })}>{CUR.map(([k, l]) => <option value={k}>{l}</option>)}</select>
        <NumInput value={v.amount} onValue={(__n) => setV({ ...v, amount: __n })} />
      </div> : <div class="adm-row">
        <select value={v.type} onChange={(e) => setV({ ...v, type: (e.target as HTMLSelectElement).value, itemId: '' })}><option value="actionfx">演出</option><option value="character">キャラクター</option><option value="costume">衣装</option></select>
        <select value={v.itemId} onChange={(e) => setV({ ...v, itemId: (e.target as HTMLSelectElement).value })}><option value="">選択…</option>
          {(v.type === 'actionfx' ? fx.map((f) => [f.id, `${f.rarity} ${f.category}：${f.name}`]) : v.type === 'character' ? cat.characters.map((c: any) => [c.id, `${c.rarity} ${c.name}`]) : cat.costumes.map((c: any) => [c.id, c.name])).map(([id, l]: any) => <option value={id}>{l}</option>)}</select>
      </div>}
      <p class="adm-muted">有効な全アカウントに配布します。所持済みのアイテムは重複付与されません。操作は二重確認が必要です。</p>
      <button class="adm-btn red" disabled={kind === 'item' && !v.itemId} onClick={() => confirmOp({
        title: '全員に配布', needReason: true, danger: true, phrase: '全員に配布',
        lines: <p>{kind === 'currency' ? `${v.currency} +${v.amount.toLocaleString()}` : `${v.type}: ${v.itemId}`}</p>,
        run: async (x) => { const r = await A('/api/admin/grant-all', { kind, ...v, ...x }); if (r) showToast(`${r.granted}/${r.accounts} 人に配布しました`); return !!r; },
      })}>全員に配布…</button>
    </Panel>
  );
}

// ---------------- ガチャ ----------------
function RateEditor(p: { label: string; rates: Record<string, number>; onChange: (r: Record<string, number>) => void }) {
  const sum = RAR.reduce((a, r) => a + Math.round((p.rates[r] ?? 0) * 1000), 0) / 1000;
  return (
    <div class="adm-rates"><b>{p.label}</b>
      {RAR.map((r) => <label><span class={`rar ${r}`}>{r}</span><NumInput value={p.rates[r] ?? 0} onValue={(__n) => { const v = __n; const n = { ...p.rates }; if (v > 0) n[r] = v; else delete n[r]; p.onChange(n); }} />%</label>)}
      <span class={Math.abs(sum - 100) < 1e-9 ? 'adm-ok' : 'adm-err'}>合計 {sum.toFixed(3)}%{Math.abs(sum - 100) < 1e-9 ? ' ✔' : '（100%にしてください）'}</span>
    </div>
  );
}

/** 公開状態（日本時間。サーバーの判定と同じ規則） */
function bannerState(b: any): string {
  if (b.visible === false) return '非公開';
  const n = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 16), d = n.slice(0, 10);
  if (b.startAt && b.startAt > (b.startAt.length > 10 ? n : d)) return '開催前';
  if (b.endAt && !(b.endAt.length > 10 ? n < b.endAt : d <= b.endAt)) return '終了';
  return '公開中';
}
/** 日付＋時刻（時刻が空なら日付のみ） */
const joinDT = (d: string, t: string) => (t ? `${d}T${t.slice(0, 5)}` : d);

/** 個別排出比率（同レアリティ内の重み）。表示確率はサーバーと同じ計算 */
function WeightEditor(p: { b: any; candidates: [string, string, string][]; auto?: string[]; onChange: (w: Record<string, number> | undefined) => void }) {
  const { b } = p;
  const w = (id: string) => b.weights?.[id] ?? 1;
  const set = (id: string, v: number) => { const n = { ...(b.weights ?? {}), [id]: Math.max(0, Math.min(10000, Math.floor(v || 0))) }; if (n[id] === 1) delete n[id]; p.onChange(Object.keys(n).length ? n : undefined); };
  const ids = b.items ?? p.auto;
  const pool = ids ? p.candidates.filter(([id]) => ids.includes(id)) : p.candidates;
  const rars = ['LR', 'UR', 'SSR', 'SR', 'R', 'N'].filter((r) => (b.rates[r] ?? 0) > 0);
  return (
    <>
      <h3>個別の排出比率 <small class="adm-muted">同じレアリティの中での比率（重み）。2にすると他の2倍出やすく、0で排出しません。ピックアップに使えます。</small></h3>
      {rars.map((r) => {
        const items = pool.filter(([, rr]) => rr === r);
        const total = items.reduce((a, [id]) => a + w(id), 0);
        if (!items.length) return null;
        return (
          <details class="adm-weights">
            <summary><span class={`rar ${r}`}>{r}</span> {items.length}種・{b.rates[r]}%{items.some(([id]) => w(id) !== 1) ? '（個別設定あり）' : ''}</summary>
            <table class="adm-table"><tr><th>対象</th><th>比率</th><th>実際の確率</th></tr>
              {items.map(([id, , label]) => <tr><td>{label}</td><td><NumInput value={w(id)} onValue={(__n) => set(id, __n)} style={{ width: '80px' }} /></td><td>{total ? ((b.rates[r] * w(id)) / total).toFixed(3) : '0.000'}%</td></tr>)}
            </table>
          </details>
        );
      })}
    </>
  );
}

/** ガチャ演出と管理者作成アニメーションの連動（D-066）。公開中のアニメーションから選ぶ */
function GachaAnimEditor(p: { b: any; onChange: (a: any) => void }) {
  const anims: any[] = (catalog.value?.animations ?? []).filter((x: any) => x.kind !== 'mahjong');
  const rars: any[] = catalog.value?.rarities ?? [];
  const a = p.b.anims ?? {};
  const clean = (x: any) => { const by = Object.fromEntries(Object.entries(x.byRarity ?? {}).filter(([, v]) => v)); const o = { start: x.start || undefined, result: x.result || undefined, byRarity: Object.keys(by).length ? by : undefined }; return o.start || o.result || o.byRarity ? o : undefined; };
  const sel = (v: string | undefined, on: (v: string) => void) => <select value={v ?? ''} onChange={(e) => on((e.target as HTMLSelectElement).value)}><option value="">標準演出</option>{anims.map((x) => <option value={x.id}>{x.name}（{(x.dur / 1000).toFixed(1)}秒）</option>)}</select>;
  return (
    <>
      <h3>ガチャ演出（アニメーション） <small class="adm-muted">「アニメーション制作」で公開したものを選べます。キャラ専用の登場アニメーションがあればそちらが優先されます。</small></h3>
      {!anims.length ? <p class="adm-muted">公開中のアニメーションがありません。</p> : (
        <div class="adm-form">
          <label>開始演出（召喚陣の後）{sel(a.start, (v) => p.onChange(clean({ ...a, start: v })))}</label>
          <label>結果表示の前{sel(a.result, (v) => p.onChange(clean({ ...a, result: v })))}</label>
          {rars.map((r) => <label><span style={{ color: r.color }}>{r.label}</span> の登場演出{sel(a.byRarity?.[r.id], (v) => p.onChange(clean({ ...a, byRarity: { ...(a.byRarity ?? {}), [r.id]: v } })))}</label>)}
        </div>)}
    </>
  );
}

/** テスト抽選（D-067）: 編集中の設定で、本番と同じ抽選・演出を確認。CC・所持品・天井・履歴は変わらない */
function GachaTest(p: { b: any }) {
  const [run, setRun] = useState<{ count: 1 | 10; key: string } | null>(null);
  const [sims, setSims] = useState(10000);
  const [count, setCount] = useState<1 | 10>(1);
  const [stats, setStats] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const cat = catalog.value;
  const name = (id: string) => cat.characters.find((c: any) => c.id === id)?.name ?? cat.costumes.find((c: any) => c.id === id)?.name ?? cat.actionFx?.items?.find((f: any) => f.id === id)?.name ?? id;
  const simulate = async () => { setBusy(true); const r = await A('/api/admin/gacha/test', { banner: p.b, count, sims }); setBusy(false); if (r) setStats(r.stats); };
  const pct = (n: number) => ((n / stats.pulls) * 100).toFixed(3);
  const expR = (r: string) => (count === 10 ? ((p.b.rates[r] ?? 0) * 9 + (p.b.guaranteedRates[r] ?? 0)) / 10 : p.b.rates[r] ?? 0);
  return (
    <>
      <h3>テスト抽選 <small class="adm-muted">編集中（保存前・非公開でも可）の設定で、本番と同じ抽選処理を実行します。CC・所持品・天井・履歴は変わりません。</small></h3>
      <div class="adm-row">
        <button class="adm-btn" onClick={() => { GachaAudioManager.unlock(); setRun({ count: 1, key: `test-${Date.now()}` }); }}>▶ 1回（演出つき）</button>
        <button class="adm-btn" onClick={() => { GachaAudioManager.unlock(); setRun({ count: 10, key: `test-${Date.now()}` }); }}>▶ 10回（演出つき）</button>
        <span class="adm-sp" />
        <label>集計<select value={count} onChange={(e) => setCount(Number((e.target as HTMLSelectElement).value) as 1 | 10)}><option value={1}>単発</option><option value={10}>10連</option></select></label>
        <label>回数<select value={sims} onChange={(e) => setSims(Number((e.target as HTMLSelectElement).value))}>{[1000, 10000, 100000].map((n) => <option value={n}>{n.toLocaleString()}</option>)}</select></label>
        <button class="adm-btn primary" disabled={busy} onClick={() => void simulate()}>{busy ? '集計中…' : '確率を検証'}</button>
      </div>
      {stats && (
        <div class="adm-gstats">
          <p class="adm-muted">{count === 10 ? `10連×${(stats.pulls / 10).toLocaleString()}回` : `単発×${stats.pulls.toLocaleString()}回`}（天井込み。天井到達 {stats.slots.pity ?? 0}回）</p>
          <table class="adm-table"><tr><th>レアリティ</th><th>設定</th><th>結果</th></tr>
            {['LR', 'UR', 'SSR', 'SR', 'R', 'N'].filter((r) => expR(r) > 0 || stats.rarity[r]).map((r) => <tr><td><span class={`rar ${r}`}>{r}</span></td><td>{expR(r).toFixed(3)}%</td><td>{pct(stats.rarity[r] ?? 0)}%（{(stats.rarity[r] ?? 0).toLocaleString()}）</td></tr>)}
          </table>
          <details><summary>アイテム別（多い順）</summary>
            <table class="adm-table"><tr><th>アイテム</th><th>設定（通常枠）</th><th>結果</th></tr>
              {Object.entries(stats.items as Record<string, number>).sort((a, b) => b[1] - a[1]).map(([id, n]) => <tr><td>{name(id)}</td><td>{(stats.expected.find((e: any) => e.itemId === id)?.rate ?? 0).toFixed(3)}%</td><td>{pct(n)}%</td></tr>)}
            </table>
          </details>
        </div>)}
      {run && <GachaController req={{ bannerId: p.b.id, count: run.count, free: false, key: run.key, test: p.b }} cat={cat} onClose={() => setRun(null)} />}
    </>
  );
}

function Gacha() {
  const [list, setList] = useState<any[] | null>(null);
  const [sel, setSel] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [autoPools, setAutoPools] = useState<Record<string, string[]>>({});
  const load = () => void A('/api/admin/banners').then((r) => { if (r) { setList(r.banners); setAutoPools(r.autoPools ?? {}); setDirty(false); } });
  useEffect(() => { load(); void reloadCatalog(); }, []); // 公開直後の演出（麻雀演出）を排出対象の候補に出すため最新カタログを取得
  if (!list) return <p>読み込み中…</p>;
  const b = list[sel];
  const upd = (patch: any) => { setList(list.map((x, i) => (i === sel ? { ...x, ...patch } : x))); setDirty(true); };
  const cat = catalog.value;
  const candidates: [string, string, string][] = !b ? [] : b.kind === 'actionfx' ? (cat.actionFx.items as FxDef[]).filter((f) => f.acquisition === 'gacha' && (f.published !== false || b.items?.includes(f.id))).map((f) => [f.id, f.rarity, `${CATS.find((c) => c[0] === f.category)?.[1] ?? f.category}：${f.anim ? '🎬' : ''}${f.name}${f.published === false ? '（非公開）' : ''}`])
    : b.kind === 'character' ? cat.characters.map((c: any) => [c.id, c.rarity, c.name]) : cat.costumes.map((c: any) => [c.id, c.rarity, c.name]);
  // 「自動」の排出対象（保存前の新規ガチャはガチャ入手のアイテムで代用。演出は候補自体がガチャ入手のみ）
  const gachaOnly = new Set<string>(!b ? [] : b.kind === 'character' ? cat.characters.filter((c: any) => c.acquisition === 'gacha').map((c: any) => c.id) : b.kind === 'costume' ? cat.costumes.filter((c: any) => c.acquisition === 'gacha').map((c: any) => c.id) : candidates.map((c) => c[0]));
  const autoIds = b && (autoPools[b.id]?.some((id) => candidates.some((c) => c[0] === id)) ? autoPools[b.id] : [...gachaOnly]);
  const save = () => confirmOp({ title: 'ガチャ設定を保存', needReason: true, lines: <p>保存すると即時に全プレイヤーへ反映されます（変更前の設定はバックアップに自動保存）。</p>, run: async (x) => { const r = await A('/api/admin/banners', { banners: list, reason: x.reason }, 'PUT'); if (r) { setList(r.banners); setAutoPools(r.autoPools ?? {}); setDirty(false); showToast('保存しました'); } return !!r; } });
  return (
    <Panel title="ガチャ管理" right={<><button class="adm-btn sm" disabled={!dirty} onClick={load}>変更を破棄</button><button class="adm-btn primary" disabled={!dirty} onClick={save}>保存…</button></>}>
      <div class="adm-tabs">{list.map((x, i) => <button class={i === sel ? 'on' : ''} onClick={() => setSel(i)} title={bannerState(x)}>{({ 非公開: '🔒 ', 開催前: '⏳ ', 終了: '⌛ ' } as Record<string, string>)[bannerState(x)] ?? ''}{x.name}</button>)}
        <button onClick={() => { const base = list[sel] ?? list[0]; const id = `gacha_${Date.now().toString(36)}`; setList([...list, { ...structuredClone(base), id, pool: id, name: '新しいガチャ', visible: false }]); setSel(list.length); setDirty(true); }}>＋ 追加</button></div>
      {b && <div class="adm-form">
        <label>ID<input value={b.id} disabled /></label>
        <label>現在の状態<input value={`${bannerState(b)}${dirty ? '（未保存の変更あり）' : ''}`} disabled /></label>
        <label>名前<input value={b.name} onInput={(e) => upd({ name: (e.target as HTMLInputElement).value })} /></label>
        <label>種類<select value={b.kind} onChange={(e) => upd({ kind: (e.target as HTMLSelectElement).value, items: undefined })}><option value="character">キャラクター</option><option value="costume">衣装</option><option value="actionfx">演出</option></select></label>
        <label>天井プール<input value={b.pool} onInput={(e) => upd({ pool: (e.target as HTMLInputElement).value })} /></label>
        <label>開始日<input type="date" value={b.startAt.slice(0, 10)} onInput={(e) => upd({ startAt: joinDT((e.target as HTMLInputElement).value, b.startAt.slice(11)) })} /></label>
        <label>開始時刻（空=0:00、日本時間）<input type="time" value={b.startAt.slice(11)} onInput={(e) => upd({ startAt: joinDT(b.startAt.slice(0, 10), (e.target as HTMLInputElement).value) })} /></label>
        <label>終了日（空=常設）<input type="date" value={(b.endAt ?? '').slice(0, 10)} onInput={(e) => { const d = (e.target as HTMLInputElement).value; upd({ endAt: d ? joinDT(d, (b.endAt ?? '').slice(11)) : null }); }} /></label>
        <label>終了時刻（空=23:59まで）<input type="time" disabled={!b.endAt} value={(b.endAt ?? '').slice(11)} onInput={(e) => upd({ endAt: joinDT(b.endAt.slice(0, 10), (e.target as HTMLInputElement).value) })} /></label>
        <label>1人あたりの回数上限（空=無制限）<NumInput value={b.limit ?? ''} onValue={(__n) => { const v = __n; upd({ limit: v > 0 ? Math.floor(v) : undefined }); }} /></label>
        {b.kind === 'character' && <div class="adm-sub">
          <label class="chk"><input type="checkbox" checked={!!b.exchange} onChange={(e) => upd({ exchange: (e.target as HTMLInputElement).checked ? { name: `${b.name.replace(/(キャラ)?ガチャ$/, '')}交換ポイント`.slice(0, 20), outsiderMult: 1.3 } : null })} />専用交換ポイント（重複をこのガチャ専用のポイントにし、このガチャの管理者作成キャラと交換できる）</label>
          {b.exchange && <>
            <label>ポイント名<input value={b.exchange.name} maxLength={20} onInput={(e) => upd({ exchange: { ...b.exchange, name: (e.target as HTMLInputElement).value } })} /></label>
            <label>標準キャラ（管理者作成以外）重複時の倍率<NumInput value={b.exchange.outsiderMult} onValue={(n) => upd({ exchange: { ...b.exchange, outsiderMult: n } })} /></label>
          </>}
        </div>}
        <label class="full">説明（ガチャ画面に表示）<textarea rows={2} maxLength={500} value={b.description ?? ''} onInput={(e) => upd({ description: (e.target as HTMLTextAreaElement).value || undefined })} /></label>
        <label class="chk"><input type="checkbox" checked={b.visible !== false} onChange={(e) => upd({ visible: (e.target as HTMLInputElement).checked })} />公開</label>
        <label class="chk"><input type="checkbox" checked={b.freeDaily} onChange={(e) => upd({ freeDaily: (e.target as HTMLInputElement).checked })} />全員に毎日1回無料</label>
        <label>単発価格(CC)<NumInput value={b.costSingle} onValue={(__n) => upd({ costSingle: __n })} /></label>
        <label>10連価格(CC)<NumInput value={b.costTen} onValue={(__n) => upd({ costTen: __n })} /></label>
        <label>UR以上の天井（回）<NumInput value={b.pity.ur ?? ''} onValue={(__n) => { const v = __n; upd({ pity: { ...b.pity, ur: v > 0 ? v : undefined } }); }} /></label>
        <label>LRの天井（回）<NumInput value={b.pity.lr ?? ''} onValue={(__n) => { const v = __n; upd({ pity: { ...b.pity, lr: v > 0 ? v : undefined } }); }} /></label>
      </div>}
      {b && <>
        <RateEditor label="通常枠の排出率" rates={b.rates} onChange={(r) => upd({ rates: r })} />
        <RateEditor label="10連最終枠（確定枠）" rates={b.guaranteedRates} onChange={(r) => upd({ guaranteedRates: r })} />
        <div class="cs-slots">
          <AssetSlot label="バナー画像" kind="background" value={b.image ?? null} onChange={(v) => upd({ image: v })} />
          <AssetSlot label="ロゴ（設定時は名前の代わりに表示）" kind="logo" value={b.logo ?? null} onChange={(v) => upd({ logo: v })} />
        </div>
        <h3>排出対象（景品）</h3>
        <label class="chk"><input type="checkbox" checked={!b.items} onChange={(e) => upd({ items: (e.target as HTMLInputElement).checked ? undefined : candidates.map((c) => c[0]) })} />自動（ガチャ入手の公開アイテムすべて）</label>
        {b.items && <div class="adm-pool">{candidates.map(([id, r, l]) => <label><input type="checkbox" checked={b.items.includes(id)} onChange={(e) => upd({ items: (e.target as HTMLInputElement).checked ? [...b.items, id] : b.items.filter((x: string) => x !== id) })} /><span class={`rar ${r}`}>{r}</span>{l}</label>)}</div>}
        <GachaAnimEditor b={b} onChange={(a) => upd({ anims: a })} />
        <GachaTest b={b} />
        <WeightEditor b={b} candidates={candidates} auto={autoIds} onChange={(w) => upd({ weights: w })} />
        <div class="adm-row"><button class="adm-btn red sm" onClick={() => confirmOp({ title: `「${b.name}」を削除`, danger: true, lines: <p>保存するまで反映されません。抽選履歴は残ります。</p>, run: async () => { setList(list.filter((_, i) => i !== sel)); setSel(0); setDirty(true); } })}>このガチャを削除</button></div>
      </>}
    </Panel>
  );
}

// ---------------- 演出・アイテム ----------------
function FxAdmin(p: { can: (x: string) => boolean }) {
  const [list, setList] = useState<any[] | null>(null);
  const [cat, setCat] = useState('pon');
  const [sel, setSel] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [json, setJson] = useState('');
  const [jsonErr, setJsonErr] = useState('');
  const [prev, setPrev] = useState(0);
  const [give, setGive] = useState('');
  const load = () => void A('/api/admin/actionfx').then((r) => { if (r) { setList(r.items); setDirty(false); } });
  // 麻雀演出（アニメーション由来）のプレビューに最新のアニメーションが必要なためカタログも再取得
  useEffect(() => { load(); void reloadCatalog(); }, []);
  const f = list?.find((x) => x.id === sel);
  useEffect(() => { if (f) { setJson(JSON.stringify(f.category === 'stick' ? f.stick : f.recipe, null, 1)); setJsonErr(''); } }, [sel, list && !!f]);
  if (!list) return <p>読み込み中…</p>;
  const upd = (patch: any) => { setList(list.map((x) => (x.id === sel ? { ...x, ...patch } : x))); setDirty(true); };
  const save = () => confirmOp({ title: '演出データを保存', needReason: true, lines: <p>即時に反映されます。標準演出は削除できません。部品構成が同じ「色違い」は保存できません。</p>, run: async (x) => { const r = await A('/api/admin/actionfx', { items: list, reason: x.reason }, 'PUT'); if (r) { setList(r.items); setDirty(false); showToast('保存しました（カタログ再読込で全画面に反映）'); } return !!r; } });
  const shown = list.filter((x) => x.category === cat).sort((a, b) => (a.acquisition === 'default' ? -1 : b.acquisition === 'default' ? 1 : RAR.indexOf(a.rarity) - RAR.indexOf(b.rarity)));
  return (
    <Panel title="演出・アイテム管理" right={<><button class="adm-btn sm" disabled={!dirty} onClick={load}>変更を破棄</button><button class="adm-btn primary" disabled={!dirty} onClick={save}>保存…</button></>}>
      <div class="adm-tabs">{CATS.map(([k, l]) => <button class={k === cat ? 'on' : ''} onClick={() => { setCat(k); setSel(null); }}>{l}（{list.filter((x) => x.category === k).length}）</button>)}</div>
      <div class="adm-fx">
        <div class="adm-fxlist">
          {shown.map((x) => <button class={`${x.id === sel ? 'on' : ''} ${x.published === false ? 'off' : ''}`} onClick={() => setSel(x.id)}><FxIcon fx={x} size={32} /><span class={`rar ${x.rarity}`}>{x.acquisition === 'default' ? '標準' : x.rarity}</span><span>{x.anim ? '🎬 ' : ''}{x.name}</span>{x.published === false && <small>非公開</small>}{(x.from || x.until) && <small>期間</small>}</button>)}
          <button onClick={() => { const base = shown.find((x) => x.acquisition === 'gacha') ?? shown[0]; const id = `fx_${cat}_new${Date.now().toString(36)}`; setList([...list, { ...structuredClone(base), id, name: '新しい演出', acquisition: 'gacha', published: false, version: '1.0.0' }]); setSel(id); setDirty(true); }}>＋ 演出を追加（選択中をコピー）</button>
        </div>
        {f && <div class="adm-fxedit">
          <div class="adm-fxprev" onClick={() => setPrev((n) => n + 1)}>{f.category === 'stick' ? <div class="stick-stage" style={{ height: '100%' }}><StickView key={`${f.id}:${prev}:${json.length}`} skin={f.stick} class="drop" /></div> : <ActionFxPlayer key={`${f.id}:${prev}:${json.length}`} fx={f} mode="preview" sound={false} />}</div>
          <div class="adm-row"><button class="adm-btn sm" onClick={() => setPrev((n) => n + 1)}>▶ プレビュー</button><span class="adm-muted">{f.id}</span></div>
          {f.anim ? <div class="adm-form">
            <p class="full">🎬 アニメーション制作で作成した麻雀演出です（{f.published === false ? '非公開：排出停止中' : '公開中'}）。所属 <b>{CATS.find((c) => c[0] === f.category)?.[1]}</b> ／ レアリティ <b class={`rar ${f.rarity}`}>{f.rarity}</b> ／ 排出プール {f.pool === 'anim' ? '未指定（ガチャの排出対象で個別に配置）' : f.pool}</p>
            <p class="full adm-muted">内容・所属・レアリティ・公開状態は「アニメーション制作」で編集します。ガチャへの配置は「ガチャ」の排出対象で選択できます。</p>
            <div class="full adm-row"><button class="adm-btn sm" onClick={() => go('/admin/animations')}>🎬 アニメーション制作で編集</button></div>
          </div> : <>
          <div class="adm-form">
            <label>名前<input value={f.name} onInput={(e) => upd({ name: (e.target as HTMLInputElement).value })} /></label>
            <label>カテゴリー<select value={f.category} disabled={f.acquisition === 'default'} onChange={(e) => upd({ category: (e.target as HTMLSelectElement).value })}>{CATS.map(([k, l]) => <option value={k}>{l}</option>)}</select></label>
            <label>レアリティ<select value={f.rarity} onChange={(e) => upd({ rarity: (e.target as HTMLSelectElement).value })}>{RAR.map((r) => <option value={r}>{r}</option>)}</select></label>
            <label>アイコン<input value={f.icon} maxLength={8} onInput={(e) => upd({ icon: (e.target as HTMLInputElement).value })} /></label>
            <label>色<input type="color" value={f.color.length === 7 ? f.color : '#ffffff'} onInput={(e) => upd({ color: (e.target as HTMLInputElement).value })} /></label>
            <label class="chk"><input type="checkbox" checked={f.published !== false} disabled={f.acquisition === 'default'} onChange={(e) => upd({ published: (e.target as HTMLInputElement).checked })} />公開（ガチャ排出・図鑑表示）</label>
            <label>期間限定 開始<input type="date" value={f.from ?? ''} onInput={(e) => upd({ from: (e.target as HTMLInputElement).value || null })} /></label>
            <label>期間限定 終了<input type="date" value={f.until ?? ''} onInput={(e) => upd({ until: (e.target as HTMLInputElement).value || null })} /></label>
          </div>
          <label class="full">{f.category === 'stick' ? '供託棒スキン（JSON：pat=柄 plain/stripes/dots/wood/check/marble/wave/circuit/gold/crystal/flame/galaxy/scale/rainbow・body=色2つ・mark=中央の色・g=中央の記号・glow=発光色・anim=none/shine/pulse/flow/sparkle/flicker）' : '演出データ（レシピ JSON：背景・部品・粒子・文字・カメラ・効果音・ボイス・時間）'}
            <textarea class="adm-json" value={json} onInput={(e) => { const t = (e.target as HTMLTextAreaElement).value; setJson(t); try { upd(f.category === 'stick' ? { stick: JSON.parse(t) } : { recipe: JSON.parse(t) }); setJsonErr(''); } catch (er) { setJsonErr((er as Error).message); } }} />
            {jsonErr && <span class="adm-err">JSONエラー: {jsonErr}</span>}
          </label>
          </>}
          {p.can('economy') && f.acquisition === 'gacha' && <div class="adm-row">
            <input placeholder="プレイヤーID" value={give} onInput={(e) => setGive((e.target as HTMLInputElement).value)} style={{ width: 140 }} />
            <button class="adm-btn sm" disabled={!give || dirty} title={dirty ? '先に保存してください' : ''} onClick={() => confirmOp({ title: `${f.name} を ${give} に配布`, needReason: true, run: async (x) => !!(await A(`/api/admin/players/${give}/items`, { type: 'actionfx', itemId: f.id, reason: x.reason })) && (showToast('配布しました'), true) })}>個別配布</button>
            <button class="adm-btn sm red" disabled={dirty} onClick={() => confirmOp({ title: `${f.name} を全員に配布`, needReason: true, danger: true, phrase: '全員に配布', run: async (x) => { const r = await A('/api/admin/grant-all', { kind: 'item', type: 'actionfx', itemId: f.id, ...x }); if (r) showToast(`${r.granted} 人に配布しました`); return !!r; } })}>全員に配布…</button>
          </div>}
          {f.acquisition !== 'default' && !f.anim && <button class="adm-btn sm red" onClick={() => confirmOp({ title: `「${f.name}」を削除`, danger: true, lines: <p>保存するまで反映されません。装備中のプレイヤーは標準演出に戻ります。</p>, run: async () => { setList(list.filter((x) => x.id !== f.id)); setSel(null); setDirty(true); } })}>この演出を削除</button>}
        </div>}
      </div>
    </Panel>
  );
}

// ---------------- 対局 ----------------
function Matches(p: { id?: string }) {
  const [list, setList] = useState<any[] | null>(null);
  const [f, setF] = useState({ mode: '', status: '', player: '' });
  const [d, setD] = useState<any>(null);
  const load = () => void A(`/api/admin/matches?mode=${f.mode}&status=${f.status}&player=${encodeURIComponent(f.player)}`).then(setList);
  useEffect(() => { if (!p.id) load(); }, [p.id]);
  useEffect(() => { if (p.id) void A(`/api/admin/matches/${p.id}`).then(setD); }, [p.id]);
  if (p.id) {
    if (!d) return <p>読み込み中…</p>;
    const m = d.match;
    return (
      <>
        <div class="adm-row"><button class="adm-btn sm" onClick={() => go('/admin/matches')}>← 一覧へ</button></div>
        <Panel title={`対局 ${m.id.slice(0, 8)}…`} right={<span>{m.status}</span>}>
          <p>{m.mode} ／ {m.players}人 ／ {m.length} ／ {fmt(m.started_at)} 〜 {fmt(m.ended_at)}</p>
          {m.admin_note && <p class="adm-warn">管理メモ: {m.admin_note}</p>}
          <h3>調査の目安</h3>{d.flags.length ? <ul>{d.flags.map((x: string) => <li class="adm-err">{x}</li>)}</ul> : <p class="adm-ok">特記事項なし</p>}
          <p class="adm-muted">牌譜: {d.replay ? `検証${Number(d.replay.verified) ? '成功' : '失敗'} ／ ${num(d.replay.size)} bytes` : 'なし'}　<a href={`#/replay/${m.id}`}>牌譜を開く</a></p>
          <table class="adm-t"><tr><th>席</th><th>名前</th><th>ID</th><th>CPU</th><th class="r">開始</th><th class="r">終了</th><th>順位</th></tr>
            {d.seats.map((s: any) => <tr><td>{s.seat}</td><td>{s.display_name}</td><td>{s.public_id ? <a href={`#/admin/players/${s.public_id}`}>{s.public_id}</a> : '-'}</td><td>{s.cpu_config ?? ''}</td><td class="r">{num(s.starting_points)}</td><td class="r">{num(s.final_points)}</td><td>{s.rank ?? '-'}</td></tr>)}</table>
          <div class="adm-row">
            {m.status === 'finished' && <button class="adm-btn red" onClick={() => confirmOp({ title: 'この対局を無効にする', needReason: true, danger: true, lines: <p>戦績上「無効」と記録します。段位・報酬の補正が必要な場合はプレイヤー画面で個別に行ってください。</p>, run: async (x) => !!(await A(`/api/admin/matches/${m.id}/void`, { reason: x.reason })) && (void A(`/api/admin/matches/${m.id}`).then(setD), true) })}>無効化</button>}
            {m.status === 'void' && <button class="adm-btn" onClick={() => confirmOp({ title: '無効化を取り消す', needReason: true, run: async (x) => !!(await A(`/api/admin/matches/${m.id}/void`, { reason: x.reason, restore: true })) && (void A(`/api/admin/matches/${m.id}`).then(setD), true) })}>無効化を取り消す</button>}
          </div>
        </Panel>
      </>
    );
  }
  return (
    <Panel title="対局管理">
      <div class="adm-row">
        <select value={f.mode} onChange={(e) => setF({ ...f, mode: (e.target as HTMLSelectElement).value })}><option value="">全モード</option><option value="ranked">段位戦</option><option value="cpu">CPU戦</option><option value="friend">友人戦</option></select>
        <select value={f.status} onChange={(e) => setF({ ...f, status: (e.target as HTMLSelectElement).value })}><option value="">全状態</option><option value="playing">進行中</option><option value="finished">終了</option><option value="void">無効</option></select>
        <input placeholder="プレイヤーID" value={f.player} onInput={(e) => setF({ ...f, player: (e.target as HTMLInputElement).value })} />
        <button class="adm-btn primary" onClick={load}>検索</button>
      </div>
      <div class="adm-scroll"><table class="adm-t"><tr><th>開始</th><th>モード</th><th>人数</th><th>状態</th><th>参加者:順位</th></tr>
        {list?.map((m) => <tr class="click" onClick={() => go(`/admin/matches/${m.id}`)}><td>{fmt(m.started_at)}</td><td>{m.mode}</td><td>{m.players}</td><td>{m.status}</td><td>{m.seats}</td></tr>)}</table></div>
    </Panel>
  );
}

// ---------------- ゲーム設定 ----------------
function SettingsAdmin() {
  const [s, setS] = useState<any>(null);
  const [orig, setOrig] = useState('');
  const load = () => void A('/api/admin/settings').then((r) => { if (r) { setS(r.settings); setOrig(JSON.stringify(r.settings)); } });
  useEffect(load, []);
  const pers = useMemo(() => catalog.value?.cpu?.personalities ?? [], []);
  if (!s) return <p>読み込み中…</p>;
  const set = (group: string, patch: any) => setS({ ...s, [group]: { ...s[group], ...patch } });
  const dirty = JSON.stringify(s) !== orig;
  const n = (group: string, key: string, label: string, _step = 1) => <label>{label}<NumInput value={s[group][key]} onValue={(__n) => set(group, { [key]: __n })} /></label>;
  const b = (group: string, key: string, label: string) => <label class="chk"><input type="checkbox" checked={s[group][key]} onChange={(e) => set(group, { [key]: (e.target as HTMLInputElement).checked })} />{label}</label>;
  return (
    <>
      <div class="adm-row adm-sticky"><span>{dirty ? '未保存の変更があります' : '保存済み'}</span><span class="adm-sp" /><button class="adm-btn sm" disabled={!dirty} onClick={load}>破棄</button>
        <button class="adm-btn primary" disabled={!dirty} onClick={() => confirmOp({ title: 'ゲーム設定を保存', needReason: true, lines: <p>即時反映されます（進行中の対局のルールは変わりません）。変更前の設定は自動でバックアップされます。</p>, run: async (x) => { const r = await A('/api/admin/settings', { settings: s, reason: x.reason }, 'PUT'); if (r) { setS(r.settings); setOrig(JSON.stringify(r.settings)); showToast('保存しました'); } return !!r; } })}>保存…</button></div>
      <div class="adm-grid2">
        <Panel title="麻雀ルール（新規対局の既定。段位戦は常にこの設定）"><div class="adm-form">
          {b('rules', 'aka', '赤ドラあり')}{b('rules', 'kuitan', '喰いタンあり')}{b('rules', 'kuikae', '喰い替えあり')}{b('rules', 'abortiveDraws', '途中流局あり')}
          <label>ダブロン<select value={s.rules.multiRon} onChange={(e) => set('rules', { multiRon: (e.target as HTMLSelectElement).value })}><option value="atamahane">頭ハネ</option><option value="double">ダブロンあり</option></select></label>
        </div></Panel>
        <Panel title="段位ポイント（順位基本点）"><div class="adm-form">
          {[0, 1, 2, 3].map((i) => <label>四麻 {i + 1}位<NumInput value={s.rank.base4[i]} onValue={(__n) => { const a = [...s.rank.base4]; a[i] = __n; set('rank', { base4: a }); }} /></label>)}
          {[0, 1, 2].map((i) => <label>三麻 {i + 1}位<NumInput value={s.rank.base3[i]} onValue={(__n) => { const a = [...s.rank.base3]; a[i] = __n; set('rank', { base3: a }); }} /></label>)}
          {n('rank', 'tonpuuMult', '東風戦の倍率', 0.1)}
        </div></Panel>
        <Panel title="対局報酬・ログイン報酬"><div class="adm-form">{n('rewards', 'battleBase', 'CPU戦・段位戦 基本報酬(CC)')}{n('rewards', 'battleRate', '歩合（開始点からの増加1点あたりCC）')}{b('rewards', 'battleAdd', '基本報酬に歩合を加算（オフ=多い方）')}{n('rewards', 'gameComplete', '友人戦の対局完了報酬(CC)')}{n('rewards', 'dailyCap', '報酬の1日上限回数')}{n('rewards', 'loginDaily', 'ログイン報酬(CC/日)')}</div></Panel>
        <Panel title="CPU"><div class="adm-form">
          {n('cpu', 'minLevel', '最小レベル')}{n('cpu', 'maxLevel', '最大レベル')}{n('cpu', 'botFillMs', '段位戦ボット補充(ms)', 1000)}
          <div class="adm-perms">{pers.map((x: any) => <label><input type="checkbox" checked={s.cpu.personalities.includes(x.id)} onChange={(e) => set('cpu', { personalities: (e.target as HTMLInputElement).checked ? [...s.cpu.personalities, x.id] : s.cpu.personalities.filter((y: string) => y !== x.id) })} />{x.name}</label>)}</div>
        </div></Panel>
        <Panel title="演出設定"><div class="adm-form">{b('fx', 'afxDefaultOn', 'アクション演出を既定でON')}{n('fx', 'afxCallMaxMs', '鳴き演出の最大時間(ms)', 100)}</div></Panel>
        <Panel title="初期配布（新規登録時）"><div class="adm-form">
          {n('initial', 'cc', '初期CC')}
          <label>初期アイテム（1行に「種類:ID」）<textarea value={s.initial.items.map((x: any) => `${x.type}:${x.id}`).join('\n')} onInput={(e) => set('initial', { items: (e.target as HTMLTextAreaElement).value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [type, ...r] = l.split(':'); return { type, id: r.join(':') }; }) })} /></label>
        </div></Panel>
        <Panel title="メンテナンス"><div class="adm-form">{b('maintenance', 'on', 'メンテナンス中（管理者以外は対局開始不可）')}
          <label>表示メッセージ<input value={s.maintenance.message} onInput={(e) => set('maintenance', { message: (e.target as HTMLInputElement).value })} /></label></div></Panel>
        <Panel title="ガチャ・イベント設定"><p class="adm-muted">ガチャは「ガチャ」、イベントは「イベント」メニューで設定します。</p></Panel>
      </div>
    </>
  );
}

// ---------------- お知らせ ----------------
function News() {
  const [list, setList] = useState<any[]>([]);
  const [ed, setEd] = useState<any>({ id: null, title: '', body: '', kind: 'normal' });
  const load = () => void A('/api/admin/announcements').then((r) => r && setList(r));
  useEffect(load, []);
  const submit = async () => { const r = ed.id ? await A(`/api/admin/announcements/${ed.id}`, ed, 'PUT') : await A('/api/admin/announcements', ed); if (r) { showToast(ed.id ? '更新しました' : '投稿しました'); setEd({ id: null, title: '', body: '', kind: 'normal' }); load(); } };
  return (
    <div class="adm-grid2">
      <Panel title={ed.id ? 'お知らせを編集' : 'お知らせを投稿（全プレイヤー）'}>
        <div class="adm-form one">
          <label>種類<select value={ed.kind} onChange={(e) => setEd({ ...ed, kind: (e.target as HTMLSelectElement).value })}><option value="normal">お知らせ</option><option value="maintenance">メンテナンス告知</option></select></label>
          <label>タイトル<input value={ed.title} onInput={(e) => setEd({ ...ed, title: (e.target as HTMLInputElement).value })} /></label>
          <label>本文<textarea value={ed.body} onInput={(e) => setEd({ ...ed, body: (e.target as HTMLTextAreaElement).value })} /></label>
        </div>
        <div class="adm-row"><button class="adm-btn primary" disabled={!ed.title || !ed.body} onClick={() => confirmOp({ title: ed.id ? 'お知らせを更新' : 'お知らせを公開', lines: <p>全プレイヤーに表示されます。</p>, run: async () => { await submit(); } })}>{ed.id ? '更新…' : '投稿…'}</button>{ed.id && <button class="adm-btn" onClick={() => setEd({ id: null, title: '', body: '', kind: 'normal' })}>新規に戻す</button>}</div>
      </Panel>
      <Panel title="投稿済み"><div class="adm-scroll">{list.map((a) => <div class={`adm-news ${a.deleted ? 'del' : ''}`}>
        <div class="adm-row"><b>{a.kind === 'maintenance' ? '🛠 ' : ''}{a.title}</b><span class="adm-sp" /><span class="adm-muted">{fmt(a.created_at)}</span></div>
        <p>{a.body}</p>
        <div class="adm-row"><button class="adm-btn sm" onClick={() => setEd({ id: a.id, title: a.title, body: a.body, kind: a.kind })}>編集</button>
          <button class="adm-btn sm red" onClick={() => confirmOp({ title: a.deleted ? 'お知らせを復元' : 'お知らせを削除', danger: !a.deleted, run: async () => !!(await A(`/api/admin/announcements/${a.id}/delete`, { restore: !!a.deleted })) && (load(), true) })}>{a.deleted ? '復元' : '削除'}</button></div>
      </div>)}</div></Panel>
    </div>
  );
}

// ---------------- イベント ----------------
const toLocal = (t: number) => { const d = new Date(Number(t) - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
function EventsAdmin() {
  const blank = () => ({ id: null, title: '', body: '', startAt: toLocal(Date.now()), endAt: toLocal(Date.now() + 7 * 86400000), rewardCc: 0, rewardEvt: 0, rewardItem: '', status: 'open' });
  const [list, setList] = useState<any[]>([]);
  const [ed, setEd] = useState<any>(blank());
  const load = () => void A('/api/admin/events').then((r) => r && setList(r));
  useEffect(load, []);
  const body = () => ({ ...ed, startAt: new Date(ed.startAt).toISOString(), endAt: new Date(ed.endAt).toISOString() });
  const v = (k: string, num = false) => (e: Event) => setEd({ ...ed, [k]: num ? Number((e.target as HTMLInputElement).value) : (e.target as HTMLInputElement).value });
  return (
    <div class="adm-grid2">
      <Panel title={ed.id ? 'イベントを編集' : 'イベントを追加'}>
        <div class="adm-form">
          <label>タイトル<input value={ed.title} onInput={v('title')} /></label>
          <label>状態<select value={ed.status} onChange={v('status')}><option value="open">公開</option><option value="hidden">非公開</option></select></label>
          <label>開始<input type="datetime-local" value={ed.startAt} onInput={v('startAt')} /></label>
          <label>終了<input type="datetime-local" value={ed.endAt} onInput={v('endAt')} /></label>
          <label>報酬CC<NumInput value={ed.rewardCc} onValue={(__n) => setEd({ ...ed, rewardCc: __n })} /></label>
          <label>報酬イベントP<NumInput value={ed.rewardEvt} onValue={(__n) => setEd({ ...ed, rewardEvt: __n })} /></label>
          <label>報酬アイテム（種類:ID・任意）<input value={ed.rewardItem} placeholder="actionfx:fx_pon_sakura" onInput={v('rewardItem')} /></label>
        </div>
        <div class="adm-form one"><label>内容<textarea value={ed.body} onInput={v('body')} /></label></div>
        <div class="adm-row"><button class="adm-btn primary" disabled={!ed.title || !ed.body} onClick={() => confirmOp({ title: ed.id ? 'イベントを更新' : 'イベントを追加', run: async () => { const r = ed.id ? await A(`/api/admin/events/${ed.id}`, body(), 'PUT') : await A('/api/admin/events', body()); if (r) { showToast('保存しました'); setEd(blank()); load(); } return !!r; } })}>{ed.id ? '更新…' : '追加…'}</button>{ed.id && <button class="adm-btn" onClick={() => setEd(blank())}>新規に戻す</button>}</div>
        <p class="adm-muted">プレイヤーは開催期間中に「イベント」画面から報酬を1回だけ受け取れます。</p>
      </Panel>
      <Panel title="イベント一覧"><table class="adm-t">{list.map((e) => <tr>
        <td>{e.status === 'hidden' ? '🔒 ' : ''}{e.title}</td><td>{fmt(e.start_at)}〜{fmt(e.end_at)}</td><td>{e.reward_cc ? `${e.reward_cc}CC ` : ''}{e.reward_evt ? `${e.reward_evt}EVT ` : ''}{e.reward_item ?? ''}</td>
        <td><button class="adm-btn sm" onClick={() => setEd({ id: e.id, title: e.title, body: e.body, startAt: toLocal(e.start_at), endAt: toLocal(e.end_at), rewardCc: Number(e.reward_cc), rewardEvt: Number(e.reward_evt), rewardItem: e.reward_item ?? '', status: e.status })}>編集</button>
          <button class="adm-btn sm red" onClick={() => confirmOp({ title: `「${e.title}」を削除`, danger: true, run: async () => !!(await A(`/api/admin/events/${e.id}/delete`, {})) && (load(), true) })}>削除</button></td></tr>)}</table></Panel>
    </div>
  );
}

// ---------------- 通報 ----------------
function Reports() {
  const [list, setList] = useState<any[]>([]);
  const load = () => void A('/api/admin/reports').then((r) => r && setList(r));
  useEffect(load, []);
  return (
    <Panel title={`通報（未対応 ${list.filter((r) => r.status !== 'resolved').length} 件）`}><div class="adm-scroll"><table class="adm-t">
      <tr><th>日時</th><th>対象</th><th>通報者</th><th>理由</th><th>証拠</th><th>状態</th></tr>
      {list.map((r) => <tr><td>{fmt(r.created_at)}</td><td><a href={`#/admin/players/${r.target_public_id}`}>{r.target_name}</a></td><td>{r.reporter_name}</td><td>{r.reason}</td><td>{r.evidence_reference}</td>
        <td>{r.status === 'resolved' ? '対応済' : <button class="adm-btn sm" onClick={() => confirmOp({ title: '対応済みにする', needReason: true, run: async (x) => !!(await A(`/api/admin/reports/${r.id}/resolve`, { reason: x.reason })) && (load(), true) })}>対応済みに</button>}</td></tr>)}
    </table></div></Panel>
  );
}

// ---------------- 操作履歴 ----------------
function Audit() {
  const [list, setList] = useState<any[]>([]);
  const [action, setAction] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { void A(`/api/admin/audit?limit=300${action ? `&action=${action}` : ''}`).then((r) => r && setList(r)); }, [action]);
  const short = (s: string | null) => (s && s.length > 80 ? s.slice(0, 80) + '…' : s ?? '');
  return (
    <Panel title="操作履歴（操作者・日時・変更前後・理由）" right={<select value={action} onChange={(e) => setAction((e.target as HTMLSelectElement).value)}><option value="">すべて</option>{['currency', 'item_grant', 'item_revoke', 'rank', 'suspend', 'restore', 'delete', 'role', 'role_grant', 'grant_all_currency', 'grant_all_item', 'banners', 'actionfx', 'settings', 'match_void', 'backup', 'denied'].map((a) => <option value={a}>{a}</option>)}</select>}>
      <div class="adm-scroll"><table class="adm-t"><tr><th>日時</th><th>操作者</th><th>操作</th><th>対象</th><th>変更前</th><th>変更後</th><th>理由</th></tr>
        {list.map((l) => <>
          <tr class="click" onClick={() => setOpen(open === l.id ? null : l.id)}><td>{fmt(l.created_at)}</td><td>{l.actor ?? 'システム'}</td><td>{l.action}</td><td>{l.target ?? ''}</td><td class="adm-muted">{short(l.before_value)}</td><td class="adm-muted">{short(l.after_value)}</td><td>{l.reason}</td></tr>
          {open === l.id && <tr><td colSpan={7}><pre class="adm-pre">{JSON.stringify({ detail: safeJson(l.detail), before: safeJson(l.before_value), after: safeJson(l.after_value) }, null, 1)}</pre></td></tr>}
        </>)}</table></div>
    </Panel>
  );
}
const safeJson = (s: string | null) => { try { return s ? JSON.parse(s) : null; } catch { return s; } };

// ---------------- バックアップ ----------------
function Backup() {
  const [list, setList] = useState<any[]>([]);
  const load = () => void A('/api/admin/backups').then((r) => r && setList(r));
  useEffect(load, []);
  const download = async (id: number) => {
    const r = await A(`/api/admin/backups/${id}`);
    if (!r) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(r, null, 1)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `mahjong-backup-${id}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  return (
    <Panel title="バックアップ" right={<button class="adm-btn primary" onClick={() => confirmOp({ title: 'スナップショットを作成', lines: <p>アカウント・通貨台帳・所持品・段位・設定などを保存します（パスワード等の認証情報は含みません）。</p>, run: async () => { const r = await A('/api/admin/backups', { label: 'manual' }); if (r) { showToast(`保存しました（${Math.round(r.size / 1024)}KB）`); load(); } return !!r; } })}>今すぐ作成…</button>}>
      <p class="adm-muted">設定（ガチャ・演出・ゲーム設定）の変更前の値は自動でここに保存されます。データベース全体はホスティング（Supabase）側のバックアップも併用してください。</p>
      <table class="adm-t"><tr><th>日時</th><th>種類</th><th>ラベル</th><th class="r">サイズ</th><th>作成者</th><th></th></tr>
        {list.map((b) => <tr><td>{fmt(b.created_at)}</td><td>{b.kind}</td><td>{b.label}</td><td class="r">{Math.round(Number(b.size) / 1024)}KB</td><td>{b.by}</td><td><button class="adm-btn sm" onClick={() => void download(b.id)}>ダウンロード</button></td></tr>)}</table>
    </Panel>
  );
}

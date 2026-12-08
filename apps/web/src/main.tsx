import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './styles.css';
import './noZoom';
import { applySettings, connectWs, loadCatalog, me, onWs, refreshMe, toast, token, catalog, showToast, logout, newVersion, checkVersion, refreshCatalogSoon } from './api';
import { Login } from './screens/Login';
import { Home } from './screens/Home';
import { Play, RoomScreen } from './screens/Play';
import { GameScreen } from './screens/Game';
import { Collection } from './screens/Collection';
import { Shop } from './screens/Shop';
import { ActionFxScreen } from './screens/ActionFx';
import { Social, ProfileScreen } from './screens/Social';
import { History, Replay, Stats, Ranking } from './screens/Records';
import { Missions } from './screens/Missions';
import { Settings, Help, Terms, Privacy, News, Events } from './screens/Misc';
import { AdminConsole } from './admin/AdminConsole';
import { Learn } from './screens/Learn';

import { route, go } from './nav';

const TABS: [string, string, string][] = [['/home', 'ホーム', '🏠'], ['/play', '対局', '🀄'], ['/collection', '図鑑', '📖'], ['/shop', 'ショップ', '💎'], ['/social', '交流', '💬']];
const MENU: [string, string][] = [
  ['/profile/me', 'プロフィール'], ['/stats', '戦績'], ['/history', '対局履歴・牌譜'], ['/actionfx', 'アクション演出'], ['/missions', 'ミッション・実績'], ['/ranking', 'ランキング'],
  ['/news', 'お知らせ'], ['/events', 'イベント・大会'], ['/learn', '麻雀を学ぶ'], ['/settings', '設定'], ['/help', 'ヘルプ'], ['/terms', '利用規約'], ['/privacy', 'プライバシー'],
];
const TITLES: Record<string, string> = Object.fromEntries([...TABS.map(([r, l]) => [r, l]), ...MENU, ['/admin', '管理']]);

function Shell() {
  const [side, setSide] = useState(false);
  const r = route.value;
  const parts = r.split('/').filter(Boolean);
  useEffect(() => onWs((m) => {
    if (m.t === 'matchFound') go(`/game/${m.matchId}`);
    if (m.t === 'notification') { showToast(m.type === 'message' ? `${m.payload.name}さんからメッセージ` : m.type === 'friend_request' ? `${m.payload.name}さんからフレンド申請` : m.type === 'room_invite' ? `${m.payload.name}さんから友人戦の招待` : '新しい通知'); void refreshMe(); }
  }), []);
  if (parts[0] === 'game') return <GameScreen matchId={parts[1]} />;
  // 管理コンソールは一般画面と別レイアウト（権限はサーバーが検証）
  if (parts[0] === 'admin') return <AdminConsole section={parts[1]} id={parts[2]} />;
  let page;
  switch (parts[0]) {
    case 'home': page = <Home />; break;
    case 'play': page = <Play tab={parts[1]} />; break;
    case 'room': page = <RoomScreen code={parts[1]} />; break;
    case 'collection': page = <Collection />; break;
    case 'shop': page = <Shop />; break;
    case 'actionfx': page = <ActionFxScreen />; break;
    case 'social': page = <Social />; break;
    case 'profile': page = <ProfileScreen id={parts[1]} />; break;
    case 'stats': page = <Stats />; break;
    case 'history': page = <History />; break;
    case 'replay': page = <Replay id={parts[1]} />; break;
    case 'missions': page = <Missions />; break;
    case 'ranking': page = <Ranking />; break;
    case 'news': page = <News />; break;
    case 'events': page = <Events />; break;
    case 'learn': page = <Learn />; break;
    case 'settings': page = <Settings />; break;
    case 'help': page = <Help />; break;
    case 'terms': page = <Terms />; break;
    case 'privacy': page = <Privacy />; break;
    default: page = <Home />;
  }
  const tabRoot = '/' + (parts[0] ?? 'home');
  const isTab = TABS.some(([t]) => t === tabRoot);
  const title = TITLES[r] ?? TITLES[tabRoot] ?? (parts[0] === 'replay' ? '牌譜' : parts[0] === 'room' ? '友人戦ルーム' : parts[0] === 'profile' ? 'プロフィール' : '');
  const m = me.value;
  return (
    <div class="app">
      <header class="topbar">
        {!isTab ? <button class="iconbtn" onClick={() => history.length > 1 ? history.back() : go('/home')} aria-label="戻る">←</button>
          : <button class="iconbtn" onClick={() => setSide(true)} aria-label="メニュー">☰</button>}
        <h1>{tabRoot === '/home' ? <span class="logo">MAHJONG CHRONICLE</span> : title}</h1>
        {m && <span class="cc" aria-label="所持クロニクルコイン">CC {m.cc.toLocaleString()}</span>}
        <button class="iconbtn" onClick={() => go('/social')} aria-label="通知">🔔{m?.unread ? <span class="badge">{m.unread}</span> : null}</button>
      </header>
      {page}
      <nav class="tabs">
        {TABS.map(([t, l, ic]) => <button class={tabRoot === t ? 'on' : ''} onClick={() => go(t)} aria-current={tabRoot === t}><span class="ic">{ic}</span>{l}</button>)}
      </nav>
      {side && (
        <div class="modal-bg" style={{ justifyContent: 'flex-start', padding: 0 }} onClick={() => setSide(false)}>
          <div class="side" onClick={(e) => e.stopPropagation()}>
            <div class="logo" style={{ padding: 12 }}>MAHJONG CHRONICLE</div>
            {MENU.map(([t, l]) => <button class={r === t ? 'on' : ''} onClick={() => { setSide(false); go(t); }}>{l}</button>)}
            {m?.staff && <button class="adm-link" onClick={() => { setSide(false); go('/admin'); }}>🛡 管理コンソール</button>}
            <button class="side-logout" onClick={() => { setSide(false); void logout(); }}>ログアウト</button>
          </div>
        </div>
      )}
    </div>
  );
}

function App() {
  const [ready, setReady] = useState(false);
  useEffect(() => { applySettings(); loadCatalog().then(() => refreshMe()).finally(() => setReady(true)).catch(() => {}); }, []);
  useEffect(() => { if (token.value) { connectWs(); void refreshMe(); } }, [token.value]);
  // 画面に戻った時・10分ごとに最新データ（公開された演出など）と新バージョンを確認
  useEffect(() => {
    const check = () => { if (document.visibilityState === 'visible') { refreshCatalogSoon(); void checkVersion(); } };
    document.addEventListener('visibilitychange', check);
    const t = setInterval(check, 600_000);
    return () => { document.removeEventListener('visibilitychange', check); clearInterval(t); };
  }, []);
  if (!ready || !catalog.value) return <div class="page"><p>読み込み中…</p></div>;
  return (
    <>
      {token.value && me.value ? <Shell /> : <Login />}
      {toast.value && <div class="toast" role="status">{toast.value}</div>}
      {newVersion.value && <div class="update-bar" role="status">新しいバージョンがあります<button class="btn small primary" onClick={() => location.reload()}>更新</button><button class="btn small" onClick={() => { newVersion.value = false; }}>あとで</button></div>}
    </>
  );
}

render(<App />, document.getElementById('app')!);

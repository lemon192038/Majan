import { useEffect, useRef, useState } from 'preact/hooks';
import { api, call, charById, me, refreshMe, settings, showToast, sfx } from '../api';
import { go } from '../nav';
import { Chara } from '../components/ui';

const LINES = ['今日も一局、よろしくね！', 'リーチ！…なんてね。', '牌効率、一緒に考えよう？', '次はどのモードで打つ？', 'ミッション、確認した？'];

export function Home() {
  const m = me.value;
  const p = m.profile;
  // ホームは最初にメインキャラクター（コレクションの「メインに設定」）を表示し、お気に入りはその後に切り替えて表示
  const favs: string[] = [p.main_character_id, ...p.favorite_ids.filter((x: string) => x !== p.main_character_id)];
  const [idx, setIdx] = useState(0);
  const [line, setLine] = useState<string | null>(null);
  const [missions, setMissions] = useState<any[]>([]);
  const [news, setNews] = useState<any[]>([]);
  const touch = useRef<number | null>(null);
  useEffect(() => { void call(api('/api/missions')).then((x) => x && setMissions(x)); void call(api('/api/announcements')).then((x) => x && setNews(x)); }, []);
  const cur = favs[idx % favs.length];
  const costume = cur === p.main_character_id ? p.main_costume_id : `${cur}_default`;
  const swipe = (d: number) => { setIdx((i) => (i + d + favs.length) % favs.length); setLine(null); };
  const daily = missions.filter((x) => x.period === 'daily');
  const claimLogin = async () => {
    const r = await call(api('/api/login-bonus/claim', {}));
    if (r) { showToast(`ログイン報酬 ${r.day}日目: ${r.cc} CC${r.costume ? ' + 特別衣装' : ''}`); sfx('win'); void refreshMe(); }
  };
  return (
    <div class="page">
      <div class="home-hero">
        <div class="panel" style={{ padding: 8, position: 'relative' }}
          onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
          onTouchEnd={(e) => { if (touch.current === null) return; const dx = e.changedTouches[0].clientX - touch.current; if (Math.abs(dx) > 50) swipe(dx < 0 ? 1 : -1); touch.current = null; }}>
          <Chara id={cur} costumeId={costume} h={undefined} class="hero-chara" onClick={() => { setLine(LINES[Math.floor(Math.random() * LINES.length)]); sfx('tap'); }}>
            {line && <div class="speech">{charById(cur)?.name}：{line}</div>}
          </Chara>
          {favs.length > 1 && (
            <div class="row" style={{ justifyContent: 'center', marginTop: 8 }}>
              <button class="btn small" onClick={() => swipe(-1)} aria-label="前のキャラクター">◀</button>
              <span class="muted">{idx % favs.length + 1} / {favs.length}（左右スワイプで切替）</span>
              <button class="btn small" onClick={() => swipe(1)} aria-label="次のキャラクター">▶</button>
            </div>
          )}
          {!settings.value.reduceMotion && <p class="muted" style={{ textAlign: 'center', margin: 4 }}>キャラクターをタップすると話しかけます（ボイスは準備中）</p>}
        </div>
        <div>
          <div class="panel">
            <div class="row">
              <Chara id={p.main_character_id} w={54} h={54} showName={false} />
              <div><b>{m.account.display_name}</b><br /><span class="muted">四麻 {m.ranks[4].tierName} / 三麻 {m.ranks[3].tierName}</span></div>
              <span class="spacer" />
              <button class="btn small" onClick={() => go('/collection')}>キャラ・衣装</button>
            </div>
          </div>
          <div class="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: 12 }}>
            <button class="modecard" onClick={() => go('/play/ranked')}><b>段位戦</b><span class="muted">実力を競う</span></button>
            <button class="modecard" onClick={() => go('/play/friend')}><b>友人戦</b><span class="muted">フレンドと</span></button>
            <button class="modecard" onClick={() => go('/play/cpu')}><b>CPU戦</b><span class="muted">24段階</span></button>
          </div>
          {!m.loginBonus.claimedToday && <div class="panel"><div class="row"><b>ログイン報酬 {m.loginBonus.nextDay}日目</b><span class="spacer" /><button class="btn primary" onClick={claimLogin}>受け取る</button></div></div>}
          {m.activeMatch && <div class="panel"><div class="row"><b>対局中の試合があります</b><span class="spacer" /><button class="btn primary" onClick={() => go(`/game/${m.activeMatch}`)}>復帰する</button></div></div>}
          <div class="panel">
            <div class="row"><h2 style={{ margin: 0 }}>デイリーミッション</h2><span class="spacer" /><button class="btn small" onClick={() => go('/missions')}>すべて</button></div>
            {daily.map((d) => <div class="row" style={{ marginTop: 6 }}><span style={{ flex: 1 }}>{d.name}</span><div class="bar" style={{ width: 90 }}><i style={{ width: `${(d.progress / d.target) * 100}%` }} /></div><span class="muted">{d.claimed ? '受取済' : `${d.progress}/${d.target}`}</span></div>)}
          </div>
          <div class="panel" onClick={() => go('/events')} style={{ background: 'linear-gradient(135deg,#5a2a8a,#1c2a6a)' }}>
            <b style={{ color: 'var(--gold2)' }}>イベント</b><div class="muted">開催中のイベント・大会を確認</div>
          </div>
          <div class="panel">
            <h2>お知らせ</h2>
            {news.length === 0 ? <p class="muted">現在お知らせはありません。</p> : news.slice(0, 3).map((n) => <div><b>{n.title}</b><p class="muted">{n.body}</p></div>)}
          </div>
        </div>
      </div>
    </div>
  );
}

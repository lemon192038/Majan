import { useEffect, useState } from 'preact/hooks';
import { api, call, catalog, me, onWs, refreshMe, showToast } from '../api';
import { go } from '../nav';
import { Chara, Modal, Seg, fmtDate } from '../components/ui';

export function Social() {
  const [tab, setTab] = useState<'friends' | 'chat' | 'notif' | 'search'>('friends');
  const [fl, setFl] = useState<any>(null);
  const [convs, setConvs] = useState<any[]>([]);
  const [notifs, setNotifs] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<any[]>([]);
  const [code, setCode] = useState('');
  const [dm, setDm] = useState<{ publicId: string; name: string } | null>(null);
  const load = () => {
    void call(api('/api/friends')).then((x) => x && setFl(x));
    void call(api('/api/conversations')).then((x) => x && setConvs(x));
    void call(api('/api/notifications')).then((x) => x && setNotifs(x));
  };
  useEffect(() => { load(); return onWs((m) => { if (m.t === 'notification') load(); }); }, []);
  useEffect(() => { if (tab === 'notif') void api('/api/notifications/read', {}).then(() => refreshMe()); }, [tab]);
  if (!fl) return <div class="page">読み込み中…</div>;
  const notifText = (n: any) => ({
    friend_request: `${n.payload.name}さんからフレンド申請が届きました`, friend_accepted: `${n.payload.name}さんがフレンド申請を承認しました`,
    message: `${n.payload.name}さんからメッセージが届きました`, room_invite: `${n.payload.name}さんから友人戦に招待されました（コード ${n.payload.code}）`,
  } as Record<string, string>)[n.type] ?? n.type;
  return (
    <div class="page">
      <div class="row" style={{ marginBottom: 10 }}>
        <Seg value={tab} options={[['friends', `フレンド${fl.incoming.length ? `(${fl.incoming.length})` : ''}`], ['chat', 'チャット'], ['notif', `通知${me.value.unread ? `(${me.value.unread})` : ''}`], ['search', '検索・申請']]} onChange={setTab} />
      </div>
      {tab === 'friends' && <>
        {fl.incoming.length > 0 && <div class="panel"><h2>届いた申請</h2>{fl.incoming.map((r: any) => (
          <div class="row"><b>{r.name}</b><span class="muted">ID {r.public_id}</span><span class="spacer" />
            <button class="btn small primary" onClick={async () => { await call(api(`/api/friends/requests/${r.id}/accept`, {})); load(); }}>承認</button>
            <button class="btn small" onClick={async () => { await call(api(`/api/friends/requests/${r.id}/reject`, {})); load(); }}>拒否</button></div>))}</div>}
        <div class="panel"><h2>フレンド {fl.friends.length}/{fl.limit}</h2>
          <div class="list">{fl.friends.map((f: any) => (
            <div class="row"><Chara id={f.mainCharacterId} w={40} h={40} showName={false} /><b>{f.name}</b><span class="chip">{f.status}</span><span class="spacer" />
              <button class="btn small" onClick={() => setDm(f)}>チャット</button>
              <button class="btn small" onClick={() => go(`/profile/${f.publicId}`)}>プロフィール</button></div>))}
            {fl.friends.length === 0 && <p class="muted">フレンドはまだいません。「検索・申請」から申請できます。</p>}</div>
          {fl.outgoing.length > 0 && <p class="muted">申請中: {fl.outgoing.map((o: any) => o.name).join('、')}</p>}
        </div>
      </>}
      {tab === 'chat' && <div class="panel"><h2>個別チャット</h2><div class="list">
        {convs.map((c) => <div class="row" onClick={() => setDm(c)}><b>{c.name}</b>{c.unread > 0 && <span class="badge" style={{ position: 'static' }}>{c.unread}</span>}<span class="spacer" /><span class="muted">{fmtDate(c.last.created_at)}</span></div>)}
        {convs.length === 0 && <p class="muted">メッセージはありません。初期設定では、フレンド以外からのメッセージは届きません（設定で変更可）。</p>}
      </div></div>}
      {tab === 'notif' && <div class="panel"><h2>通知</h2><div class="list">
        {notifs.map((n) => <div class="row"><span style={{ fontWeight: n.read_at ? 400 : 700 }}>{notifText(n)}</span><span class="spacer" />
          {n.type === 'room_invite' && <button class="btn small" onClick={async () => { const r = await call(api(`/api/rooms/${n.payload.code}/join`, {})); if (r) go(`/room/${r.code}`); }}>参加</button>}
          {n.type === 'message' && <button class="btn small" onClick={() => setDm({ publicId: n.payload.from, name: n.payload.name })}>開く</button>}
          <span class="muted">{fmtDate(n.created_at)}</span></div>)}
        {notifs.length === 0 && <p class="muted">通知はありません。</p>}
      </div></div>}
      {tab === 'search' && <>
        <div class="panel"><h2>あなたのフレンドコード</h2><p style={{ fontSize: 22, letterSpacing: 3 }}><b>{me.value.account.friend_code}</b>　<span class="muted" style={{ fontSize: 14 }}>プレイヤーID {me.value.account.public_id}</span></p></div>
        <div class="panel"><h2>フレンドコードで申請</h2><div class="row"><input value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} placeholder="8文字のコード" /><button class="btn primary" onClick={async () => { if (await call(api('/api/friends/request', { friendCode: code }))) { showToast('申請しました'); load(); } }}>申請</button></div></div>
        <div class="panel"><h2>プレイヤー検索（ID・名前）</h2>
          <div class="row"><input value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} placeholder="プレイヤーIDまたは名前" /><button class="btn" onClick={async () => setFound((await call(api(`/api/players/search?q=${encodeURIComponent(q)}`))) ?? [])}>検索</button></div>
          <div class="list">{found.map((f) => <div class="row"><Chara id={f.mainCharacterId} w={36} h={36} showName={false} /><b>{f.name}</b><span class="spacer" /><button class="btn small" onClick={() => go(`/profile/${f.publicId}`)}>プロフィール</button>
            <button class="btn small primary" onClick={async () => { if (await call(api('/api/friends/request', { publicId: f.publicId }))) showToast('申請しました'); }}>申請</button></div>)}</div>
        </div>
      </>}
      {dm && <DmModal peer={dm} onClose={() => { setDm(null); load(); }} />}
    </div>
  );
}

export function DmModal(p: { peer: { publicId: string; name: string }; onClose: () => void }) {
  const cat = catalog.value;
  const [msgs, setMsgs] = useState<any[]>([]);
  const [text, setText] = useState('');
  const load = () => call(api(`/api/messages/${p.peer.publicId}`)).then((x) => x && setMsgs(x));
  useEffect(() => { void load(); return onWs((m) => { if (m.t === 'notification' && m.type === 'message' && m.payload.from === p.peer.publicId) void load(); }); }, []);
  const send = async (body: any) => {
    const r = await call(api(`/api/messages/${p.peer.publicId}`, body));
    if (r) { setText(''); void load(); if (r.personalInfoWarning) showToast('個人情報（電話番号・メールアドレス・住所など）の送信にご注意ください'); }
  };
  const render = (m: any) => (m.message_type === 'stamp' ? <span style={{ fontSize: 30 }}>{cat.stamps.find((s: any) => s.id === m.content)?.emoji}</span> : m.message_type === 'phrase' ? cat.phrases.find((x: any) => x.id === m.content)?.text : m.content);
  return (
    <Modal title={`${p.peer.name}さんとのチャット`} onClose={p.onClose}>
      <div class="chat-log">{msgs.map((m) => <div class={`msg ${m.mine ? 'mine' : ''}`}>{render(m)}<div class="muted" style={{ fontSize: 10 }}>{fmtDate(m.created_at)}</div></div>)}</div>
      <div class="row" style={{ marginTop: 8 }}><input value={text} maxLength={200} onInput={(e) => setText((e.target as HTMLInputElement).value)} style={{ flex: 1 }} placeholder="メッセージ（200文字まで）" /><button class="btn primary" onClick={() => send({ text })}>送信</button></div>
      <div class="row" style={{ marginTop: 6 }}>{cat.phrases.slice(0, 6).map((x: any) => <button class="btn small" onClick={() => send({ phraseId: x.id })}>{x.text}</button>)}</div>
      <div class="row" style={{ marginTop: 6 }}>{cat.stamps.filter((s: any) => s.setId === 'stamp_basic').map((s: any) => <button class="btn small" style={{ fontSize: 20 }} onClick={() => send({ stampId: s.id })}>{s.emoji}</button>)}</div>
    </Modal>
  );
}

export function ProfileScreen(p: { id: string }) {
  const isMe = p.id === 'me';
  const [prof, setProf] = useState<any>(null);
  const [report, setReport] = useState(false);
  const [reason, setReason] = useState('');
  const [dm, setDm] = useState(false);
  const [bio, setBio] = useState(me.value.profile.bio);
  const cat = catalog.value;
  const pid = isMe ? me.value.account.public_id : p.id;
  useEffect(() => { void call(api(`/api/players/${pid}`)).then(setProf); }, [pid]);
  if (!prof) return <div class="page">読み込み中…</div>;
  const title = cat.cosmetics.find((c: any) => c.id === prof.titleId)?.name;
  const frame = cat.cosmetics.find((c: any) => c.id === prof.frameId)?.color;
  const bg = cat.cosmetics.find((c: any) => c.id === prof.backgroundId)?.color;
  const vis = me.value.profile.visibility;
  const setVis = async (k: string, v: boolean) => { await call(api('/api/me/profile', { visibility: { ...vis, [k]: v } }, 'PATCH')); void refreshMe(); };
  return (
    <div class="page">
      <div class="panel" style={{ background: `linear-gradient(135deg, ${bg ?? '#1a1f5c'}, #1a1f5c)`, border: `2px solid ${frame ?? 'var(--gold)'}` }}>
        <div class="row" style={{ alignItems: 'flex-start' }}>
          <Chara id={prof.mainCharacterId} costumeId={prof.mainCostumeId} w={140} h={190} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <h2 style={{ margin: 0 }}>{prof.name}</h2>
            {title && <span class="chip" style={{ color: 'var(--gold2)' }}>{title}</span>}
            <p class="muted">プレイヤーID {prof.publicId} ・ 登録日 {new Date(prof.createdAt).toLocaleDateString('ja-JP')}{!isMe && ` ・ ${prof.status}`}</p>
            <p>四麻 <b>{prof.ranks[4].tierName}</b>（{prof.ranks[4].points}pt） / 三麻 <b>{prof.ranks[3].tierName}</b>（{prof.ranks[3].points}pt）</p>
            {prof.stats && <p>対局数 {prof.stats.games} ・ 平均順位 {prof.stats.avgRank ? prof.stats.avgRank.toFixed(2) : '—'}</p>}
            {prof.bio !== undefined && <p>{prof.bio || <span class="muted">自己紹介は未設定です</span>}</p>}
            <div class="row">{prof.favoriteIds.map((id: string) => <Chara id={id} w={50} h={60} showName={false} />)}{prof.supportIds.length > 0 && <span class="muted">サポート:</span>}{prof.supportIds.map((id: string) => <Chara id={id} w={40} h={48} showName={false} />)}</div>
          </div>
        </div>
      </div>
      {isMe ? (
        <div class="panel">
          <h2>プロフィール編集</h2>
          <textarea value={bio} maxLength={200} rows={3} style={{ width: '100%' }} onInput={(e) => setBio((e.target as HTMLTextAreaElement).value)} placeholder="自己紹介（200文字まで）" />
          <button class="btn" onClick={async () => { if (await call(api('/api/me/profile', { bio }, 'PATCH'))) { showToast('保存しました'); void refreshMe(); } }}>保存</button>
          <h3>公開設定</h3>
          {([['stats', '戦績'], ['lastLogin', '最終ログイン'], ['characters', '所有キャラクター'], ['costumes', '所有衣装'], ['history', '対局履歴'], ['bio', '自己紹介'], ['online', 'オンライン状態']] as [string, string][]).map(([k, l]) => (
            <label class="row" style={{ minHeight: 40 }}><input type="checkbox" checked={vis[k]} onChange={(e) => setVis(k, (e.target as HTMLInputElement).checked)} style={{ width: 24, minHeight: 24 }} />{l}を公開</label>
          ))}
          <h3>メッセージ受信</h3>
          <Seg value={me.value.profile.dm_policy} options={[['friends', 'フレンドのみ'], ['all', '全員'], ['none', '受け取らない']]} onChange={async (v) => { await call(api('/api/me/profile', { dm_policy: v }, 'PATCH')); void refreshMe(); }} />
          <h3>称号・フレーム・背景</h3><button class="btn" onClick={() => go('/collection')}>図鑑の「装飾」で変更</button>
        </div>
      ) : (
        <div class="panel"><div class="row">
          {!prof.isFriend && <button class="btn primary" onClick={async () => { if (await call(api('/api/friends/request', { publicId: prof.publicId }))) showToast('フレンド申請を送りました'); }}>フレンド申請</button>}
          {prof.acceptsDm && <button class="btn" onClick={() => setDm(true)}>チャット</button>}
          {prof.isFriend && <button class="btn" onClick={async () => { const r = await call(api('/api/rooms', { players: 4, length: 'tonpuu' })); if (r) { await call(api(`/api/rooms/${r.code}/invite`, { publicId: prof.publicId })); go(`/room/${r.code}`); } }}>友人戦に招待</button>}
          {prof.isFriend && <button class="btn" onClick={async () => { if (confirm('フレンドを解除しますか？')) { await call(api(`/api/friends/${prof.publicId}`, undefined, 'DELETE')); go('/social'); } }}>フレンド解除</button>}
          <button class="btn danger" onClick={async () => { if (confirm('ブロックしますか？相手のメッセージ・スタンプが表示されなくなります。')) { await call(api('/api/blocks', { publicId: prof.publicId })); go('/social'); } }}>ブロック</button>
          <button class="btn danger" onClick={() => setReport(true)}>通報</button>
        </div></div>
      )}
      {report && <Modal title="通報" onClose={() => setReport(false)}>
        <select value={reason} onChange={(e) => setReason((e.target as HTMLSelectElement).value)} style={{ width: '100%' }}>
          <option value="">理由を選択</option><option>不適切な名前・プロフィール</option><option>不適切なチャット</option><option>迷惑行為・スパム</option><option>不正行為の疑い</option><option>その他</option>
        </select>
        <br /><br /><button class="btn danger" disabled={!reason} onClick={async () => { if (await call(api('/api/reports', { publicId: prof.publicId, reason }))) { showToast('通報を受け付けました'); setReport(false); } }}>送信</button>
      </Modal>}
      {dm && <DmModal peer={{ publicId: prof.publicId, name: prof.name }} onClose={() => setDm(false)} />}
    </div>
  );
}

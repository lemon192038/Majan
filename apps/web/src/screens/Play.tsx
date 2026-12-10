import { useEffect, useState } from 'preact/hooks';
import { api, call, catalog, me, onWs, refreshMe, showToast } from '../api';
import { go } from '../nav';
import { Chara, Seg } from '../components/ui';

const LAST_CPU_KEY = 'mc_last_cpu';

export function RuleOptions(p: { rules: any; set: (r: any) => void; players: number }) {
  const t = (k: string, label: string) => (
    <label class="row" style={{ minHeight: 40 }}><input type="checkbox" checked={p.rules[k] !== false} onChange={(e) => p.set({ ...p.rules, [k]: (e.target as HTMLInputElement).checked })} style={{ minHeight: 24, width: 24 }} />{label}</label>
  );
  return (
    <div>
      {t('aka', '赤ドラあり')}{t('kuitan', '喰いタンあり')}
      <label class="row" style={{ minHeight: 40 }}><input type="checkbox" checked={!!p.rules.kuikae} onChange={(e) => p.set({ ...p.rules, kuikae: (e.target as HTMLInputElement).checked })} style={{ minHeight: 24, width: 24 }} />喰い替えを許可</label>
      {t('abortiveDraws', '途中流局あり')}
      <div class="row">複数ロン: <Seg value={p.rules.multiRon ?? 'atamahane'} options={[['atamahane', '頭ハネ'], ['double', 'ダブロン']]} onChange={(v) => p.set({ ...p.rules, multiRon: v })} /></div>
    </div>
  );
}

function CpuPicker(p: { cpu: any; set: (c: any) => void; idx: number }) {
  const cat = catalog.value;
  return (
    <div class="panel" style={{ background: '#151a4a' }}>
      <div class="row">
        <Chara id={p.cpu.characterId} w={48} h={48} showName={false} />
        <b>CPU {p.idx + 1}</b>
      </div>
      <div class="row" style={{ marginTop: 6 }}>
        <label>難易度 <select value={p.cpu.level} onChange={(e) => p.set({ ...p.cpu, level: Number((e.target as HTMLSelectElement).value) })}>
          {cat.cpu.levels.map((n: string, i: number) => <option value={i + 1}>{i + 1}. {n}</option>)}
        </select></label>
        <label>性格 <select value={p.cpu.personality} onChange={(e) => p.set({ ...p.cpu, personality: (e.target as HTMLSelectElement).value })}>
          {cat.cpu.personalities.map((x: any) => <option value={x.id}>{x.name}</option>)}
        </select></label>
        <label>見た目 <select value={p.cpu.characterId} onChange={(e) => p.set({ ...p.cpu, characterId: (e.target as HTMLSelectElement).value })}>
          {cat.characters.map((c: any) => <option value={c.id}>{c.name}</option>)}
        </select></label>
      </div>
      <p class="muted" style={{ margin: '4px 0 0' }}>{cat.cpu.personalities.find((x: any) => x.id === p.cpu.personality)?.description}。キャラクターとCPUの強さは無関係です。</p>
    </div>
  );
}

export function Play(p: { tab?: string }) {
  const tab = p.tab ?? 'menu';
  const cat = catalog.value;
  const saved = JSON.parse(localStorage.getItem(LAST_CPU_KEY) ?? 'null');
  const [players, setPlayers] = useState<3 | 4>(saved?.players ?? 4);
  const [length, setLength] = useState<'tonpuu' | 'hanchan'>(saved?.length ?? 'tonpuu');
  const [rules, setRules] = useState<any>(saved?.rules ?? {});
  const randChar = () => cat.characters[Math.floor(Math.random() * cat.characters.length)].id;
  const [cpus, setCpus] = useState<any[]>(saved?.cpus ?? [0, 1, 2].map(() => ({ level: 8, personality: 'balance', characterId: randChar() })));
  const [queue, setQueue] = useState<any>(null);
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [roomPw, setRoomPw] = useState('');
  const [spectate, setSpectate] = useState(true);
  const [rooms, setRooms] = useState<any[]>([]);
  useEffect(() => { if (tab === 'friend') void call(api('/api/rooms')).then((r) => r && setRooms(r)); }, [tab]);
  useEffect(() => () => { if (queue?.status === 'waiting') void api('/api/queue/leave', {}); }, [queue]);
  useEffect(() => onWs((m) => { if (m.t === 'matchFound') setQueue(null); if (m.t === 'queueError') { setQueue(null); showToast(m.message); } }), []);

  const startCpu = async () => {
    localStorage.setItem(LAST_CPU_KEY, JSON.stringify({ players, length, rules, cpus }));
    await refreshMe();
    if (me.value?.activeMatch) { showToast('対局中の試合に復帰します'); return go(`/game/${me.value.activeMatch}`); }
    const r = await call(api('/api/matches/cpu', { players, length, rules, cpus: cpus.slice(0, players - 1) }));
    if (r) go(`/game/${r.matchId}`);
  };
  const joinQueue = async () => {
    const r = await call(api('/api/queue/join', { players, length }));
    if (r?.status === 'matched') go(`/game/${r.matchId}`); else if (r) setQueue(r);
  };
  const createRoom = async () => {
    const r = await call(api('/api/rooms', { players, length, rules, password: roomPw, allowSpectate: spectate }));
    if (r) go(`/room/${r.code}`);
  };
  const joinRoom = async (c = code, password = pw) => {
    const r = await call(api(`/api/rooms/${encodeURIComponent(c.trim().toUpperCase())}/join`, { password }));
    if (r) go(`/room/${r.code}`);
  };
  const common = (
    <div class="row">
      <Seg value={players} options={[[4, '四人麻雀'], [3, '三人麻雀']]} onChange={setPlayers} />
      <Seg value={length} options={[['tonpuu', '東風戦'], ['hanchan', '東南戦']]} onChange={setLength} />
    </div>
  );

  if (tab === 'menu') {
    const modes = [
      ['ranked', '段位戦', '実力に応じて段位が変動します', '参加条件: なし / 報酬: 段位pt・30CC', '開催中'],
      ['friend', '友人戦', 'ルームを作ってフレンドと対局', '参加条件: なし / 報酬: 30CC', '開催中'],
      ['cpu', 'CPU戦', '24段階の難易度×12性格のCPUと練習', '参加条件: なし / 報酬: 30CC', '開催中'],
      ['tournament', '大会戦', '定期大会・トーナメント', '参加条件: 開催時に告知', '準備中'],
      ['event', 'イベント戦', '季節イベント・特殊ルール戦', '報酬: CC・限定装飾', '準備中'],
    ];
    return (
      <div class="page"><div class="grid wide">
        {modes.map(([id, name, desc, cond, st]) => (
          <button class="modecard" onClick={() => (st === '開催中' ? go(`/play/${id}`) : go('/events'))}>
            <b>{name}</b><div>{desc}</div><div class="muted">{cond}</div><span class={`chip ${st === '開催中' ? 'ok' : 'muted'}`}>{st}</span>
          </button>
        ))}
      </div></div>
    );
  }
  if (tab === 'cpu') return (
    <div class="page">
      <div class="panel"><h2>CPU戦</h2>{common}<h3>ルール</h3><RuleOptions rules={rules} set={setRules} players={players} /></div>
      {cpus.slice(0, players - 1).map((c, i) => <CpuPicker cpu={c} idx={i} set={(nc) => setCpus(cpus.map((x, j) => (j === i ? nc : x)))} />)}
      <button class="btn primary" style={{ width: '100%', minHeight: 56 }} onClick={startCpu}>対局開始</button>
    </div>
  );
  if (tab === 'ranked') return (
    <div class="page">
      <div class="panel">
        <h2>段位戦</h2>
        {common}
        <p class="muted">現在の段位: 四麻 {me.value.ranks[4].tierName}（{me.value.ranks[4].points}pt） / 三麻 {me.value.ranks[3].tierName}（{me.value.ranks[3].points}pt）</p>
        <p class="muted">段位戦は標準ルール固定です。待ち時間が長いときは、あなたの段位に近い実力の対戦相手（AIを含む）とマッチングします。AIは公開情報のみで打牌し、不正な情報は一切参照しません。アシストは全員共通の範囲（待ち牌表示のみ）です。</p>
        {queue ? (
          <div class="row"><b>マッチング中… {queue.waiting}/{queue.need}人</b><span class="spacer" /><button class="btn" onClick={async () => { await api('/api/queue/leave', {}); setQueue(null); }}>キャンセル</button></div>
        ) : <button class="btn primary" style={{ width: '100%' }} onClick={joinQueue}>マッチング開始</button>}
      </div>
    </div>
  );
  if (tab === 'friend') return (
    <div class="page">
      <div class="panel">
        <h2>ルームに参加</h2>
        <div class="row"><input placeholder="招待コード" value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} maxLength={6} /><input placeholder="パスワード（任意）" value={pw} onInput={(e) => setPw((e.target as HTMLInputElement).value)} /><button class="btn primary" onClick={() => joinRoom()}>参加</button></div>
      </div>
      <div class="panel">
        <h2>ルームを作成</h2>
        {common}
        <h3>ルール（開始前に全員へ表示されます）</h3>
        <RuleOptions rules={rules} set={setRules} players={players} />
        <div class="row"><input placeholder="パスワード（任意）" value={roomPw} onInput={(e) => setRoomPw((e.target as HTMLInputElement).value)} />
          <label class="row"><input type="checkbox" checked={spectate} onChange={(e) => setSpectate((e.target as HTMLInputElement).checked)} style={{ width: 24, minHeight: 24 }} />観戦を許可</label></div>
        <br /><button class="btn primary" onClick={createRoom}>作成</button>
      </div>
      <div class="panel">
        <h2>公開ルーム</h2>
        {rooms.length === 0 ? <p class="muted">現在公開ルームはありません。</p> : rooms.map((r) => (
          <div class="row"><b>{r.code}</b><span>{r.players === 4 ? '四麻' : '三麻'} {r.length === 'tonpuu' ? '東風' : '東南'}</span><span class="muted">{r.seats.filter(Boolean).length}/{r.players}</span><span class="spacer" /><button class="btn small" onClick={() => joinRoom(r.code, '')}>参加</button></div>
        ))}
      </div>
    </div>
  );
  return <div class="page"><div class="panel"><p>このモードは準備中です。</p><button class="btn" onClick={() => go('/play')}>戻る</button></div></div>;
}

/** CPUの強さ・性格（・見た目）の選択（友人戦の席編集・補充設定。D-087） */
function CpuSelects(p: { cpu: any; set: (c: any) => void; look?: boolean }) {
  const cat = catalog.value;
  return (
    <div class="cpu-sel">
      <label>強さ <select value={p.cpu.level} onChange={(e) => p.set({ ...p.cpu, level: Number((e.target as HTMLSelectElement).value) })}>
        {cat.cpu.levels.map((n: string, i: number) => <option value={i + 1}>{i + 1}. {n}</option>)}
      </select></label>
      <label>性格 <select value={p.cpu.personality} onChange={(e) => p.set({ ...p.cpu, personality: (e.target as HTMLSelectElement).value })}>
        {cat.cpu.personalities.map((x: any) => <option value={x.id}>{x.name}</option>)}
      </select></label>
      {p.look && <label>見た目 <select value={p.cpu.characterId} onChange={(e) => p.set({ ...p.cpu, characterId: (e.target as HTMLSelectElement).value })}>
        {cat.characters.filter((c: any) => c.releaseStatus !== 'hidden' || c.id === p.cpu.characterId).map((c: any) => <option value={c.id}>{c.name}</option>)}
      </select></label>}
    </div>
  );
}
const ROOM_CPU_KEY = 'mc_room_cpu';

export function RoomScreen(p: { code: string }) {
  // 追加・補充するCPUの既定（端末に保存）
  const [def, setDefRaw] = useState<any>(() => { try { return { level: 8, personality: 'balance', ...JSON.parse(localStorage.getItem(ROOM_CPU_KEY) ?? '{}') }; } catch { return { level: 8, personality: 'balance' }; } });
  const setDef = (c: any) => { setDefRaw(c); try { localStorage.setItem(ROOM_CPU_KEY, JSON.stringify({ level: c.level, personality: c.personality })); } catch { /* 保存不可は無視 */ } };
  const [room, setRoom] = useState<any>(null);
  const [friends, setFriends] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const cat = catalog.value;
  const isHost = room && room.hostPublicId === me.value.account.public_id;
  useEffect(() => {
    void call(api(`/api/rooms/${p.code}`)).then((r) => { if (r) { setRoom(r); if (r.matchId) go(`/game/${r.matchId}`); } else go('/play/friend'); });
    void call(api('/api/friends')).then((f) => f && setFriends(f.friends));
    return onWs((m) => {
      if (m.t === 'room' && m.room.code === p.code) { setRoom(m.room); if (m.room.matchId) go(`/game/${m.room.matchId}`); }
      if (m.t === 'roomClosed' && m.code === p.code) { showToast('ルームが解散しました。'); go('/play/friend'); }
    });
  }, [p.code]);
  if (!room) return <div class="page">読み込み中…</div>;
  const r = room.rules;
  return (
    <div class="page">
      <div class="panel">
        <div class="row"><h2 style={{ margin: 0 }}>ルーム {room.code}</h2><span class="muted">{room.hasPassword ? '🔒パスワードあり' : ''}</span><span class="spacer" />
          <button class="btn small" onClick={() => { navigator.clipboard?.writeText(room.code); showToast('招待コードをコピーしました'); }}>コードをコピー</button></div>
        <p>ルール: {room.players === 4 ? '四人麻雀' : '三人麻雀'} / {room.length === 'tonpuu' ? '東風戦' : '東南戦'} / 赤{r.aka ? 'あり' : 'なし'} / 喰いタン{r.kuitan ? 'あり' : 'なし'} / 喰い替え{r.kuikae ? '可' : '不可'} / 途中流局{r.abortiveDraws ? 'あり' : 'なし'} / {r.multiRon === 'double' ? 'ダブロンあり' : '頭ハネ'} / 持ち点{r.startPoints} / 観戦{room.allowSpectate ? '可' : '不可'}</p>
        <p class="muted">ルールは開始後に変更できません。</p>
      </div>
      <div class="grid">
        {room.seats.map((s: any, i: number) => (
          <div class="panel">
            {s ? <><Chara id={s.characterId} h={90} /><div>{s.name}</div>
              {s.cpu && !isHost && <div class="muted">Lv{s.cpu.level} {cat.cpu.levels[s.cpu.level - 1]} / {cat.cpu.personalities.find((x: any) => x.id === s.cpu.personality)?.name}</div>}
              {isHost && s.cpu && <CpuSelects look cpu={{ ...s.cpu, characterId: s.characterId }} set={(c) => call(api(`/api/rooms/${room.code}/cpu`, { seat: i, cpu: c }))} />}
              {isHost && s.cpu && <button class="btn small" onClick={() => call(api(`/api/rooms/${room.code}/cpu`, { seat: i, cpu: null }))}>外す</button>}</>
              : <><p class="muted">空席</p>{isHost && <button class="btn small" onClick={() => call(api(`/api/rooms/${room.code}/cpu`, { seat: i, cpu: def }))}>CPUを追加</button>}</>}
          </div>
        ))}
      </div>
      {isHost && (
        <div class="panel">
          <h3 style={{ marginTop: 0 }}>追加・補充するCPU</h3>
          <CpuSelects cpu={def} set={setDef} />
          <p class="muted" style={{ margin: '4px 0 8px' }}>「CPUを追加」と開始時の空席補充はこの設定になります。追加済みのCPUは各席で変更できます。キャラクターとCPUの強さは無関係です。</p>
          <div class="row"><button class="btn primary" onClick={() => call(api(`/api/rooms/${room.code}/start`, { fillCpu: true, cpu: def }))}>開始（空席はCPU補充）</button></div>
          <h3>フレンドを招待</h3>
          <div class="row">{friends.map((f) => <button class="btn small" onClick={async () => { if (await call(api(`/api/rooms/${room.code}/invite`, { publicId: f.publicId }))) showToast(`${f.name}さんを招待しました`); }}>{f.name}</button>)}{friends.length === 0 && <span class="muted">フレンドがいません</span>}</div>
        </div>
      )}
      <div class="panel">
        <h3>ルームチャット</h3>
        <div class="chat-log">{room.chat.map((c: any) => <div class="msg"><b>{c.name}</b>: {c.type === 'text' ? c.content : c.type === 'stamp' ? cat.stamps.find((s: any) => s.id === c.content)?.emoji : cat.phrases.find((x: any) => x.id === c.content)?.text}</div>)}</div>
        <div class="row" style={{ marginTop: 6 }}>
          <input value={msg} onInput={(e) => setMsg((e.target as HTMLInputElement).value)} maxLength={200} placeholder="メッセージ" style={{ flex: 1 }} />
          <button class="btn" onClick={async () => { if (await call(api(`/api/rooms/${room.code}/chat`, { text: msg }))) setMsg(''); }}>送信</button>
        </div>
        <div class="row" style={{ marginTop: 6 }}>{cat.phrases.slice(0, 5).map((x: any) => <button class="btn small" onClick={() => call(api(`/api/rooms/${room.code}/chat`, { phraseId: x.id }))}>{x.text}</button>)}</div>
      </div>
      <button class="btn danger" onClick={async () => { await call(api(`/api/rooms/${room.code}/leave`, {})); go('/play/friend'); }}>退出</button>
    </div>
  );
}

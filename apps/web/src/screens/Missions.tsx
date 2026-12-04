import { useEffect, useState } from 'preact/hooks';
import { api, call, me, refreshMe, showToast } from '../api';

export function Missions() {
  const [list, setList] = useState<any[] | null>(null);
  const load = () => call(api('/api/missions')).then(setList);
  useEffect(() => { void load(); }, []);
  const claim = async (id: string) => { const r = await call(api(`/api/missions/${id}/claim`, {})); if (r) { showToast(`${r.reward} CC を受け取りました`); void load(); void refreshMe(); } };
  const lb = me.value.loginBonus;
  if (!list) return <div class="page">読み込み中…</div>;
  const section = (period: string, title: string) => (
    <div class="panel"><h2>{title}</h2>
      {list.filter((m) => m.period === period).map((m) => (
        <div class="row" style={{ padding: '6px 0' }}>
          <span style={{ flex: 1 }}>{m.name}<br /><span class="muted">報酬 {m.reward} CC</span></span>
          <div class="bar" style={{ width: 100 }}><i style={{ width: `${(m.progress / m.target) * 100}%` }} /></div>
          <span class="muted" style={{ width: 60 }}>{m.progress}/{m.target}</span>
          {m.claimed ? <span class="chip ok">受取済</span> : <button class="btn small primary" disabled={!m.completed} onClick={() => claim(m.id)}>受け取る</button>}
        </div>
      ))}
    </div>
  );
  return (
    <div class="page">
      <div class="panel"><h2>ログイン報酬（30日サイクル）</h2>
        <p class="muted">累計 {lb.totalDays}日。連続ログインが途切れても進捗はリセットされません。30日目は特別衣装（所持済みなら3000CC）。</p>
        <div class="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(70px, 1fr))' }}>
          {lb.rewards.map((r: any, i: number) => {
            const day = i + 1, cycleDone = lb.totalDays % 30 || (lb.totalDays && lb.claimedToday ? 30 : 0);
            return <div class="panel" style={{ padding: 6, textAlign: 'center', opacity: day <= cycleDone ? 0.5 : 1, border: day === lb.nextDay && !lb.claimedToday ? '2px solid var(--gold2)' : undefined }}>
              <div class="muted">{day}日</div><b>{r.costume ? '衣装' : `${r.cc}`}</b></div>;
          })}
        </div>
      </div>
      {section('daily', 'デイリーミッション')}
      {section('weekly', 'ウィークリーミッション')}
      {section('long', '長期ミッション・実績')}
      <p class="muted">勝敗に関係なく達成できるミッションを中心にしています。放置・途中退出された対局は報酬の対象外です。</p>
    </div>
  );
}

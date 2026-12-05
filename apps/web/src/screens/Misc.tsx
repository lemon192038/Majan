import { useEffect, useState } from 'preact/hooks';
import { api, call, catalog, saveSettings, settings, showToast } from '../api';
import { go } from '../nav';
import { Seg, fmtDate } from '../components/ui';

export function Settings() {
  const s = settings.value;
  const row = (label: string, ctl: any) => <div class="row" style={{ padding: '8px 0', borderBottom: '1px solid #2a2f6a' }}><span style={{ flex: 1 }}>{label}</span>{ctl}</div>;
  const toggle = (k: 'reduceMotion' | 'confirmRiichi' | 'showStamps') => <Seg value={s[k] ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(v) => saveSettings({ [k]: v === 1 })} />;
  return (
    <div class="page">
      <div class="panel"><h2>表示</h2>
        {row('文字サイズ', <Seg value={s.fontScale} options={[[0.9, '小'], [1, '標準'], [1.15, '大'], [1.3, '特大']]} onChange={(v) => saveSettings({ fontScale: v })} />)}
        {row('演出を減らす', toggle('reduceMotion'))}
        {row('スタンプを表示', toggle('showStamps'))}
        {row('募集演出の品質', <Seg value={s.gachaQuality} options={[['auto', '自動'], ['low', '低'], ['mid', '中'], ['high', '高']]} onChange={(v) => saveSettings({ gachaQuality: v })} />)}
      </div>
      <div class="panel"><h2>対局演出</h2>
        {row('CPU打牌演出', <Seg value={s.fxCpuDiscard ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(v) => saveSettings({ fxCpuDiscard: v === 1 })} />)}
        {row('CPU鳴き演出', <Seg value={s.fxCpuCall ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(v) => saveSettings({ fxCpuCall: v === 1 })} />)}
        {row('リーチ演出', <Seg value={s.fxRiichi ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(v) => saveSettings({ fxRiichi: v === 1 })} />)}
        {row('アニメーション', <Seg value={s.fxAnim ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(v) => saveSettings({ fxAnim: v === 1 })} />)}
        {row('演出速度', <Seg value={s.fxSpeed} options={[['normal', '標準'], ['fast', '高速'], ['fastest', '最速']]} onChange={(v) => saveSettings({ fxSpeed: v })} />)}
        {row('アクション演出（ポン・チー・カン・ツモ・ロン）', <Seg value={s.afxOn ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(v) => saveSettings({ afxOn: v === 1 })} />)}
        {row('アクション演出の軽量モード', <Seg value={s.afxLight ? 1 : 0} options={[[1, 'ON'], [0, 'OFF']]} onChange={(v) => saveSettings({ afxLight: v === 1 })} />)}
        <p class="muted">演出は表示のみで、対局の進行・結果には影響しません。</p>
      </div>
      <div class="panel"><h2>操作</h2>
        {row('打牌操作', <Seg value={s.tapToDiscard} options={[['double', 'タップ2回（誤操作防止）'], ['single', 'タップ1回']]} onChange={(v) => saveSettings({ tapToDiscard: v })} />)}
        {row('リーチ確認', toggle('confirmRiichi'))}
        {row('補助表示（待ち・有効牌）', <Seg value={s.assist} options={[['always', '常に'], ['needed', '必要時'], ['riichi', 'リーチ時'], ['off', 'OFF']]} onChange={(v) => saveSettings({ assist: v })} />)}
        <p class="muted">上方向へのスワイプでも打牌できます。補助表示は自分の手牌と公開情報のみから計算します。</p>
      </div>
      <div class="panel"><h2>サウンド</h2>
        {row(`効果音 ${Math.round(s.volume * 100)}%`, <input type="range" min={0} max={1} step={0.05} value={s.volume} onInput={(e) => saveSettings({ volume: Number((e.target as HTMLInputElement).value) })} />)}
        {row(`ボイス ${Math.round(s.voice * 100)}%`, <input type="range" min={0} max={1} step={0.05} value={s.voice} onInput={(e) => saveSettings({ voice: Number((e.target as HTMLInputElement).value) })} />)}
        <p class="muted">ボイスは端末の音声合成で再生します（募集演出のキャラクターボイス）。iPad では最初のタップ後に音が有効になります。</p>
      </div>
      <div class="row"><button class="btn small" onClick={() => go('/help')}>ヘルプ</button><button class="btn small" onClick={() => go('/terms')}>利用規約</button><button class="btn small" onClick={() => go('/privacy')}>プライバシー</button></div>
    </div>
  );
}

export function Help() {
  const qa: [string, string][] = [
    ['CCとは？', 'クロニクルコイン（CC）はプレイで獲得できるゲーム内通貨です。現金での購入・換金・他プレイヤーへの譲渡はできません。'],
    ['キャラクターは強さに影響しますか？', 'いいえ。キャラクター・衣装・レアリティは見た目と演出のみで、配牌・ツモ・点数・CPU判断には一切影響しません。'],
    ['牌山は公平ですか？', '牌山はサーバーで暗号論的乱数を使って生成し、他家の手牌や牌山は端末に送信されません。対局後は牌譜で全手順を確認できます。'],
    ['通信が切れたら？', '自動で再接続します。持ち時間を過ぎると自動でツモ切り／見送りになります。'],
    ['段位戦の対戦相手は？', '基本はプレイヤー同士ですが、約15秒で人数が揃わない場合は段位に近い実力のAIが補充されます。AIも公開情報のみで打牌します。'],
    ['段位戦のポイントは？', '順位と段位に応じて加減算されます。途中退出も対局は継続し、自動打牌で最後まで進みます。'],
    ['不適切なプレイヤーを見つけたら？', 'プロフィールから通報・ブロックできます。運営が確認して対応します。'],
  ];
  return <div class="page">{qa.map(([q, a]) => <div class="panel"><h3>Q. {q}</h3><p>{a}</p></div>)}
    <div class="panel"><h3>ルール</h3><p>標準的な日本式リーチ麻雀（喰いタン・後付けあり、赤ドラ各1枚、一発・裏ドラ・槓ドラあり、ダブロンあり、トビあり）。詳細は「学ぶ」をご覧ください。</p></div></div>;
}

export function Terms() {
  return <div class="page"><div class="panel"><h2>利用規約（概要）</h2><ol>
    <li>本サービスは麻雀を楽しむための無料ゲームです。賭博・換金・アカウントやアイテムの売買は禁止します。</li>
    <li>ゲーム内通貨CCに現金的価値はなく、譲渡・換金はできません。</li>
    <li>他プレイヤーへの迷惑行為・不正行為（多重アカウントでの共謀、ツール利用等）を禁止します。違反時は利用停止とする場合があります。</li>
    <li>サービス内容は予告なく変更される場合があります。</li>
  </ol><p class="muted">正式版の規約は公開前に法務確認のうえ差し替えます。</p></div></div>;
}

export function Privacy() {
  return <div class="page"><div class="panel"><h2>プライバシーポリシー（概要）</h2><ul>
    <li>保存する情報: ユーザー名、表示名、パスワードのハッシュ、対局記録、所持アイテム、チャット・DM、通報内容。</li>
    <li>パスワードは不可逆なハッシュで保存し、平文では保存しません。</li>
    <li>メールアドレス等の個人情報は収集しません。</li>
    <li>チャット・DMは不正対応のため運営が確認する場合があります。</li>
    <li>プロフィールの公開範囲は設定から変更できます。</li>
  </ul></div></div>;
}

export function News() {
  const [list, setList] = useState<any[] | null>(null);
  useEffect(() => { void call(api('/api/announcements')).then(setList); }, []);
  if (!list) return <div class="page">読み込み中…</div>;
  return <div class="page">{list.length === 0 && <div class="panel"><p class="muted">お知らせはありません。</p></div>}
    {list.map((a) => <div class="panel"><div class="row"><h3 style={{ margin: 0 }}>{a.title}</h3><span class="spacer" /><span class="muted">{fmtDate(a.created_at)}</span></div><p style={{ whiteSpace: 'pre-wrap' }}>{a.body}</p></div>)}</div>;
}

export function Events() {
  const banners = catalog.value.banners;
  return <div class="page">
    <div class="panel"><h2>開催中の募集</h2>{banners.map((b: any) => <p>{b.name}（{b.startAt} 〜 {b.endAt ?? '常設'}）</p>)}</div>
    <div class="panel"><h2>大会・イベント戦</h2><p class="muted">大会・期間限定イベント戦は準備中です。開始時はお知らせでご案内します。</p></div>
  </div>;
}

export function Admin() {
  const [eco, setEco] = useState<any>(null);
  const [reports, setReports] = useState<any[]>([]);
  const [ann, setAnn] = useState({ title: '', body: '' });
  const [grant, setGrant] = useState({ publicId: '', amount: 100, reason: '' });
  const [sus, setSus] = useState({ publicId: '', reason: '' });
  const load = () => { void call(api('/api/admin/economy')).then(setEco); void call(api('/api/admin/reports')).then((r) => r && setReports(r)); };
  useEffect(load, []);
  const post = async (path: string, body: any, msg: string) => { if (await call(api(path, body))) { showToast(msg); load(); } };
  return (
    <div class="page">
      <div class="panel"><h2>経済指標</h2>{eco && <table class="stats">
        <tr><td>アカウント数</td><td>{eco.accounts}</td><td>平均所持CC</td><td>{Math.round(eco.avgBalance)}</td></tr>
        <tr><td>CC発行総額</td><td>{eco.ccGranted.toLocaleString()}</td><td>CC消費総額</td><td>{eco.ccSpent.toLocaleString()}</td></tr>
        <tr><td>ガチャ回数</td><td>{eco.gachaPulls}</td><td>ショップ購入</td><td>{eco.shopPurchases}</td></tr>
        <tr><td>ミッション受取</td><td>{eco.missionClaims}</td><td>平均所持キャラ</td><td>{eco.charactersOwnedAvg.toFixed(1)}/{eco.totalCharacters}</td></tr>
      </table>}</div>
      <div class="panel"><h2>通報（{reports.filter((r) => r.status !== 'resolved').length}件未対応）</h2>
        <table class="stats">{reports.map((r) => <tr><td>{fmtDate(r.created_at)}</td><td>{r.target_name}（{r.target_public_id}）</td><td>{r.reason}</td><td>{r.evidence_reference}</td><td>{r.status === 'resolved' ? '対応済' : <button class="btn small" onClick={() => post(`/api/admin/reports/${r.id}/resolve`, {}, '対応済みにしました')}>対応済み</button>}</td></tr>)}</table>
      </div>
      <div class="panel"><h2>お知らせ投稿</h2>
        <input placeholder="タイトル" value={ann.title} onInput={(e) => setAnn({ ...ann, title: (e.target as HTMLInputElement).value })} style={{ width: '100%' }} />
        <textarea placeholder="本文" value={ann.body} onInput={(e) => setAnn({ ...ann, body: (e.target as HTMLTextAreaElement).value })} style={{ width: '100%', height: 80 }} />
        <button class="btn primary" onClick={() => post('/api/admin/announcements', ann, '投稿しました')}>投稿</button>
      </div>
      <div class="panel"><h2>CC付与（お詫び等・監査ログに記録）</h2><div class="row">
        <input placeholder="プレイヤーID" value={grant.publicId} onInput={(e) => setGrant({ ...grant, publicId: (e.target as HTMLInputElement).value })} />
        <input type="number" value={grant.amount} onInput={(e) => setGrant({ ...grant, amount: Number((e.target as HTMLInputElement).value) })} style={{ width: 100 }} />
        <input placeholder="理由" value={grant.reason} onInput={(e) => setGrant({ ...grant, reason: (e.target as HTMLInputElement).value })} />
        <button class="btn" onClick={() => post('/api/admin/grant', grant, '付与しました')}>付与</button></div></div>
      <div class="panel"><h2>利用停止</h2><div class="row">
        <input placeholder="プレイヤーID" value={sus.publicId} onInput={(e) => setSus({ ...sus, publicId: (e.target as HTMLInputElement).value })} />
        <input placeholder="理由" value={sus.reason} onInput={(e) => setSus({ ...sus, reason: (e.target as HTMLInputElement).value })} />
        <button class="btn" onClick={() => post('/api/admin/suspend', { ...sus, suspend: true }, '停止しました')}>停止</button>
        <button class="btn" onClick={() => post('/api/admin/suspend', { ...sus, suspend: false }, '解除しました')}>解除</button></div></div>
    </div>
  );
}

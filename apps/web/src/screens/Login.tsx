import { useState } from 'preact/hooks';
import { api, connectWs, refreshMe, setToken } from '../api';

export function Login() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await api(`/api/auth/${mode}`, { name, password: pw });
      setToken(r.token);
      await refreshMe();
      connectWs();
    } catch (er) { setError((er as Error).message); }
    setBusy(false);
  };
  return (
    <div class="page" style={{ maxWidth: 440, paddingTop: '12vh' }}>
      <h1 class="logo" style={{ fontSize: 30, textAlign: 'center' }}>MAHJONG CHRONICLE</h1>
      <p class="muted" style={{ textAlign: 'center' }}>麻雀クロニクル — 日本式リーチ麻雀</p>
      <form class="panel" onSubmit={submit}>
        <div class="seg" style={{ marginBottom: 12 }}>
          <button type="button" class={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>ログイン</button>
          <button type="button" class={mode === 'register' ? 'on' : ''} onClick={() => setMode('register')}>新規登録</button>
        </div>
        <label>プレイヤー名<br /><input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} maxLength={16} autoComplete="username" required style={{ width: '100%' }} /></label>
        <br /><br />
        <label>パスワード（8文字以上）<br /><input type="password" value={pw} onInput={(e) => setPw((e.target as HTMLInputElement).value)} minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required style={{ width: '100%' }} /></label>
        {error && <p class="err">{error}</p>}
        <br /><br />
        <button class="btn primary" style={{ width: '100%' }} disabled={busy}>{mode === 'login' ? 'ログイン' : '登録してはじめる'}</button>
        {mode === 'register' && <p class="muted">実名・住所・電話番号などの個人情報は不要です。現金課金はありません。</p>}
      </form>
    </div>
  );
}

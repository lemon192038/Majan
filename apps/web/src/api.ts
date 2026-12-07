import { registerAudio } from './audioSession';
import { signal } from '@preact/signals';

export const token = signal<string | null>(localStorage.getItem('mc_token'));
export const me = signal<any>(null);
export const catalog = signal<any>(null);
export const toast = signal<string | null>(null);
export const wsStatus = signal<'connecting' | 'open' | 'closed'>('closed');

export function setToken(t: string | null) {
  token.value = t;
  if (t) localStorage.setItem('mc_token', t); else localStorage.removeItem('mc_token');
}

export function showToast(msg: string) {
  toast.value = msg;
  setTimeout(() => { if (toast.value === msg) toast.value = null; }, 3000);
}

export class ApiErr extends Error { constructor(public status: number, public code: string, msg: string) { super(msg); } }

export async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: method ?? (body !== undefined ? 'POST' : 'GET'),
      headers: { 'content-type': 'application/json', ...(token.value ? { authorization: `Bearer ${token.value}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiErr(0, 'network', 'サーバーに接続できません。時間をおいて再試行してください。');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) { setToken(null); me.value = null; }
    throw new ApiErr(res.status, data?.error?.code ?? 'error', data?.error?.message ?? 'この操作は現在実行できません。');
  }
  return data as T;
}

/** エラーをトーストで表示する呼び出しヘルパー */
export async function call<T = any>(p: Promise<T>): Promise<T | null> {
  try { return await p; } catch (e) { showToast((e as Error).message); return null; }
}

export async function refreshMe() {
  if (!token.value) return;
  try { me.value = await api('/api/me'); } catch { /* 401 時は token が消える */ }
}
/** 管理画面での変更（演出の公開など）を即時反映するための再取得 */
export async function reloadCatalog() { try { catalog.value = await api('/api/catalog'); } catch { /* 既存のカタログで継続 */ } }
/** 開いたままのタブでカタログが古い場合の再取得（連続呼び出しは5秒に1回へ間引く） */
let lastRefresh = 0;
export function refreshCatalogSoon() {
  const now = Date.now();
  if (now - lastRefresh < 5000) return;
  lastRefresh = now;
  void reloadCatalog();
}
/** 新しいバージョンの配信検知（iPad Safari 等で開きっぱなしのタブが古い画面のまま動くのを防ぐ） */
export const newVersion = signal(false);
export async function checkVersion() {
  try {
    const cur = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]')?.getAttribute('src');
    if (!cur) return;
    const html = await (await fetch('/', { cache: 'no-store' })).text();
    const latest = html.match(/\/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0];
    if (latest && !cur.endsWith(latest)) newVersion.value = true;
  } catch { /* 通信失敗時は次回 */ }
}
export async function loadCatalog() {
  if (catalog.value) return;
  catalog.value = await api('/api/catalog');
  // 管理画面の既定値: 利用者が自分で設定していない項目だけ反映
  const fx = catalog.value?.config?.fx;
  if (fx && !('afxOn' in JSON.parse(localStorage.getItem('mc_settings') ?? '{}'))) settings.value = { ...settings.value, afxOn: !!fx.afxDefaultOn };
}

export const charById = (id: string) => catalog.value?.characters.find((c: any) => c.id === id);
export const costumeById = (id: string) => catalog.value?.costumes.find((c: any) => c.id === id);
export const cosmeticById = (id: string) => catalog.value?.cosmetics.find((c: any) => c.id === id);
export const stampById = (id: string) => catalog.value?.stamps.find((c: any) => c.id === id);
export const phraseById = (id: string) => catalog.value?.phrases.find((c: any) => c.id === id);

// ---------------- WebSocket（自動再接続） ----------------
type WsHandler = (m: any) => void;
const handlers = new Set<WsHandler>();
let ws: WebSocket | null = null;
let retry = 0;
let pending: any[] = [];
let watching: string | null = null;

export function onWs(h: WsHandler) { handlers.add(h); return () => handlers.delete(h); }

export function connectWs() {
  if (!token.value || (ws && ws.readyState <= 1)) return;
  wsStatus.value = 'connecting';
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(token.value)}`);
  ws.onopen = () => {
    wsStatus.value = 'open'; retry = 0;
    if (watching) ws!.send(JSON.stringify({ t: 'watch', matchId: watching }));
    for (const m of pending) ws!.send(JSON.stringify(m));
    pending = [];
  };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); for (const h of handlers) h(m); };
  ws.onclose = () => {
    wsStatus.value = 'closed'; ws = null;
    if (!token.value) return;
    const delay = Math.min(10000, 500 * 2 ** retry++);
    setTimeout(connectWs, delay);
  };
}

/** ログアウト: サーバーのセッションを破棄し、端末のトークン・接続を消してログイン画面へ。通信失敗でも端末側は必ず消す */
export async function logout() {
  if (!confirm('ログアウトしますか？')) return;
  try { if (token.value) await api('/api/auth/logout', {}); } catch { /* 端末側の破棄は続行 */ }
  watching = null; pending = [];
  setToken(null); me.value = null;
  ws?.close(); ws = null;
  location.hash = '/home';
}

export function wsSend(m: any) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(m));
  else { if (m.t !== 'act') pending.push(m); connectWs(); }
}
export function watchMatch(id: string | null) {
  watching = id;
  if (id) wsSend({ t: 'watch', matchId: id });
}

// ---------------- 設定 ----------------
export interface Settings { fontScale: number; reduceMotion: boolean; confirmRiichi: boolean; tapToDiscard: 'double' | 'single'; assist: 'always' | 'needed' | 'riichi' | 'off'; showStamps: boolean; volume: number; voice: number; gachaQuality: 'auto' | 'low' | 'mid' | 'high'; fxCpuDiscard: boolean; fxCpuCall: boolean; fxRiichi: boolean; fxAnim: boolean; fxSpeed: 'normal' | 'fast' | 'fastest'; afxOn: boolean; afxLight: boolean; assistButton: boolean }
const DEFAULT_SETTINGS: Settings = { fontScale: 1, reduceMotion: false, confirmRiichi: true, tapToDiscard: 'double', assist: 'needed', showStamps: true, volume: 0.6, voice: 0.6, gachaQuality: 'auto', fxCpuDiscard: true, fxCpuCall: true, fxRiichi: true, fxAnim: true, fxSpeed: 'normal', afxOn: true, afxLight: false, assistButton: false };
export const settings = signal<Settings>({ ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('mc_settings') ?? '{}') });
export function saveSettings(s: Partial<Settings>) {
  settings.value = { ...settings.value, ...s };
  localStorage.setItem('mc_settings', JSON.stringify(settings.value));
  applySettings();
}
export function applySettings() {
  document.documentElement.style.setProperty('--fs', String(settings.value.fontScale));
  document.documentElement.classList.toggle('reduce-motion', settings.value.reduceMotion);
}

/** 効果音（WebAudio の簡易合成。音声アセット未作成のためプレースホルダー） */
let actx: AudioContext | null = null;
export function sfx(kind: 'tap' | 'discard' | 'call' | 'win') {
  const v = settings.value.volume;
  if (v <= 0) return;
  try {
    actx ??= registerAudio(new AudioContext());
    if (actx.state !== 'running') void actx.resume().catch(() => {});
    const o = actx.createOscillator(), g = actx.createGain();
    const f = { tap: 660, discard: 330, call: 520, win: 880 }[kind];
    o.frequency.value = f; o.type = kind === 'win' ? 'triangle' : 'sine';
    g.gain.value = 0.08 * v;
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.15);
    o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.16);
  } catch { /* 音声非対応環境 */ }
}

export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

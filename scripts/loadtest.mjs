/**
 * 負荷試験（D-068 / Phase 8）。仮想プレイヤー N 人が 登録→ログイン→カタログ→自分情報→WS接続→CPU戦→自動打牌 を同時に行い、
 * 応答時間（p50/p95/p99）・エラー・対局進行を集計する。
 *
 *   node scripts/loadtest.mjs [baseURL] [人数=100] [秒数=60]
 *
 * ローカル（http://127.0.0.1:...）では 127.0.0.X を送信元に分けて IP 単位のレート制限を実運用相当にする。
 * 本番に向けて実行するとアカウントが作成されるため、実行前に必ず運営者の許可を得ること。
 */
import { Agent, fetch } from 'undici';
import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://127.0.0.1:8799';
const N = Number(process.argv[3] ?? 100);
const SEC = Number(process.argv[4] ?? 60);
const local = /^http:\/\/(127\.|localhost)/.test(BASE);
const lat = {}; const errs = {}; let states = 0, acts = 0, actLat = [], rounds = 0, matchesStarted = 0, wsOpen = 0;
const rec = (k, ms) => (lat[k] ??= []).push(ms);
const bad = (k) => { errs[k] = (errs[k] ?? 0) + 1; };
const pct = (a, p) => (a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : null);

async function user(i) {
  const ip = `127.0.${Math.floor(i / 250)}.${(i % 250) + 2}`;
  const dispatcher = local ? new Agent({ localAddress: ip }) : undefined;
  const call = async (k, path, body, token) => {
    const t0 = performance.now();
    try {
      const r = await fetch(BASE + path, { dispatcher, method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
      rec(k, performance.now() - t0);
      if (!r.ok) { bad(`${k}:${r.status}`); return null; }
      return await r.json();
    } catch { bad(`${k}:net`); return null; }
  };
  const name = `lt${Date.now().toString(36).slice(-4)}${i}`;
  if (!await call('register', '/api/auth/register', { name, password: 'loadtest-pass-1' })) return;
  const lg = await call('login', '/api/auth/login', { name, password: 'loadtest-pass-1' });
  if (!lg) return;
  await call('catalog', '/api/catalog');
  await call('me', '/api/me', null, lg.token);
  const m = await call('cpuMatch', '/api/matches/cpu', { players: 4, length: 'tonpuu' }, lg.token);
  if (!m) return;
  matchesStarted++;
  const t0 = performance.now();
  const ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/ws?token=${lg.token}`, local ? { localAddress: ip } : {});
  let first = true, lastAct = 0, lastDecision = -1, lastRound = '';
  ws.on('open', () => { wsOpen++; rec('wsOpen', performance.now() - t0); ws.send(JSON.stringify({ t: 'watch', matchId: m.matchId })); });
  ws.on('error', () => bad('ws:error'));
  ws.on('message', (raw) => {
    const s = JSON.parse(raw.toString());
    if (s.t === 'error') { bad(`ws:${s.code}`); return; }
    if (s.t !== 'state') return;
    states++;
    if (first) { first = false; rec('firstState', performance.now() - t0); }
    if (lastAct && s.decisionId !== lastDecision) { actLat.push(performance.now() - lastAct); lastAct = 0; }
    const rk = `${s.view?.roundWind}${s.view?.roundNumber}${s.view?.honba}`;
    if (rk !== lastRound) { if (lastRound) rounds++; lastRound = rk; }
    const legal = s.view?.legalActions ?? [];
    if (!legal.length || s.decisionId === lastDecision) return;
    lastDecision = s.decisionId;
    const pick = legal.find((a) => a.type === 'tsumo' || a.type === 'ron') ?? legal.find((a) => a.type === 'pass') ?? legal.find((a) => a.type === 'discard' && !a.riichi) ?? legal[0];
    setTimeout(() => { lastAct = performance.now(); acts++; ws.send(JSON.stringify({ t: 'act', matchId: m.matchId, decisionId: s.decisionId, action: pick })); }, 300 + Math.random() * 700);
  });
  return ws;
}

const t0 = Date.now();
const socks = [];
// 立ち上がりは 5 秒かけて分散（同時アクセスの急増を再現）
await Promise.all(Array.from({ length: N }, (_, i) => new Promise((r) => setTimeout(async () => { socks.push(await user(i)); r(); }, (i / N) * 5000))));
await new Promise((r) => setTimeout(r, Math.max(0, SEC * 1000 - (Date.now() - t0))));
socks.forEach((w) => w?.close());
const row = (k, a) => `${k.padEnd(11)} n=${String(a.length).padStart(4)} p50=${pct(a, 0.5)?.toFixed(0)}ms p95=${pct(a, 0.95)?.toFixed(0)}ms p99=${pct(a, 0.99)?.toFixed(0)}ms max=${Math.max(...a).toFixed(0)}ms`;
console.log(`target=${BASE} users=${N} duration=${SEC}s`);
for (const [k, a] of Object.entries(lat)) console.log(row(k, a));
if (actLat.length) console.log(row('act→state', actLat));
console.log(`matches=${matchesStarted} wsOpen=${wsOpen} states=${states} acts=${acts} roundsAdvanced=${rounds}`);
console.log(`errors=${JSON.stringify(errs)}`);
process.exit(0);

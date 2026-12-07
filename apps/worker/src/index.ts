import { DurableObject } from 'cloudflare:workers';
import { bufferedSocket, createCore } from '../../server/src/core.js';
import { openPostgres } from '../../server/src/db/postgres.js';
import type { BlobStore } from '../../server/src/content.js';

export interface Env {
  HUB: DurableObjectNamespace<Hub>;
  ASSETS: Fetcher;
  /** Supabase 接続文字列（wrangler secret） */
  DATABASE_URL?: string;
  /** Cloudflare Hyperdrive（Supabase への接続プール。あれば最優先） */
  HYPERDRIVE?: Hyperdrive;
  /** 素材ファイル用 R2 バケット（任意。未設定なら DB に保存） D-060 */
  ASSET_BUCKET?: R2Bucket;
  /** DB 接続プール上限（既定 5） */
  DB_POOL_MAX?: string;
}

type Core = ReturnType<typeof createCore>;

/** 素材ファイルを R2 に保存（wrangler.toml に ASSET_BUCKET を設定した場合） */
function r2Store(bucket: R2Bucket): BlobStore {
  return {
    kind: 'r2',
    async put(key, bytes, mime) { await bucket.put(`assets/${key}`, bytes, { httpMetadata: { contentType: mime } }); },
    async get(key) { const o = await bucket.get(`assets/${key}`); return o ? new Uint8Array(await o.arrayBuffer()) : null; },
    async del(key) { await bucket.delete(`assets/${key}`); },
  };
}

/** エントリ: 静的ファイルは Assets、API と WebSocket は単一の Hub Durable Object へ中継 */
export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/') || url.pathname === '/ws') {
      // DB（Supabase ソウル）に近いアジア太平洋に配置。旧 'hub'（米国に作成済み）は使わない
      const stub = env.HUB.get(env.HUB.idFromName('hub-apac'), { locationHint: 'apac' });
      // 素材（画像・動画）の部分取得はエッジ側で切り出す（iPad Safari の動画再生に必須, D-073）。Hub には常に全体を要求
      if (req.method === 'GET' && url.pathname.startsWith('/api/assets/')) return await serveAsset(req, stub, ctx);
      const r = await stub.fetch(req);
      if (r.webSocket) return r;
      const out = new Response(r.body, r);
      out.headers.set('x-edge-colo', String((req as any).cf?.colo ?? '?'));
      return out;
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;

/** 素材配信: エッジのキャッシュ（不変ID・immutable）を優先し、Range 指定は全体から切り出して 206 を返す */
async function serveAsset(req: Request, stub: DurableObjectStub, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const key = new Request(url.toString(), { method: 'GET' });
  const cache = caches.default;
  let full = await cache.match(key);
  if (!full) {
    const h = new Headers(req.headers); h.delete('range'); h.delete('if-range');
    full = await stub.fetch(new Request(url.toString(), { method: 'GET', headers: h }));
    if (full.status === 200) ctx.waitUntil(cache.put(key, full.clone()).catch(() => {}));
  }
  if (full.status !== 200) return full;
  const range = req.headers.get('range');
  const headers = new Headers(full.headers);
  headers.set('accept-ranges', 'bytes');
  headers.set('x-edge-colo', String((req as any).cf?.colo ?? '?'));
  const m = range?.match(/^bytes=(\d*)-(\d*)$/);
  if (!range || !m || (!m[1] && !m[2])) return new Response(full.body, { status: 200, headers });
  const bytes = new Uint8Array(await full.arrayBuffer());
  const size = bytes.length;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' } });
  headers.set('content-range', `bytes ${start}-${end}/${size}`);
  headers.set('content-length', String(end - start + 1));
  return new Response(bytes.slice(start, end + 1), { status: 206, headers });
}

/** 対局ルーム・WebSocket 接続・マッチングを保持するサーバー権威のハブ */
export class Hub extends DurableObject<Env> {
  private core: Promise<Core> | null = null;

  private getCore(): Promise<Core> {
    if (!this.core) {
      if (!this.env.HYPERDRIVE && !this.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured');
      // DATABASE_URL は `|` 区切りで複数候補を指定可（Supabase プーラーのホスト違いに対応）。最初に接続できたものを使う
      const urls = [this.env.HYPERDRIVE?.connectionString, ...(this.env.DATABASE_URL ?? '').split('|')].map((s) => (s ?? '').trim()).filter(Boolean);
      const max = Number(this.env.DB_POOL_MAX ?? 5) || 5;
      this.core = (async () => {
        let last: unknown;
        for (const url of urls) {
          try { return createCore({ db: await openPostgres(url, { max }), ...(this.env.ASSET_BUCKET ? { blobs: r2Store(this.env.ASSET_BUCKET) } : {}) }); } catch (e) { last = e; console.error('db candidate failed', (e as Error).message); }
        }
        throw last;
      })();
      this.core.catch(() => { this.core = null; });
    }
    return this.core;
  }

  override async fetch(req: Request): Promise<Response> {
    let core: Core;
    try { core = await this.getCore(); } catch (e) {
      console.error('db init failed', (e as Error).message);
      return Response.json({ error: { code: 'unavailable', message: 'サーバーの準備中です。時間をおいて再試行してください。' } }, { status: 503 });
    }
    const url = new URL(req.url);
    if (url.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      const b = bufferedSocket({ send: (d) => server.send(d), close: () => server.close(), isOpen: () => server.readyState === WebSocket.OPEN });
      server.addEventListener('message', (e) => { if (typeof e.data === 'string' && e.data.length <= 16 * 1024) b.message(e.data); });
      server.addEventListener('close', () => b.closed());
      server.addEventListener('error', () => b.closed());
      void core.handleSocket(b.sock, url.searchParams.get('token')).catch((e) => { console.error(e); server.close(); });
      return new Response(null, { status: 101, webSocket: client });
    }
    const t0 = Date.now();
    const res = await core.handleApi(req, req.headers.get('cf-connecting-ip') ?? '');
    // 計測用: サーバー内処理時間と Hub の稼働拠点
    const out = new Response(res.body, res);
    out.headers.set('server-timing', `app;dur=${Date.now() - t0}`);
    out.headers.set('x-hub-colo', await this.colo());
    return out;
  }

  private coloP: Promise<string> | null = null;
  private colo(): Promise<string> {
    this.coloP ??= fetch('https://cloudflare.com/cdn-cgi/trace').then((r) => r.text()).then((t) => /colo=(\w+)/.exec(t)?.[1] ?? '?').catch(() => '?');
    return this.coloP;
  }
}

import { IncomingMessage, ServerResponse, createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { DB } from './db/index.js';
import { bufferedSocket, createCore, BIN_PATH } from './core.js';
import { PART_SIZE, type BlobStore } from './content.js';
import { MSG, err } from './util.js';

export { aggregateStats, bufferedSocket } from './core.js';
export interface AppOptions { db: DB; staticDir?: string; blobs?: BlobStore }

/** Node.js 用サーバー（ローカル開発・テスト）。本番は apps/worker（Cloudflare） */
export function createApp(opts: AppOptions) {
  const core = createCore(opts);
  const { db, mm } = core;

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!url.pathname.startsWith('/api/')) return serveStatic(url.pathname, res);
    let body: Buffer | undefined;
    try { body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req); } catch { res.writeHead(413); res.end(); return; }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    const r = await core.handleApi(new Request(`http://local${req.url}`, { method: req.method, headers, body: body as unknown as BodyInit | undefined }), req.socket.remoteAddress ?? '');
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  }

  async function serveStatic(path: string, res: ServerResponse) {
    if (!opts.staticDir) { res.writeHead(404); res.end(); return; }
    const safe = normalize(path).replace(/^(\.\.[/\\])+/, '');
    let file = join(opts.staticDir, safe);
    if (!file.startsWith(opts.staticDir)) { res.writeHead(403); res.end(); return; }
    try { if ((await stat(file)).isDirectory()) file = join(file, 'index.html'); } catch { file = join(opts.staticDir, 'index.html'); }
    try {
      const data = await readFile(file);
      const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': file.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
      res.end(data);
    } catch { res.writeHead(404); res.end(); }
  }

  const server = createServer((req, res) => { void handle(req, res); });
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
  wss.on('connection', (ws: WebSocket, req) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const b = bufferedSocket({ send: (d) => ws.send(d), close: () => ws.close(), isOpen: () => ws.readyState === WebSocket.OPEN });
    ws.on('message', (raw) => b.message(String(raw)));
    ws.on('close', () => b.closed());
    void core.handleSocket(b.sock, url.searchParams.get('token')).catch((e) => { console.error(e); ws.close(); });
  });

  return { server, mm, db };
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  // 管理API（演出一覧の一括保存など）は大きめ、分割アップロードは1分割まで、それ以外は 64KB まで
  const path = (req.url ?? '').split('?')[0];
  const limit = BIN_PATH.test(path) ? PART_SIZE + 1 : path === '/api/admin/assets' ? 12 * 1024 * 1024 : path.startsWith('/api/admin/') ? 1024 * 1024 : 64 * 1024;
  return new Promise((resolve, reject) => {
    let size = 0; const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => { size += c.length; if (size > limit) { reject(err(413, 'too_large', MSG.invalid)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

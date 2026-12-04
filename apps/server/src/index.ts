import { resolve } from 'node:path';
import { createApp } from './app.js';
import { Db } from './db/index.js';

/** ローカル/Node 起動。DATABASE_URL があれば PostgreSQL（Supabase 等）、なければ組み込み PGlite（DB_PATH） */
const port = Number(process.env.PORT ?? 8787);
let db: Db;
if (process.env.DATABASE_URL) {
  const { openPostgres } = await import('./db/postgres.js');
  db = await openPostgres(process.env.DATABASE_URL);
} else {
  const { openPglite } = await import('./db/pglite.js');
  db = await openPglite(process.env.DB_PATH ?? resolve(process.cwd(), 'data/pglite'));
}
const staticDir = resolve(process.env.STATIC_DIR ?? new URL('../../web/dist', import.meta.url).pathname);
const adminNames = (process.env.ADMIN_NAMES ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const { server } = createApp({ db, staticDir, adminNames });
server.listen(port, () => console.log(`MAHJONG CHRONICLE server: http://localhost:${port}`));

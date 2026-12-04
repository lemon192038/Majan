import { resolve } from 'node:path';
import { openDb } from './db/index.js';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 8787);
const db = openDb(process.env.DB_PATH ?? resolve(process.cwd(), 'data/mahjong.db'));
const staticDir = resolve(process.env.STATIC_DIR ?? new URL('../../web/dist', import.meta.url).pathname);
const adminNames = (process.env.ADMIN_NAMES ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const { server } = createApp({ db, staticDir, adminNames });
server.listen(port, () => console.log(`MAHJONG CHRONICLE server: http://localhost:${port}`));

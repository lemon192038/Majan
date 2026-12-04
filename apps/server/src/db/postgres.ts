import postgres from 'postgres';
import { Db, Driver, migrate } from './index.js';

/** postgres.js ドライバ（Supabase。Cloudflare Workers でも動作） */
function wrap(sql: postgres.Sql | postgres.TransactionSql, root: postgres.Sql): Driver {
  return {
    async query(q, params) { const r = await sql.unsafe(q, params as any[]); return { rows: [...r], count: r.count ?? r.length }; },
    async exec(q) { await sql.unsafe(q); },
    begin: (fn) => (root.begin((t) => fn(wrap(t, root))) as Promise<any>),
    close: () => root.end(),
  };
}

export async function openPostgres(url: string, opts: { max?: number } = {}): Promise<Db> {
  const num = { to: 0, from: [20, 1700], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) };
  const sql = postgres(url, { max: opts.max ?? 5, prepare: false, idle_timeout: 20, types: { num } as any, onnotice: () => {} });
  const db = new Db(wrap(sql, sql));
  try { await migrate(db); } catch (e) { await sql.end({ timeout: 1 }).catch(() => {}); throw e; }
  return db;
}

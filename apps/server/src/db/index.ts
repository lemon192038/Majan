import { AsyncLocalStorage } from 'node:async_hooks';
import { PG_MIGRATIONS } from './pg-migrations.js';

/** DB ドライバ（PostgreSQL 互換）。本番: postgres.js → Supabase、テスト/ローカル: PGlite */
export interface Driver {
  query(sql: string, params: unknown[]): Promise<{ rows: any[]; count: number }>;
  exec(sql: string): Promise<void>;
  begin<T>(fn: (d: Driver) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** SQLite 風の `?` プレースホルダと `INSERT OR IGNORE` を PostgreSQL 方言へ変換 */
export function translate(sql: string): string {
  let i = 0;
  let out = sql.replace(/\?/g, () => `$${++i}`);
  if (/^\s*INSERT OR IGNORE INTO/i.test(out)) {
    out = out.replace(/INSERT OR IGNORE INTO/i, 'INSERT INTO');
    const ret = out.search(/\sRETURNING\s/i);
    out = ret >= 0 ? `${out.slice(0, ret)} ON CONFLICT DO NOTHING${out.slice(ret)}` : `${out} ON CONFLICT DO NOTHING`;
  }
  return out;
}

export interface Stmt {
  get<T = any>(...params: unknown[]): Promise<T | undefined>;
  all<T = any>(...params: unknown[]): Promise<T[]>;
  /** INSERT ... RETURNING id の場合 lastInsertRowid に id が入る */
  run(...params: unknown[]): Promise<{ changes: number; lastInsertRowid: number }>;
}

export class Db {
  private als = new AsyncLocalStorage<Driver>();
  private cache = new Map<string, string>();
  constructor(private root: Driver) {}
  private cur() { return this.als.getStore() ?? this.root; }
  prepare(sql: string): Stmt {
    let q = this.cache.get(sql);
    if (!q) { q = translate(sql); this.cache.set(sql, q); }
    const run = (p: unknown[]) => this.cur().query(q!, p);
    return {
      get: async (...p) => (await run(p)).rows[0],
      all: async (...p) => (await run(p)).rows,
      run: async (...p) => { const r = await run(p); return { changes: r.count, lastInsertRowid: Number(r.rows[0]?.id ?? 0) }; },
    };
  }
  exec(sql: string) { return this.cur().exec(sql); }
  /** トランザクション（ネスト時は外側に合流） */
  async tx<T>(fn: () => Promise<T>): Promise<T> {
    if (this.als.getStore()) return fn();
    return this.root.begin((d) => this.als.run(d, fn));
  }
  close() { return this.root.close(); }
}
export type DB = Db;

export function tx<T>(db: DB, fn: () => Promise<T>): Promise<T> { return db.tx(fn); }

export async function migrate(db: DB) {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id BIGINT PRIMARY KEY, name TEXT NOT NULL, applied_at BIGINT NOT NULL)');
  const done = new Set((await db.prepare('SELECT id FROM schema_migrations').all<{ id: number }>()).map((r) => Number(r.id)));
  for (const m of PG_MIGRATIONS) {
    if (done.has(m.id)) continue;
    await db.tx(async () => {
      await db.exec(m.sql);
      await db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, Date.now());
    });
  }
}

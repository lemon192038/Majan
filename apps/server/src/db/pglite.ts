import { PGlite, types } from '@electric-sql/pglite';
import { Db, Driver, migrate } from './index.js';

/** PGlite ドライバ（テスト・ローカル開発用の組み込み PostgreSQL） */
type Q = { query: PGlite['query']; exec: PGlite['exec'] };
function wrap(c: Q, root: PGlite): Driver {
  const parsers = { [types.INT8]: Number, [types.NUMERIC]: Number };
  return {
    async query(q, params) { const r = await c.query(q, params as any[], { parsers }); return { rows: r.rows as any[], count: r.affectedRows ?? r.rows.length }; },
    async exec(q) { await c.exec(q); },
    begin: (fn) => root.transaction((t) => fn(wrap(t as unknown as Q, root))),
    close: () => root.close(),
  };
}

export async function openPglite(dataDir?: string): Promise<Db> {
  const pg = new PGlite(dataDir);
  const db = new Db(wrap(pg, pg));
  await migrate(db);
  return db;
}

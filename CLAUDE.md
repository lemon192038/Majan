# CLAUDE.md — 常に守るルール

- 基準仕様: `docs/MAHJONG_CHRONICLE_Claude_Code_統合開発指示書_v1.md`。決定事項は `docs/DECISIONS.md`、進捗は `PROGRESS.md`。
- 麻雀ルール/点数の正確性・公平性が最優先。牌山・手牌・点数・CC・ガチャはサーバー権威。クライアントへ他家手牌/牌山を送らない。
- キャラ/衣装/レアリティは対局性能に影響させない。現金課金・換金・譲渡・ギルドは実装しない。通貨は CC のみ。
- `packages/engine` は UI/通信/DB 非依存の純粋ロジック。乱数は注入（サーバーは crypto.randomInt）。
- CPU (`packages/ai`) は公開情報（自分の手牌・河・副露・ドラ表示・点数）のみ参照。
- 変更後は `npm test` と `npm run typecheck` を実行。未テストの機能を完成扱いにしない。
- DB は PostgreSQL（本番 Supabase の `mahjong` スキーマ、テスト/ローカルは PGlite）。新テーブルは同じマイグレーションで `ENABLE ROW LEVEL SECURITY`（D-062）。変更は `apps/server/src/db/pg-migrations.ts` に追記（既存マイグレーションは書き換えない。`migrations.ts` は旧SQLite版で未使用）。
- 構成: `apps/server/src/core.ts`（通信非依存の本体）→ Node 用 `app.ts` / Cloudflare 用 `apps/worker`（Worker + Durable Object `Hub`）。
- 秘密情報をコード・ログに出さない（DB接続は Cloudflare secret `DATABASE_URL`、ローカルは `apps/worker/.dev.vars`＝gitignore）。
- 管理者権限は `accounts.role`（super_admin/admin/moderator/user）のみで判定し、管理APIは `admin.ts` の `staff()` で毎回DB再確認。名前・クライアント状態で権限を付与しない（D-055）。

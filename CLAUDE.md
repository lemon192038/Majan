# CLAUDE.md — 常に守るルール

- 基準仕様: `docs/MAHJONG_CHRONICLE_Claude_Code_統合開発指示書_v1.md`。決定事項は `docs/DECISIONS.md`、進捗は `PROGRESS.md`。
- 麻雀ルール/点数の正確性・公平性が最優先。牌山・手牌・点数・CC・ガチャはサーバー権威。クライアントへ他家手牌/牌山を送らない。
- キャラ/衣装/レアリティは対局性能に影響させない。現金課金・換金・譲渡・ギルドは実装しない。通貨は CC のみ。
- `packages/engine` は UI/通信/DB 非依存の純粋ロジック。乱数は注入（サーバーは crypto.randomInt）。
- CPU (`packages/ai`) は公開情報（自分の手牌・河・副露・ドラ表示・点数）のみ参照。
- 変更後は `npm test` と `npm run typecheck` を実行。未テストの機能を完成扱いにしない。
- DB 変更は `apps/server/src/db/migrations.ts` に追記（既存マイグレーションは書き換えない）。
- 秘密情報をコード・ログに出さない。

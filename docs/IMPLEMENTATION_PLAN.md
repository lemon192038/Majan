# IMPLEMENTATION_PLAN

基準仕様: `docs/MAHJONG_CHRONICLE_Claude_Code_統合開発指示書_v1.md`
進捗: `PROGRESS.md`（ルート） / 決定事項: `docs/DECISIONS.md`

## 構成（npm workspaces モノレポ, TypeScript）
```
packages/engine   純粋ドメインロジック（UI/通信/DB非依存・決定論的）
  tiles / wall / hand(分解・向聴・待ち) / yaku / fu / score / round(局進行) / game(半荘進行)
packages/ai       CPU AI（公開情報のみ参照, 24段階難易度 × 12性格, 判断理由生成）
apps/server       Node http + ws + node:sqlite。サーバー権威型対局, 認証, 経済, 交流
apps/web          Vite + Preact。iPad/スマホ/PC 対応 UI
docs/             設計文書
```

## 依存関係と実装順序
| 段階 | 内容 | 依存 |
|---|---|---|
| 1 | エンジン: 牌・牌山・配牌・ツモ/打牌・鳴き・リーチ・フリテン・和了判定・役・符・点数・流局・連荘・半荘終了・三麻 + 単体/プロパティテスト | なし |
| 2 | AI: 向聴/受け入れ/打点/危険度評価, 難易度パラメータ, 性格重み, 理由生成 + テスト | 1 |
| 3 | サーバー: DBマイグレーション, 認証(scrypt+トークン), 対局ルーム(状態秘匿・手番検証・冪等・タイムアウト・再接続), 牌譜保存, 段位, CC台帳, ガチャ, ショップ, ミッション, ログボ, フレンド/チャット/通知/ブロック/通報 + APIテスト | 1,2 |
| 4 | Web: ログイン, ホーム, 対局選択, 対局卓, 結果, 牌譜再生(重要局面), 分析, 図鑑, ショップ/ガチャ, 交流, ミッション, 設定, 学習 | 3 |
| 5 | 大会・イベント・管理画面・高度分析 | 3,4 |

各段階でテスト実行 → 不具合修正 → `PROGRESS.md` 更新 → コミット。

## 非対象（初期版）
現金課金・換金・譲渡・ギルド（仕様で禁止/不要）。

## ノーコード コンテンツ制作システム（D-060〜）
管理コンソールだけでキャラ・演出・ガチャを追加できるようにする。既存の静的カタログ・ガチャ・演出は維持し、管理者作成分を実行時に合流させる。
- 共通基盤: 素材は BlobStore（R2 binding `ASSET_BUCKET` があれば R2、無ければ DB `admin_asset_blobs`）。配信 `/api/assets/:id`（先頭バイトで形式判定・nosniff・CSP sandbox・immutable キャッシュ）。権限は perm `content`（super_admin は自動付与）。
- Phase 1 ✅ 素材管理・キャラ管理・レアリティ設定（MR/EX/SP 等は基準レアリティ N〜LR に対応付け）。公開でカタログ合流、ガチャ登録（恒常=inStandard / リスト指定ガチャ=items）。
- Phase 2 【済 D-061】アニメーション登録: `admin_animations`（JSON）。画像ごとの開始/終了/フェード/位置/サイズ/回転/透明度/移動/発光/揺れ/SE/BGM。共通プレイヤー（Web）で再生。
- Phase 3 【済 D-063】タイムライン UI（トラック=素材、クリップ=時間範囲、ドラッグ・コピー・レイヤー順・再生/一時停止/シーク）。データは Phase 2 と同一形式。
- Phase 4 【済 D-064】麻雀アクション自動挿入: アニメーションに actions[]・優先度・ランダム可否・自動挿入ON/OFF。対局の演出解決（resolveFx）で、装備が標準の場合に候補として使用（公開情報のみ・見た目だけ）。
- Phase 5 ガチャ制作: 既存 RuntimeBanner を拡張（キャラ個別確率 `itemRates`、最低保証、排出制限、バナー画像/ロゴ、開始終了日時）。サーバー抽選・確率合計100%検証は既存を流用。
- Phase 6 演出とレアリティの連動: バナーに `anims: { start, byRarity: {N:[..]}, char: {...}, result }` と再生シーケンス。GachaController が管理者アニメを再生（未設定は既存演出）。
- Phase 7 ガチャテスト（管理者専用・所持/通貨を変更しない dry-run 抽選 API）と公開切替。
- Phase 8 セキュリティ・負荷・iPad 実機確認。

# simple-management-accounting

分類と過去データから始める簡易管理会計プラットフォームです。全体計画と受け入れ条件は [Issue #1](https://github.com/ripple-node-lab/simple-management-accounting/issues/1) に登録しています。

## 現在の状態

Phase 4（信用・判断記録）まで実装済みです。Phase 1（収支管理MVP）、Phase 2（予算・予実・配賦・採算・予測）、Phase 3（非金銭価値の成果台帳）、Phase 4（信用イベント・異議申し立て・判断記録）の全機能を利用できます。

Phase 1の機能: 組織ごとに分類と明細を登録・訂正・削除でき、CSVの列対応、検証、重複候補確認、部分取込、取消、取込履歴を利用できます。月別・分類別集計、12か月推移、前月比・前年同月比、未分類表示、明細へのドリルダウン、表示条件と一致するCSVエクスポートを利用できます。

Phase 2の機能:

- 部門・プロジェクトの登録（無効化方式）と明細への任意の関連付け、ダッシュボードの部門別・プロジェクト別集計（未割当の明示）
- 当初/修正予算版の登録・コピー、分類×月の予算編集、変更履歴の監査記録
- 月別予実比較（差異=実績−予算、達成率、有利/不利の明示、予算0では達成率を算出しない）
- 明細の複数部門・プロジェクトへの金額配賦（超過配賦エラー、未配賦の追跡、二重計上防止）
- 部門別・プロジェクト別の採算分析（配賦がない場合は直接費のみの簡易採算と注記、未配賦を隠さない）
- 予測シナリオ（月次平均・前年同月の決定的計算。予測は確定値と視覚的に区別し、根拠実績がなければ算出不可）

Phase 3の機能（価値管理: 非金銭的アウトカム）:

- 成果台帳: 技術・知財・ソフトウェア・知識・能力・生産性・将来機会・組織貢献の8種類の成果を、提案→進行中→成果物作成→効果観測→検証→実現のライフサイクルで追跡（無効化方式、発生元の記録）
- 証拠（リンク・ファイル参照・メモ）と利用先・波及先の記録。同一成果の重複集計を防ぐ部分一意制約つき
- 定量指標（件数・時間など任意の単位、小数第4位まで、実測ゼロも記録可能）と定性評価（独自性・再利用可能性・戦略的重要性。自己評価と第三者評価を区別し、第三者評価は評価者名を記録）
- 参考換算: 前提（必須）・方法（コスト削減/市場価格/代替コスト）・不確実性を明示した参考値。収支・予算・採算などの金銭集計には一切混入しない

Phase 4の機能（信用・判断記録）:

- 信用イベント: 実行・専門性・判断・協力・検証の5種類を根拠（必須）つきで記録。自己評価と第三者評価を自動区別し、確実性と対象期間を保持。成果を根拠として関連付け可能
- 異議申し立て: 信用イベントへの異議（重複する申し立て中は拒否）、解決（対応メモ必須）・取り下げ（本人のみ）。未解決の異議があるイベントは削除できない
- 信用プロフィール: 種類×自己/第三者の件数表示のみ。スコア化・単一指標への統合は行わない
- 判断記録: 予実・採算・成果・信用を参照した利用者の判断を根拠つきで残す追記専用台帳（編集・削除なし）。システムは自動で決定しない

信用情報を予算・権限・給与へ自動連動させる機能と、投票・採決の機能は構想に基づき意図的に設けていません。

操作は監査イベントへ記録されます。運用runbook、バックアップ方針、Phase 1/Phase 2受け入れシナリオ、production buildによるE2E検証を用意しています。

## デモ

アプリ全体の主要画面を流れるデモ動画（69秒）です。

![デモ動画](docs/demo/demo.webp)

[フル解像度のmp4版はこちら](docs/demo/demo.mp4)

### スクリーンショット

**ダッシュボード** — 月次集計・前月比・予実比較・分類別構成比・部門別/プロジェクト別集計・12か月推移

![ダッシュボード](docs/demo/dashboard.png)

**収支明細とCSV取込** — 明細の登録・絞り込み・訂正と、列対応つきCSV取込ウィザード

![収支明細](docs/demo/transactions.png)

![CSV取込](docs/demo/imports.png)

**予算管理と採算分析** — 当初/修正予算版の管理と、部門・プロジェクト別の採算

![予算管理](docs/demo/budgets.png)

![採算分析](docs/demo/profitability.png)

**成果台帳** — 非金銭的アウトカムの一覧と、ライフサイクル・証拠・定量指標・定性評価・参考換算を持つ成果詳細

![成果台帳](docs/demo/outcomes.png)

![成果詳細](docs/demo/outcome-detail.png)

**信用イベントと信用プロフィール** — 根拠つきの信用記録・異議申し立てと、スコア化しない件数のみのプロフィール

![信用イベント](docs/demo/trust.png)

![信用プロフィール](docs/demo/trust-profile.png)

**判断記録** — 根拠つきの判断を残す追記専用台帳

![判断記録](docs/demo/decisions.png)

## 技術構成

- Next.js App Router / React / TypeScript strict
- Auth.js v5（開発用Credentials、本番OIDC）
- PostgreSQL 16 / Prisma
- Tailwind CSS
- Vitest（単体・統合テスト）
- Playwright（E2E smoke test）
- ESLint / Prettier
- GitHub Actions CI

## 開発環境

```bash
cp .env.example .env
npm ci
docker compose up -d --wait postgres
npm run db:migrate
npm run db:seed
npm run dev
```

http://localhost:3000 を開きます。

開発用ログインは `.env.example` の `AUTH_ENABLE_CREDENTIALS=true` により有効です。seedでは `development-organization`（開発株式会社）に次の4ロールを作成し、パスワードは全員 `development-only-password` です。

| ロール | メールアドレス       |
| ------ | -------------------- |
| OWNER  | `owner@example.com`  |
| ADMIN  | `admin@example.com`  |
| EDITOR | `editor@example.com` |
| VIEWER | `viewer@example.com` |

本番ではCredentialsログインを無効化し、OIDCの `OIDC_ISSUER`、`OIDC_CLIENT_ID`、`OIDC_CLIENT_SECRET` を設定します。Auth.jsはHostヘッダーを信頼して動かすため、公開ホスト名と `X-Forwarded-Host` を正しく制御するリバースプロキシ配下で運用してください。

## 検証コマンド

```bash
npm run lint
npm run format:check
npm run typecheck
npm run test
npm run test:integration
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:e2e:production
npm run audit:prod
docker compose config --quiet
```

`npm run validate` で lint、format、typecheck、unit test、build を一括実行できます。統合テストとE2EテストはPostgreSQLの起動とマイグレーションが必要です。`npm run test:e2e:production` はproduction buildを作成し、`next start`で全E2Eを実行します。ローカル検証ではOIDCだけをloopback限定のCredentialsへ置き換えます。

## CSV取込の基本ルール

- 日付は `YYYY-MM-DD`、`YYYY/MM/DD`、`YYYY年M月D日` を受け付ける
- 収支区分は `収入` / `入金` / `INCOME` / `支出` / `出金` / `EXPENSE` を受け付ける
- 金額は0より大きい固定小数とし、円記号・カンマ・全角数字を正規化する
- 分類名は既存の有効な分類と一致させる。空欄は既定分類または未分類を使える
- 重複候補は、日付・収支区分・金額・通貨・分類・摘要が一致する行である。自動削除せず、既定ではスキップし、確認した場合だけ取り込む
- 実行時に再検証し、正常行のみ登録する。エラー行はスキップされ、取込後の再実行や取消はできない

## 集計・エクスポートの基本ルール

- 集計はDBの固定小数値を加算し、月別・分類別・未分類を決定的に計算する
- ダッシュボード初期表示の対象月は日本標準時の現在月とし、日付は時間を持たない業務日付として扱う
- ダッシュボードの比較対象は、対象月の前月と前年同月である。比較月に明細がない場合は0ではなく「比較不能」とする
- 増減率の分母が0の場合は「算出不可」とし、収支差額は符号があるため増減率ではなく差額を示す
- 対象月に明細がない場合は0円の実績として扱わず「データなし」と表示する
- 分類別構成比は同じ収支区分の合計を分母にし、未分類も独立した行として表示する
- ダッシュボードのドリルダウンと明細一覧の期間・区分・分類フィルタは同じ条件を使う
- CSVエクスポートは画面に表示している条件と同じ明細だけを出力し、BOM付きUTF-8で返す
- スプレッドシートでの数式実行を避けるため、`=`, `+`, `-`, `@` で始まる文字列には先頭へ `'` を付ける

## 運用ドキュメント

- [運用runbook](docs/operations-runbook.md): 初期デプロイ、通常デプロイ、監視、障害対応
- [バックアップ方針](docs/backup-policy.md): RPO/RTO、保持期間、復旧手順、復旧訓練
- [MVP受け入れシナリオ](docs/mvp-acceptance.md): Phase 1受け入れ条件と手動/自動確認
- [Phase 2受け入れシナリオ](docs/phase2-acceptance.md): Phase 2ゲート・計算ルールと手動/自動確認
- [Phase 3/4受け入れシナリオ](docs/phase3-4-acceptance.md): 価値管理・信用・判断記録の受け入れ条件と検証結果

本番の初期組織は、最初のOWNERがOIDCで一度ログインした後に次で作成できます。

```bash
node scripts/create-organization.mjs \
  --name "株式会社例" \
  --owner-email owner@example.com \
  --with-default-categories
```

追加ユーザーはOIDCログイン後に `scripts/add-member.mjs` でmembershipを付与します。開発用の `scripts/seed.mjs` は本番データ投入に使わないでください。

## 認証・権限・監査の基本ルール

- ロールは `VIEWER < EDITOR < ADMIN < OWNER` の順で上位ロールが下位権限を包含する
- 組織への所属は `memberships` で管理し、組織外ユーザーは `NOT_MEMBER` として拒否する
- 権限不足は `INSUFFICIENT_ROLE` として拒否する
- 監査イベントは組織ID、操作者、操作種別、対象、メタデータ、発生日時を保持し、画面表示はADMIN以上に限定する
- 分類の登録・更新・無効化はADMIN以上、収支明細とCSV取込の登録・訂正・削除・実行はEDITOR以上
- 本番ではOIDCを必須とし、開発用Credentialsログインは本番で常に無効化する

## 設計上の基本ルール

- MVPは入出金ベースであり、会計上の利益や税務申告を表さない
- 金額は浮動小数点で保存しない。DBでは固定小数点を使用し、通貨コードを明細へ保持する
- 比較期間や分母がない場合は0扱いせず「比較不能」「算出不可」と表示する
- 未分類・未配賦を隠さず明示する
- 分類は過去明細を壊さないよう物理削除せず無効化する。無効化後も既存明細の分類は維持し、新規割当だけを拒否する
- 現時点では組織の既定通貨と異なる通貨の明細登録を拒否し、異通貨を合計へ混在させない
- 収支明細の削除は監査イベントへ削除前スナップショットを残す
- CSV取込は正常行のみを登録し、エラー行はスキップする。全件をやめる場合は検証前後に取消できる
- CSV重複候補は自動削除せず、既定ではスキップし、利用者が明示した場合だけ取り込む
- CSVは1MB・1,000行・50列までとし、UTF-8とShift_JISを選択できる
- 組織間のデータアクセスを分離し、重要操作を監査イベントへ記録する
- 成果・信用・判断の記録は金銭集計に混入させない。参考換算はあくまで参考値であり確定の金銭価値ではない
- 異なる価値を単一スコアに強制統合しない。長期成果を単年度で失敗と断定しない
- 成果・信用イベント・異議などのサブレコード削除は監査イベントへ削除前スナップショットを残し、無効化された成果の記録は削除できない

## ディレクトリ

```text
src/app/          Next.js App Routerの画面
src/server/       DB、RBAC、監査、分類・収支ドメインなどのサーバーロジック
src/lib/          環境変数、計算、表示などの共通ロジック
prisma/           スキーマとマイグレーション
scripts/          seedなどの運用スクリプト
tests/e2e/        PlaywrightのE2Eテスト
tests/integration/ PostgreSQLを使う統合テスト
.github/workflows/ CI
docker-compose.yml PostgreSQL開発環境
```

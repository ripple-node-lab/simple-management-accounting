# 運用runbook

対象: 簡易管理会計プラットフォーム MVP。構成はNext.jsモジュラーモノリスとPostgreSQL 16です。

## 1. 構成

- Web/アプリケーション: Next.js App Router
- DB: PostgreSQL 16
- 認証: 本番OIDC。開発用Credentialsは本番では無効です
- ヘルスチェック: `GET /api/health`
- 主要データ: organizations、users、memberships、categories、transactions、import_batches、import_rows、audit_events

本番では `npm run start` を常駐化し、HTTPS終端とホスト名制御を行うリバースプロキシを前置してください。Auth.jsはHostヘッダーを信頼するため、公開ホスト名以外の `Host` / `X-Forwarded-Host` を遮断または正規化してください。

## 2. 必須環境変数

| 変数                 | 用途                    | 本番要件                                              |
| -------------------- | ----------------------- | ----------------------------------------------------- |
| `APP_URL`            | 公開アプリケーションURL | HTTPS。例: `https://accounting.example.com`           |
| `DATABASE_URL`       | PostgreSQL接続URL       | 専用DB・専用ユーザー。必要に応じてSSLパラメータを付与 |
| `AUTH_SECRET`        | Auth.js署名秘密鍵       | 32文字以上のランダム値。開発用値を使わない            |
| `AUTH_URL`           | Auth.jsの外部URL        | 通常は `${APP_URL}/api/auth`                          |
| `OIDC_ISSUER`        | OIDCプロバイダー issuer | HTTPS                                                 |
| `OIDC_CLIENT_ID`     | OIDC client ID          | プロバイダーで発行                                    |
| `OIDC_CLIENT_SECRET` | OIDC client secret      | プロバイダーで発行し、秘密情報管理へ保存              |

`AUTH_ENABLE_CREDENTIALS=true` を本番で使ってはいけません。`AUTH_ALLOW_LOCAL_PRODUCTION_E2E=true` は、loopbackのDBとURLだけで本番ビルドを検証するための例外であり、実運用環境では設定しないでください。

## 3. 初期デプロイ

1. PostgreSQL 16を用意し、アプリケーション専用DBと最小権限ユーザーを作成する
2. バックアップ方針に従ってsnapshotまたはPITRを有効化する
3. 秘密情報を環境変数へ設定する
4. アプリケーションを配置し、依存関係とDBを準備する

```bash
npm ci
npm run db:generate
npm run db:migrate
npm run build
```

5. アプリケーションを起動する

```bash
npm run start -- --hostname 0.0.0.0 --port 3000
```

6. `GET /api/health` がHTTP 200かつ `status: ok` / `database: ok` を返すことを確認する
7. OIDCプロバイダーへ公開Callback URLを登録し、最初のOWNERユーザーが一度ログインする
8. 初期組織を作成する

```bash
node scripts/create-organization.mjs \
  --name "株式会社例" \
  --owner-email owner@example.com \
  --currency JPY \
  --fiscal-year-start-month 4 \
  --with-default-categories
```

9. 追加ユーザーはそれぞれ一度OIDCログインしてからmembershipを付与する

```bash
node scripts/add-member.mjs \
  --organization-id <organization-id> \
  --email user@example.com \
  --role EDITOR
```

10. 分類を必要に応じて調整し、手入力またはCSV取込で過去データを登録する
11. `docs/mvp-acceptance.md` の受け入れシナリオを実施する

`scripts/add-member.mjs` は最後のOWNERを下位ロールへ変更できません。OWNERを変更する場合は、先に別のOWNERを付与してください。

`scripts/seed.mjs` は開発専用です。本番環境やloopback以外のDBでは明示許可なしに実行できません。許可した場合も開発用ユーザーと固定パスワードを作成するため、本番データ投入に使わないでください。

## 4. 通常デプロイ

1. 変更内容とマイグレーションを確認する
2. デプロイ前にDBバックアップまたはsnapshotを取得する
3. `npm ci && npm run db:generate && npm run db:migrate && npm run build` を実行する
4. アプリケーションを再起動する。複数台構成ではローリングで実施する
5. `GET /api/health`、ログイン、ダッシュボード表示を確認する
6. 失敗時は前バージョンへ戻し、必要に応じてデプロイ前backupから復旧する

Prisma migrationは前方適用を前提にしています。自動的なdown migrationは用意していません。破壊的変更を含む場合は、expand/contract方式と個別復旧手順を変更ごとに設計してください。

## 5. 監視

最低限、次を監視してください。

- `GET /api/health` のHTTP 200
- アプリケーションプロセスの生存、再起動回数、CPU/メモリ
- PostgreSQL接続数、ディスク使用率、レプリケーション/snapshot状態
- リバースプロキシの5xx、レイテンシ、TLS期限
- Auth/OIDCエラー率
- バックアップジョブの成功・失敗

MVPにはアプリケーション内メトリクス基盤がないため、プロセス監視とログ収集は運用基盤側で行います。

## 6. 代表的な障害対応

### `/api/health` が503

1. PostgreSQLプロセスと接続可否を確認する
2. `DATABASE_URL` のホスト、ポート、DB名、認証を確認する
3. アプリケーションログで接続エラーを確認する
4. DB復旧後にアプリケーションを再起動し、HTTP 200へ戻ることを確認する

### ログインできない

1. OIDCプロバイダー側の障害有無を確認する
2. issuer、client ID、client secret、callback URLを確認する
3. `APP_URL` / `AUTH_URL` と公開ホスト名が一致しているか確認する
4. `AUTH_SECRET` を誤って変更していないか確認する。変更すると既存セッションは無効になる

### CSV取込でエラーが多い

1. 取込詳細画面のエラー一覧で列対応と行番号を確認する
2. 日付形式、収支区分、金額、通貨、分類名を修正する
3. 重複候補は自動削除されていないことを確認し、意図した重複だけ明示的に取り込む
4. 取込履歴と監査イベントを残したまま、必要行だけ再取込する

### データ復旧が必要

`docs/backup-policy.md` の復旧手順に従います。復旧後はヘルスチェック、監査イベント、最新取込履歴、ダッシュボード集計を確認してください。

## 7. セキュリティ運用

- 秘密情報はGitへコミットせず、ホスティング環境の秘密情報管理へ保存する
- `AUTH_SECRET`、DBパスワード、OIDC secretは漏洩時に即時ローテーションする
- 本番では開発用Credentialsを無効化する。起動時検証が拒否する設定を変更しない
- DBアカウントにはアプリケーションに必要な最小権限だけを付与する
- バックアップは暗号化し、本番データへのアクセス権を持つ運用者だけに限定する
- 監査イベントは定期的に確認し、想定外の削除・大量取込・権限変更を追跡する

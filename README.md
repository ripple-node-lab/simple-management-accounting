# simple-management-accounting

分類と過去データから始める簡易管理会計プラットフォームです。全体計画と受け入れ条件は [Issue #1](https://github.com/ripple-node-lab/simple-management-accounting/issues/1) に登録しています。

## 現在の状態

PR-1 の開発基盤です。収支登録やCSV取込などの業務機能はまだ実装していません。

## 技術構成

- Next.js App Router / React / TypeScript strict
- Tailwind CSS
- PostgreSQL 16（Docker Compose、PR-2以降で接続）
- Vitest（単体テスト）
- Playwright（E2E smoke test）
- ESLint / Prettier
- GitHub Actions CI

## 開発環境

```bash
cp .env.example .env
npm ci
docker compose up -d postgres
npm run dev
```

http://localhost:3000 を開きます。

## 検証コマンド

```bash
npm run lint
npm run format:check
npm run typecheck
npm run test
npm run build
npx playwright install chromium
npm run test:e2e
npm audit --audit-level=high
docker compose config --quiet
```

`npm run validate` で lint、format、typecheck、unit test、build を一括実行できます。Playwright のブラウザは初回のみインストールが必要です。

## 設計上の基本ルール

- MVPは入出金ベースであり、会計上の利益や税務申告を表さない
- 金額は浮動小数点で保存しない。DBでは固定小数点を使用する
- 比較期間や分母がない場合は0扱いせず「比較不能」「算出不可」と表示する
- 未分類・未配賦を隠さず明示する
- CSV重複候補は自動削除せず、利用者が確認する
- 組織間のデータアクセスを分離し、重要操作を監査イベントへ記録する

## ディレクトリ

```text
src/app/          Next.js App Routerの画面
src/lib/          環境変数、計算、表示などの共通ロジック
tests/e2e/        PlaywrightのE2Eテスト
.github/workflows/ CI
docker-compose.yml PostgreSQL開発環境
```

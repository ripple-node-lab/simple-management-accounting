# PR-6 セルフレビュー記録

対象: MVP完成、初期データ投入、運用runbook、バックアップ方針、受け入れシナリオ、production相当E2E。

## 1回目: 要件・受け入れ条件

確認観点: Issue #1のPR-6完了条件と構想書Phase 1受け入れ条件を満たすこと。

- CSVエクスポートはPR-5で実装済みのため、PR-6では受け入れシナリオと本番相当検証へ組み込んだ。
- 初期組織作成、初期分類、membership付与の運用スクリプトを追加した。
- 修正が集計へ反映されることを示す統合テストを追加した。
- production buildと`next start`で全E2Eを実行する `npm run test:e2e:production` を追加した。
- 認証だけは外部IdPを使えないローカル検証上の制約があるため、loopback限定の例外として明示した。実OIDC接続確認は残課題とする。

## 2回目: セキュリティ

確認観点: 本番で開発用ログインが有効化されないこと、運用スクリプトが権限をunsafeに変更しないこと。

- 初回のproduction E2Eは、本番必須のOIDC設定がないため起動失敗した。検証用に緩和するのではなく、`AUTH_ALLOW_LOCAL_PRODUCTION_E2E` とloopback URL/DBの両方を必須にした。
- `credentialsEnabled` 側でもloopback条件を再確認し、instrumentationだけに依存しないようにした。
- 最後のOWNERを誤って降格できないよう `scripts/add-member.mjs` にguardを追加した。
- ヘルスチェックは認証不要だが、秘密情報・内部エラー詳細を返さず `no-store` とした。
- バックアップ方針へ暗号化、アクセス制限、パスワードをコマンドへ直接書かない注意を入れた。
- 開発用seedの本番判定が `NODE_ENV` だけでは不十分だったため、non-loopback DBでも明示許可がない限り拒否するようにした。

## 3回目: データ・運用整合性

確認観点: 初期投入、デプロイ、復旧、監査が実運用で矛盾しないこと。

- 組織作成とOWNER membership、初期分類作成を同一transactionにした。
- membership付与・変更を監査イベントへ記録するようにした。
- 開発用seedは本番で拒否される既存挙動をrunbookへ明記した。
- Prisma migrationがforward-onlyであることを明記し、破壊的変更は個別復旧手順が必要とした。
- 現行MVPが元CSV byte列ではなく取込行rawDataを保持していることを確認し、バックアップ対象の記述を実装へ合わせた。

## 4回目: UX・運用者視点

確認観点: 運用者が迷わず初期化、監視、復旧、受け入れを実施できること。

- 初期デプロイを環境変数、migration、起動、OIDC login、組織作成、member追加の順に整理した。
- `/api/health`、プロセス、DB、proxy、OIDC、backup jobの監視対象を明記した。
- 障害対応はDB接続、ログイン、CSV取込、復旧の代表例に絞った。
- 受け入れシナリオはPhase 1条件と自動化証跡の対応表から始め、手順を日常操作順に並べた。

## 5回目: テスト・保守性

確認観点: production相当検証が再現可能で、既存E2Eが実行環境差に弱くないこと。

- productionモードでは編集リンクが未フィルタ状態の多数行へ一致し得ることが分かったため、対象摘要を含む行へscopeするhelperへ変更した。
- 当初検討した `.next-production` 分離はNextによるtsconfig自動変更と設定差を招くため使わず、標準 `.next` のproduction buildで検証する方針へ戻した。
- dev E2E実行後にproduction E2Eを連続実行し、両方とも19件passすることを確認した。
- 運用スクリプトは実DBを使う統合テストで、組織作成、初期分類、監査、member追加、無効role、missing user、最後のOWNER降格を確認した。
- 環境変数検証はloopback例外、非loopback拒否、開発用secret拒否を追加した。

## 未解決の既知事項

- 実OIDCプロバイダーとの接続確認は未実施である。
- バックアップ方針は文書化済みだが、実際の本番インフラ上での復旧訓練は未実施である。
- 複数台デプロイ、メトリクス基盤、ログ基盤は運用環境側の実装が必要である。

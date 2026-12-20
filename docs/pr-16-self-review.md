# PR-16 定量・定性評価 セルフレビュー

## 1. 金額・数値の正確性

- 定量指標の値は `Decimal(19,4)` で保持し、binary floating point を使わない。
- 異なる単位の指標を合算しない: 集計・合計表示は実装せず、指標ごと（指標名+単位）の行表示のみ。
- 定性評価は数値スコアに変換しない。LOW/MEDIUM/HIGH のラベルのみ。

## 2. 権限・組織分離

- すべての操作は `requireOrganizationAccess(userId, organizationId, "EDITOR")`。
- 参照・削除は `outcome: { organizationId }` スコープで絞り、他組織の成果を操作できない。
- VIEWER は閲覧のみ（操作系は EDITOR 以上）。

## 3. 監査

- 登録: outcome_metric.created / outcome_evaluation.created（after スナップショット）
- 削除: outcome_metric.deleted / outcome_evaluation.deleted（before スナップショット）
- すべてトランザクション内で監査と本体を原子化。

## 4. 設計整合（構想書）

- 評価軸は独自性/再利用可能性/戦略的重要性/その他の enum。自由入力にしないことで表記ゆれを防ぐ。
- 自己評価と第三者評価を evaluatorKind で区別（Phase 4 の信用イベントと同じ SELF/THIRD_PARTY 区分を使用）。
- 評価には根拠（rationale）を必須化。評価日・評価者を記録し、時点を区別できる。
- 四半期ビュー: 詳細画面で評価を暦四半期（YYYYQn）ごとにグループ表示。年度またぎの長期成果を単年度で断定しない構想に合わせ、評価は時点ごとに蓄積する。
- 定量と定性は別テーブル・別セクションで混同しない。
- 単一スコアへの統合・金銭換算は行わない。

## 5. 運用・UX

- 無効化された成果には指標・評価を追加できない（INACTIVE_OUTCOME）。
- 同一成果の同一指標・単位・月の重複登録は拒否（DUPLICATE_METRIC）。別単位は別指標として許可。
- 削除は物理削除だが監査に before を残す（証拠・関係と同じ方針）。

## レビューで修正した点 / 判断メモ

- `evaluatedOn` は日付入力。YYYY-MM-DD 形式を検証。
- 評価軸 OTHER を用意し、列挙にない軸を「その他+根拠メモ」で表現できるようにした。

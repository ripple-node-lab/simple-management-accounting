# PR-17 参考換算 セルフレビュー

## 1. 金額の正確性

- 換算額は `Decimal(19,4)`。表示は既存の `formatMoney`（Decimal文字列ベース）を使い、Number変換しない。
- 負の換算額は拒否（INVALID_AMOUNT）。

## 2. 構想書の原則

- 金銭換算は必須ではない: 換算レコードがない成果は金銭化されない（ゼロ扱いもしない）。
- 前提（assumptions）を必須入力。方法（COST_SAVING/MARKET_PRICE/REPLACEMENT_COST/OTHER）と不確実性（LOW/MEDIUM/HIGH）を明示。
- 画面では常に「参考値」バッジと「確定の金銭価値ではなく、収支・予算・採算の集計には含まれません」の注記を表示。
- 参考換算は Transaction/BudgetLine/配賦など金銭集計のテーブルに一切書き込まない（統合テストで確認）。
- 換算値の合計・収支との合算ビューは提供しない（混在防止）。

## 3. 権限・組織分離

- 登録・削除は EDITOR 以上、組織スコープ検証済み。VIEWER は閲覧のみ。

## 4. 監査

- outcome_valuation.created/deleted。削除時は before スナップショット。トランザクションで原子化。

## 5. 運用

- 無効化された成果には追加不可。換算日は YYYY-MM-DD 検証。
- 削除は物理削除+監査（他の成果サブレコードと同じ方針）。

## 判断メモ

- currency は将来の多通貨を見据え保持するが、既定JPY・3文字 uppercase。換算レート等は扱わない。

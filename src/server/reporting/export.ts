import type { TransactionType } from "@prisma/client";
import { formatDateValue } from "@/server/accounting/validation";

type ExportableTransaction = {
  id: string;
  type: TransactionType;
  occurredOn: Date;
  amount: { toString(): string };
  currency: string;
  description: string | null;
  category: { name: string } | null;
  department: { name: string } | null;
  project: { name: string } | null;
  sourceImportBatchId: string | null;
};

export function csvCell(value: string | null | undefined): string {
  let text = value ?? "";
  if (/^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function transactionsToCsv(transactions: ExportableTransaction[]): string {
  const rows = transactions.map((transaction) =>
    [
      formatDateValue(transaction.occurredOn),
      transaction.type === "INCOME" ? "収入" : "支出",
      transaction.amount.toString(),
      transaction.currency,
      transaction.category?.name ?? "",
      transaction.department?.name ?? "",
      transaction.project?.name ?? "",
      transaction.description ?? "",
      transaction.id,
      transaction.sourceImportBatchId ?? "",
    ]
      .map(csvCell)
      .join(","),
  );

  return (
    [
      [
        "日付",
        "収支区分",
        "金額",
        "通貨",
        "分類",
        "部門",
        "プロジェクト",
        "摘要",
        "明細ID",
        "取込バッチID",
      ].join(","),
      ...rows,
    ].join("\r\n") + "\r\n"
  );
}

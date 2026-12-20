import { describe, expect, it } from "vitest";
import { csvCell, transactionsToCsv } from "./export";

describe("csvCell", () => {
  it.each([
    ["plain", "plain"],
    ['a"b', '"a""b"'],
    ["a,b", '"a,b"'],
    ["a\nb", '"a\nb"'],
    [null, ""],
    ["=SUM(1)", "'=SUM(1)"],
  ])("escapes %j", (input, expected) => {
    expect(csvCell(input)).toBe(expected);
  });
});

describe("transactionsToCsv", () => {
  it("exports exact decimal strings and Japanese type labels", () => {
    const csv = transactionsToCsv([
      {
        id: "transaction-1",
        type: "EXPENSE",
        occurredOn: new Date("2026-12-01T00:00:00.000Z"),
        amount: { toString: () => "1234.5000" },
        currency: "JPY",
        description: "電車, バス",
        category: { name: "交通費" },
        department: { name: "営業部" },
        project: { name: "新サービス開発" },
        sourceImportBatchId: "batch-1",
      },
    ]);

    expect(csv).toContain(
      "日付,収支区分,金額,通貨,分類,部門,プロジェクト,摘要,明細ID,取込バッチID",
    );
    expect(csv).toContain(
      '2026-12-01,支出,1234.5000,JPY,交通費,営業部,新サービス開発,"電車, バス",transaction-1,batch-1',
    );
  });
});

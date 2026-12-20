import { describe, expect, it } from "vitest";
import {
  guessImportMapping,
  normalizeCsvDescription,
  normalizeImportMapping,
  parseCsvDateInput,
  parseCsvTransactionType,
} from "./validation";

describe("normalizeImportMapping", () => {
  it("normalizes required and optional columns", () => {
    expect(
      normalizeImportMapping(
        {
          dateColumn: "0",
          amountColumn: "2",
          typeColumn: "1",
          categoryColumn: "3",
          descriptionColumn: "",
          currencyColumn: null,
          defaultCategoryId: " category-1 ",
        },
        4,
      ),
    ).toEqual({
      dateColumn: 0,
      amountColumn: 2,
      typeColumn: 1,
      categoryColumn: 3,
      descriptionColumn: null,
      currencyColumn: null,
      defaultCategoryId: "category-1",
    });
  });

  it.each([
    ["-1", "1", "2"],
    ["0", "0", "2"],
    ["0", "1", "1"],
    ["0", "1", "4"],
  ])("rejects invalid required columns %s %s %s", (date, amount, type) => {
    expect(() =>
      normalizeImportMapping({ dateColumn: date, amountColumn: amount, typeColumn: type }, 3),
    ).toThrow();
  });
});

describe("guessImportMapping", () => {
  it("guesses Japanese headers", () => {
    expect(guessImportMapping(["取引日", "収支区分", "金額", "分類", "摘要", "通貨"])).toEqual({
      dateColumn: 0,
      typeColumn: 1,
      amountColumn: 2,
      categoryColumn: 3,
      descriptionColumn: 4,
      currencyColumn: 5,
    });
  });
});

describe("parseCsvDateInput", () => {
  it.each([
    ["2026-12-01", "2026-12-01T00:00:00.000Z"],
    ["2026/12/1", "2026-12-01T00:00:00.000Z"],
    ["2026年12月1日", "2026-12-01T00:00:00.000Z"],
    ["２０２６年１２月１日", "2026-12-01T00:00:00.000Z"],
  ])("parses %s", (input, expected) => {
    expect(parseCsvDateInput(input).toISOString()).toBe(expected);
  });

  it.each(["12/01/2026", "2026-02-30", ""])("rejects invalid date %s", (input) => {
    expect(() => parseCsvDateInput(input)).toThrow();
  });
});

describe("parseCsvTransactionType", () => {
  it.each([
    ["収入", "INCOME"],
    ["入金", "INCOME"],
    ["income", "INCOME"],
    ["支出", "EXPENSE"],
    ["出金", "EXPENSE"],
    ["expense", "EXPENSE"],
  ])("parses %s", (input, expected) => {
    expect(parseCsvTransactionType(input)).toBe(expected);
  });

  it("rejects unknown types", () => {
    expect(() => parseCsvTransactionType("振替")).toThrow();
  });
});

describe("normalizeCsvDescription", () => {
  it("trims and allows empty descriptions", () => {
    expect(normalizeCsvDescription("  電車賃  ")).toBe("電車賃");
    expect(normalizeCsvDescription("  ")).toBeNull();
  });

  it("rejects descriptions over 200 characters", () => {
    expect(() => normalizeCsvDescription("あ".repeat(201))).toThrow();
  });
});

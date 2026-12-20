import { describe, expect, it } from "vitest";
import {
  formatMoney,
  normalizeCategoryInput,
  normalizeCurrencyInput,
  normalizeTransactionInput,
  parseMoneyInput,
  parseOccurredOnInput,
} from "./validation";

describe("accounting validation", () => {
  it.each([
    ["12000", "12000"],
    ["12,000.5", "12000.5"],
    ["￥12,000", "12000"],
    ["１２，０００．２５", "12000.25"],
    ["0.0001", "0.0001"],
  ])("parses fixed decimal amount %s", (input, expected) => {
    expect(parseMoneyInput(input).toString()).toBe(expected);
  });

  it.each(["", "abc", "-1", "0", "1.00001", "1000000000000000", "1e5"])(
    "rejects invalid amount %s",
    (input) => {
      expect(() => parseMoneyInput(input)).toThrow();
    },
  );

  it("parses a valid UTC date", () => {
    expect(parseOccurredOnInput("2026-02-28").toISOString()).toBe("2026-02-28T00:00:00.000Z");
  });

  it.each(["2026-02-29", "2026/02/28", "2026-13-01", "not-a-date"])(
    "rejects invalid date %s",
    (input) => {
      expect(() => parseOccurredOnInput(input)).toThrow();
    },
  );

  it("normalizes blank category and description to null", () => {
    expect(
      normalizeTransactionInput({
        type: "EXPENSE",
        occurredOn: "2026-12-01",
        amount: "100",
        categoryId: " ",
        description: " ",
      }),
    ).toMatchObject({ categoryId: null, description: null });
  });

  it("rejects a long description", () => {
    expect(() =>
      normalizeTransactionInput({
        type: "EXPENSE",
        occurredOn: "2026-12-01",
        amount: "100",
        description: "x".repeat(201),
      }),
    ).toThrow("摘要");
  });

  it.each([
    ["1000", "1,000"],
    ["1000.0000", "1,000"],
    ["1000.2500", "1,000.25"],
    ["-1234567.5", "-1,234,567.5"],
  ])("formats money %s as %s", (input, expected) => {
    expect(formatMoney(input)).toBe(expected);
  });

  it("normalizes category name whitespace and default values", () => {
    expect(normalizeCategoryInput({ name: "  交通　費  ", type: "EXPENSE" })).toMatchObject({
      name: "交通 費",
      type: "EXPENSE",
      sortOrder: 0,
      isActive: true,
    });
  });

  it.each([
    { name: " ", type: "EXPENSE" },
    { name: "x".repeat(51), type: "EXPENSE" },
    { name: "分類", type: "EXPENSE", sortOrder: "-1" },
    { name: "分類", type: "EXPENSE", sortOrder: "10000" },
    { name: "分類", type: "EXPENSE", sortOrder: "1.5" },
    { name: "分類", type: "OTHER" },
  ])("rejects invalid category input %#", (input) => {
    expect(() => normalizeCategoryInput(input)).toThrow();
  });

  it.each([
    [undefined, "JPY"],
    ["jpy", "JPY"],
    [" usd ", "USD"],
  ])("normalizes currency %s", (input, expected) => {
    expect(normalizeCurrencyInput(input)).toBe(expected);
  });

  it.each(["JP", "JPY1", "123"])("rejects invalid currency %s", (input) => {
    expect(() => normalizeCurrencyInput(input)).toThrow();
  });
});

import { describe, expect, it } from "vitest";
import { computeCategoryVariance, fiscalYearForMonth } from "./variance";

describe("fiscalYearForMonth", () => {
  it.each([
    [2026, 4, 4, 2026],
    [2026, 12, 4, 2026],
    [2027, 1, 4, 2026],
    [2027, 3, 4, 2026],
    [2026, 1, 1, 2026],
    [2026, 12, 1, 2026],
  ])(
    "year %d month %d with start month %d belongs to fiscal year %d",
    (year, month, start, expected) => {
      expect(fiscalYearForMonth(year, month, start)).toBe(expected);
    },
  );
});

describe("computeCategoryVariance", () => {
  const names = new Map([
    ["cat-sales", { name: "売上", type: "INCOME" as const }],
    ["cat-transport", { name: "交通費", type: "EXPENSE" as const }],
  ]);

  it("computes variance, achievement rate, and favorable signs", () => {
    const rows = computeCategoryVariance(
      [
        { categoryId: "cat-sales", month: 12, amount: "100000" },
        { categoryId: "cat-transport", month: 12, amount: "10000" },
      ],
      [
        { type: "INCOME", categoryId: "cat-sales", amount: "120000" },
        { type: "EXPENSE", categoryId: "cat-transport", amount: "12000" },
      ],
      12,
      names,
    );

    const sales = rows.find((row) => row.categoryId === "cat-sales");
    expect(sales?.variance?.toString()).toBe("20000");
    expect(sales?.achievementRate).toBeCloseTo(1.2);
    expect(sales?.favorable).toBe(true);

    const transport = rows.find((row) => row.categoryId === "cat-transport");
    expect(transport?.variance?.toString()).toBe("2000");
    expect(transport?.achievementRate).toBeCloseTo(1.2);
    expect(transport?.favorable).toBe(false);
  });

  it("treats under-budget expense as favorable", () => {
    const rows = computeCategoryVariance(
      [{ categoryId: "cat-transport", month: 12, amount: "10000" }],
      [{ type: "EXPENSE", categoryId: "cat-transport", amount: "8000" }],
      12,
      names,
    );

    expect(rows[0]?.variance?.toString()).toBe("-2000");
    expect(rows[0]?.favorable).toBe(true);
  });

  it("does not compute achievement rate for zero budget", () => {
    const rows = computeCategoryVariance(
      [{ categoryId: "cat-transport", month: 12, amount: "0" }],
      [{ type: "EXPENSE", categoryId: "cat-transport", amount: "100" }],
      12,
      names,
    );

    expect(rows[0]?.hasBudget).toBe(true);
    expect(rows[0]?.achievementRate).toBeNull();
  });

  it("marks rows without a budget line as no-budget and skips variance", () => {
    const rows = computeCategoryVariance(
      [],
      [{ type: "EXPENSE", categoryId: "cat-transport", amount: "500" }],
      12,
      names,
    );

    expect(rows[0]?.hasBudget).toBe(false);
    expect(rows[0]?.variance).toBeNull();
    expect(rows[0]?.achievementRate).toBeNull();
  });

  it("separates uncategorized income and expense into distinct rows", () => {
    const rows = computeCategoryVariance(
      [],
      [
        { type: "INCOME", categoryId: null, amount: "1000" },
        { type: "EXPENSE", categoryId: null, amount: "300" },
      ],
      12,
      names,
    );

    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.type === "INCOME")?.actual.toString()).toBe("1000");
    expect(rows.find((row) => row.type === "EXPENSE")?.actual.toString()).toBe("300");
  });

  it("uses exact decimal arithmetic for fractional amounts", () => {
    const rows = computeCategoryVariance(
      [{ categoryId: "cat-transport", month: 12, amount: "0.3" }],
      [{ type: "EXPENSE", categoryId: "cat-transport", amount: "0.1" }],
      12,
      names,
    );

    expect(rows[0]?.variance?.toString()).toBe("-0.2");
  });

  it("ignores budget lines of other months", () => {
    const rows = computeCategoryVariance(
      [
        { categoryId: "cat-transport", month: 11, amount: "999" },
        { categoryId: "cat-transport", month: 12, amount: "100" },
      ],
      [],
      12,
      names,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]?.budget.toString()).toBe("100");
  });

  it("keeps rows with budget but no actual at zero actual", () => {
    const rows = computeCategoryVariance(
      [{ categoryId: "cat-sales", month: 12, amount: "100000" }],
      [],
      12,
      names,
    );

    expect(rows[0]?.actual.toString()).toBe("0");
    expect(rows[0]?.achievementRate).toBe(0);
    expect(rows[0]?.favorable).toBe(false);
  });
});

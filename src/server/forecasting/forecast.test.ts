import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import {
  addMonthKeys,
  aggregateMonthlyTypeTotals,
  forecastByMonthlyAverage,
  forecastBySameMonthLastYear,
  type MonthlyTypeTotals,
} from "@/server/forecasting/forecast";

function actual(month: string, income: string, expense: string): MonthlyTypeTotals {
  return {
    month,
    income: new Prisma.Decimal(income),
    expense: new Prisma.Decimal(expense),
    hasActuals: true,
    hasIncome: new Prisma.Decimal(income).greaterThan(0),
    hasExpense: new Prisma.Decimal(expense).greaterThan(0),
  };
}

describe("addMonthKeys", () => {
  it("moves across year boundaries", () => {
    expect(addMonthKeys("2026-01", -1)).toBe("2025-12");
    expect(addMonthKeys("2026-12", 2)).toBe("2027-02");
    expect(addMonthKeys("2026-03", -12)).toBe("2025-03");
  });
});

describe("forecastByMonthlyAverage", () => {
  const actuals = [
    actual("2026-01", "100000", "60000"),
    actual("2026-02", "120000", "80000"),
    actual("2026-03", "80000", "40000"),
  ];

  it("averages the lookback months with exact decimals", () => {
    const result = forecastByMonthlyAverage(actuals, "2026-04", 3);
    expect(result.income?.toString()).toBe("100000");
    expect(result.expense?.toString()).toBe("60000");
    expect(result.basisMonths).toHaveLength(3);
  });

  it("skips months without actuals instead of treating them as zero", () => {
    const sparse = [actual("2026-01", "100000", "50000"), actual("2026-03", "300000", "150000")];
    const result = forecastByMonthlyAverage(sparse, "2026-04", 3);
    // 2月は実績なし: 0円で平均せず2件の母数で割る
    expect(result.income?.toString()).toBe("200000");
    expect([...result.basisMonths].sort()).toEqual(["2026-01", "2026-03"]);
  });

  it("returns null when no lookback month has actuals", () => {
    const result = forecastByMonthlyAverage([], "2026-04", 3);
    expect(result.income).toBeNull();
    expect(result.expense).toBeNull();
  });

  it("returns null for a type no basis month records", () => {
    const incomeOnly = [
      actual("2026-01", "100000", "0"),
      actual("2026-02", "120000", "0"),
    ];
    const result = forecastByMonthlyAverage(incomeOnly, "2026-03", 2);
    expect(result.income?.toString()).toBe("110000");
    expect(result.expense).toBeNull();
  });

  it("does not mix future or current month actuals", () => {
    const result = forecastByMonthlyAverage(actuals, "2026-01", 3);
    expect(result.basisMonths).toHaveLength(0);
    expect(result.income).toBeNull();
  });

  it("keeps decimal precision in non-integer averages", () => {
    const result = forecastByMonthlyAverage(
      [
        actual("2026-01", "100", "10"),
        actual("2026-02", "101", "11"),
        actual("2026-03", "102", "12"),
      ],
      "2026-04",
      3,
    );
    expect(result.income?.toString()).toBe("101");
    const thirds = forecastByMonthlyAverage(
      [actual("2026-01", "100", "30"), actual("2026-02", "101", "31")],
      "2026-03",
      2,
    );
    expect(thirds.income?.toString()).toBe("100.5");
  });
});

describe("forecastBySameMonthLastYear", () => {
  it("copies the same month of the previous year", () => {
    const result = forecastBySameMonthLastYear([actual("2025-04", "90000", "45000")], "2026-04");
    expect(result.income?.toString()).toBe("90000");
    expect(result.expense?.toString()).toBe("45000");
    expect(result.basisMonths).toEqual(["2025-04"]);
  });

  it("returns null when the previous year month has no actuals", () => {
    const result = forecastBySameMonthLastYear([actual("2025-05", "90000", "45000")], "2026-04");
    expect(result.income).toBeNull();
  });
});

describe("aggregateMonthlyTypeTotals", () => {
  it("groups income and expense per month", () => {
    const result = aggregateMonthlyTypeTotals([
      { type: "INCOME", occurredOn: new Date(Date.UTC(2026, 0, 5)), amount: "100" },
      { type: "EXPENSE", occurredOn: new Date(Date.UTC(2026, 0, 6)), amount: "40" },
      { type: "INCOME", occurredOn: new Date(Date.UTC(2026, 1, 1)), amount: "200" },
    ]);
    expect(result).toHaveLength(2);
    expect(result[0].month).toBe("2026-01");
    expect(result[0].income.toString()).toBe("100");
    expect(result[0].expense.toString()).toBe("40");
  });
});

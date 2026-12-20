import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  addMonthsUtc,
  aggregateByManagementUnit,
  aggregateDashboard,
  monthKeyUtc,
  monthStartUtc,
  parseMonthInput,
  type AggregatableTransaction,
} from "./aggregation";

function transaction(
  type: "INCOME" | "EXPENSE",
  occurredOn: string,
  amount: string,
  categoryId: string | null = null,
  categoryName: string | null = null,
): AggregatableTransaction {
  return {
    type,
    occurredOn: new Date(`${occurredOn}T00:00:00.000Z`),
    amount: new Prisma.Decimal(amount),
    categoryId,
    category: categoryName ? { name: categoryName } : null,
  };
}

describe("month helpers", () => {
  it("parses YYYY-MM input", () => {
    expect(parseMonthInput("2026-12")).toEqual({ year: 2026, month: 12 });
  });

  it.each(["2026-13", "2026-00", "2026/12", ""])("rejects invalid month %s", (value) => {
    expect(() => parseMonthInput(value)).toThrow();
  });

  it("handles year boundaries", () => {
    expect(monthKeyUtc(addMonthsUtc(monthStartUtc(2026, 1), -1))).toBe("2025-12");
    expect(monthKeyUtc(addMonthsUtc(monthStartUtc(2026, 12), 1))).toBe("2027-01");
  });
});

describe("aggregateDashboard", () => {
  it("aggregates exact decimal amounts by month and category", () => {
    const result = aggregateDashboard(
      [
        transaction("INCOME", "2026-12-01", "100000.10", "income-1", "売上"),
        transaction("INCOME", "2026-12-31", "0.20", "income-1", "売上"),
        transaction("EXPENSE", "2026-12-15", "25000.25", "expense-1", "交通費"),
        transaction("EXPENSE", "2026-11-15", "20000", "expense-1", "交通費"),
      ],
      "2026-12",
    );

    expect(result.currentMonth.income.toString()).toBe("100000.3");
    expect(result.currentMonth.expense.toString()).toBe("25000.25");
    expect(result.currentMonth.balance.toString()).toBe("75000.05");
    expect(result.previousMonth.expense.toString()).toBe("20000");
    const sales = result.categories.find((category) => category.categoryName === "売上");
    const transport = result.categories.find((category) => category.categoryName === "交通費");
    expect(sales?.total.toString()).toBe("100000.3");
    expect(sales?.ratio).toBeCloseTo(1);
    expect(transport?.total.toString()).toBe("25000.25");
    expect(transport?.ratio).toBeCloseTo(1);
  });

  it("keeps thirteen months for year comparison and twelve trend months", () => {
    const result = aggregateDashboard(
      [transaction("INCOME", "2025-12-01", "100"), transaction("INCOME", "2026-12-01", "150")],
      "2026-12",
    );

    expect(result.allMonths).toHaveLength(13);
    expect(result.trendMonths).toHaveLength(12);
    expect(result.allMonths[0].month).toBe("2025-12");
    expect(result.previousYearMonth.income.toString()).toBe("100");
    expect(result.trendMonths[0].month).toBe("2026-01");
    expect(result.trendMonths[11].month).toBe("2026-12");
  });

  it("tracks uncategorized income and expense separately", () => {
    const result = aggregateDashboard(
      [
        transaction("INCOME", "2026-12-01", "1000.01"),
        transaction("EXPENSE", "2026-12-02", "2000.02"),
        transaction("EXPENSE", "2026-11-02", "999"),
      ],
      "2026-12",
    );

    expect(result.unclassifiedIncome.toString()).toBe("1000.01");
    expect(result.unclassifiedExpense.toString()).toBe("2000.02");
    expect(result.unclassifiedTransactionCount).toBe(2);
    expect(result.categories.filter((category) => category.categoryId === null)).toHaveLength(2);
  });

  it("returns null ratios when a type denominator is zero", () => {
    const result = aggregateDashboard(
      [
        transaction("EXPENSE", "2026-12-02", "2000", "expense-1", "交通費"),
        transaction("INCOME", "2026-12-03", "0", "income-1", "売上"),
      ],
      "2026-12",
    );

    expect(result.categories.find((category) => category.type === "EXPENSE")?.ratio).toBeCloseTo(1);
    expect(result.categories.find((category) => category.type === "INCOME")?.ratio).toBeNull();
    expect(result.currentMonth.income.isZero()).toBe(true);
  });

  it("ignores transactions outside the thirteen month comparison window", () => {
    const result = aggregateDashboard(
      [transaction("INCOME", "2025-11-30", "100"), transaction("INCOME", "2026-12-01", "200")],
      "2026-12",
    );

    expect(result.allMonths.reduce((sum, month) => sum + month.transactionCount, 0)).toBe(1);
    expect(result.previousYearMonth.transactionCount).toBe(0);
  });
});

describe("aggregateByManagementUnit", () => {
  const base = {
    occurredOn: new Date("2026-12-10T00:00:00.000Z"),
    categoryId: null,
  };

  it("groups income and expense by department with unassigned last", () => {
    const rows = aggregateByManagementUnit(
      [
        {
          ...base,
          type: "EXPENSE",
          amount: "1000",
          departmentId: "d1",
          department: { name: "営業部" },
        },
        {
          ...base,
          type: "EXPENSE",
          amount: "500",
          departmentId: "d1",
          department: { name: "営業部" },
        },
        {
          ...base,
          type: "INCOME",
          amount: "3000",
          departmentId: "d1",
          department: { name: "営業部" },
        },
        { ...base, type: "EXPENSE", amount: "200", departmentId: null, department: null },
      ],
      "department",
    );

    expect(rows).toHaveLength(2);
    const sales = rows.find((row) => row.unitId === "d1");
    expect(sales?.income.toString()).toBe("3000");
    expect(sales?.expense.toString()).toBe("1500");
    expect(sales?.balance.toString()).toBe("1500");
    expect(sales?.transactionCount).toBe(3);

    const unassigned = rows[rows.length - 1];
    expect(unassigned.unitId).toBeNull();
    expect(unassigned.key).toBe("unassigned");
    expect(unassigned.expense.toString()).toBe("200");
  });

  it("groups by project and sorts by total volume descending", () => {
    const rows = aggregateByManagementUnit(
      [
        { ...base, type: "EXPENSE", amount: "100", projectId: "p-small", project: { name: "小" } },
        { ...base, type: "EXPENSE", amount: "900", projectId: "p-large", project: { name: "大" } },
      ],
      "project",
    );

    expect(rows[0]?.unitId).toBe("p-large");
    expect(rows[1]?.unitId).toBe("p-small");
  });

  it("uses exact decimal arithmetic for fractional amounts", () => {
    const rows = aggregateByManagementUnit(
      [
        { ...base, type: "EXPENSE", amount: "0.1", departmentId: "d1", department: { name: "部" } },
        { ...base, type: "EXPENSE", amount: "0.2", departmentId: "d1", department: { name: "部" } },
      ],
      "department",
    );

    expect(rows[0]?.expense.toString()).toBe("0.3");
  });

  it("returns an empty array for no transactions", () => {
    expect(aggregateByManagementUnit([], "project")).toEqual([]);
  });
});

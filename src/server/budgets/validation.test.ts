import { describe, expect, it } from "vitest";
import {
  fiscalYearMonths,
  normalizeBudgetLineInput,
  normalizeBudgetVersionInput,
  parseBudgetAmountInput,
} from "./validation";

describe("normalizeBudgetVersionInput", () => {
  it("normalizes a valid initial budget version", () => {
    expect(
      normalizeBudgetVersionInput({
        fiscalYear: "2026",
        name: " 2026年度当初予算 ",
        kind: "INITIAL",
      }),
    ).toEqual({
      fiscalYear: 2026,
      name: "2026年度当初予算",
      kind: "INITIAL",
      copyFromBudgetId: null,
    });
  });

  it.each([
    [{ fiscalYear: "26", name: "x", kind: "INITIAL" }, "INVALID_FISCAL_YEAR"],
    [{ fiscalYear: "1999", name: "x", kind: "INITIAL" }, "INVALID_FISCAL_YEAR"],
    [{ fiscalYear: "2101", name: "x", kind: "INITIAL" }, "INVALID_FISCAL_YEAR"],
    [{ fiscalYear: "2026", name: "  ", kind: "INITIAL" }, "INVALID_NAME"],
    [{ fiscalYear: "2026", name: "あ".repeat(51), kind: "INITIAL" }, "NAME_TOO_LONG"],
    [{ fiscalYear: "2026", name: "x", kind: "DRAFT" }, "INVALID_KIND"],
  ])("rejects invalid input %o", (input, code) => {
    expect(() => normalizeBudgetVersionInput(input)).toThrowError(
      expect.objectContaining({ code }),
    );
  });
});

describe("parseBudgetAmountInput", () => {
  it("accepts zero as a valid budget amount", () => {
    expect(parseBudgetAmountInput("0").toString()).toBe("0");
  });

  it("accepts full-width digits and yen symbols", () => {
    expect(parseBudgetAmountInput("￥１２，０００").toString()).toBe("12000");
  });

  it.each(["-1", "abc", "", "1.00000"])("rejects %j", (input) => {
    expect(() => parseBudgetAmountInput(input)).toThrowError(
      expect.objectContaining({ code: "INVALID_AMOUNT" }),
    );
  });
});

describe("normalizeBudgetLineInput", () => {
  it("normalizes a valid line", () => {
    expect(
      normalizeBudgetLineInput({ categoryId: "cat-1", month: 4, amount: "1000.5" }),
    ).toMatchObject({
      categoryId: "cat-1",
      month: 4,
      departmentId: null,
      projectId: null,
    });
  });

  it.each([
    [{ categoryId: "", month: 4, amount: "1" }, "INVALID_CATEGORY"],
    [{ categoryId: "c", month: 0, amount: "1" }, "INVALID_MONTH"],
    [{ categoryId: "c", month: 13, amount: "1" }, "INVALID_MONTH"],
    [{ categoryId: "c", month: 1.5, amount: "1" }, "INVALID_MONTH"],
  ])("rejects invalid input %o", (input, code) => {
    expect(() => normalizeBudgetLineInput(input)).toThrowError(expect.objectContaining({ code }));
  });
});

describe("fiscalYearMonths", () => {
  it("returns 12 consecutive months starting at the fiscal year start month", () => {
    const months = fiscalYearMonths(2026, 4);

    expect(months).toHaveLength(12);
    expect(months[0]).toEqual({ year: 2026, month: 4 });
    expect(months[8]).toEqual({ year: 2026, month: 12 });
    expect(months[9]).toEqual({ year: 2027, month: 1 });
    expect(months[11]).toEqual({ year: 2027, month: 3 });
  });

  it("handles January start without year rollover", () => {
    const months = fiscalYearMonths(2026, 1);

    expect(months[0]).toEqual({ year: 2026, month: 1 });
    expect(months[11]).toEqual({ year: 2026, month: 12 });
  });

  it("covers every calendar month exactly once", () => {
    for (const startMonth of [1, 4, 7, 12]) {
      const monthNumbers = fiscalYearMonths(2026, startMonth).map((entry) => entry.month);
      expect(new Set(monthNumbers).size).toBe(12);
    }
  });
});

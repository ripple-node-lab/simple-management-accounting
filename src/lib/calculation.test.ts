import { describe, expect, it } from "vitest";
import {
  calculateCashBalance,
  calculateGrowthRate,
  calculateRatio,
  toDecimal,
} from "./calculation";

describe("calculateRatio", () => {
  it("calculates a normal ratio", () => {
    expect(calculateRatio(25, 200)).toBe(0.125);
  });

  it("returns null when the denominator is zero", () => {
    expect(calculateRatio(100, 0)).toBeNull();
  });

  it.each([NaN, Infinity, -Infinity])("returns null for non-finite numerator %s", (value) => {
    expect(calculateRatio(value, 100)).toBeNull();
  });

  it.each([NaN, Infinity, -Infinity])("returns null for non-finite denominator %s", (value) => {
    expect(calculateRatio(100, value)).toBeNull();
  });
});

describe("calculateGrowthRate", () => {
  it("calculates positive growth", () => {
    expect(calculateGrowthRate(120, 100)).toBeCloseTo(0.2);
  });

  it("calculates negative growth", () => {
    expect(calculateGrowthRate(80, 100)).toBeCloseTo(-0.2);
  });

  it("returns null without a comparison period", () => {
    expect(calculateGrowthRate(100, null)).toBeNull();
  });

  it("returns null when comparison is zero", () => {
    expect(calculateGrowthRate(100, 0)).toBeNull();
  });
});

describe("toDecimal", () => {
  it.each(["0", "1000.01", "-250.5", 0, 1000])("accepts finite decimal input %s", (value) => {
    expect(toDecimal(value).isFinite()).toBe(true);
  });

  it.each([NaN, Infinity, -Infinity])("rejects non-finite input %s", (value) => {
    expect(() => toDecimal(value)).toThrow("finite decimal");
  });

  it("rejects non-numeric text", () => {
    expect(() => toDecimal("not-a-number")).toThrow();
  });
});

describe("calculateCashBalance", () => {
  it("subtracts expense from income without binary floating point error", () => {
    expect(calculateCashBalance("0.3", "0.1").toString()).toBe("0.2");
  });

  it("allows a negative balance", () => {
    expect(calculateCashBalance("100", "300").toString()).toBe("-200");
  });

  it("avoids binary floating point artifacts", () => {
    expect(calculateCashBalance("1000.01", "0.01").toString()).toBe("1000");
  });

  it.each([
    [NaN, 100],
    [100, NaN],
    [Infinity, 100],
    [100, Infinity],
  ])("rejects non-finite input %j", (income, expense) => {
    expect(() => calculateCashBalance(income, expense)).toThrow("finite decimal");
  });
});

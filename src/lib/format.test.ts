import { describe, expect, it } from "vitest";
import { formatNumber, formatPercent, formatUnavailableComparison } from "./format";

describe("formatNumber", () => {
  it("formats numbers for Japanese locale", () => {
    expect(formatNumber(1234567)).toBe("1,234,567");
  });

  it("formats zero", () => {
    expect(formatNumber(0)).toBe("0");
  });
});

describe("formatPercent", () => {
  it("formats a ratio as a percentage with one decimal place", () => {
    expect(formatPercent(0.125)).toBe("12.5%");
  });

  it("rounds to one decimal place", () => {
    expect(formatPercent(0.12345)).toBe("12.3%");
  });

  it.each([null, NaN, Infinity, -Infinity])("marks %s as unavailable", (value) => {
    expect(formatPercent(value)).toBe("算出不可");
  });
});

describe("formatUnavailableComparison", () => {
  it("uses an explicit unavailable label", () => {
    expect(formatUnavailableComparison()).toBe("比較不能");
  });
});

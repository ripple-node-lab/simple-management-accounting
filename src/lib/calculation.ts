import Decimal from "decimal.js";

export function calculateRatio(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return null;
  }

  return numerator / denominator;
}

export function calculateGrowthRate(current: number, comparison: number | null): number | null {
  if (comparison === null || comparison === 0 || !Number.isFinite(current)) {
    return null;
  }

  return calculateRatio(current - comparison, comparison);
}

export function toDecimal(value: Decimal.Value): Decimal {
  const decimal = new Decimal(value);

  if (!decimal.isFinite()) {
    throw new Error("amount must be a finite decimal value");
  }

  return decimal;
}

export function calculateCashBalance(income: Decimal.Value, expense: Decimal.Value): Decimal {
  return toDecimal(income).minus(toDecimal(expense));
}

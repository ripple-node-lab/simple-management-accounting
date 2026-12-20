import { Prisma, TransactionType } from "@prisma/client";

export type MonthlyTypeTotals = {
  // "YYYY-MM" 形式の月キー
  month: string;
  income: Prisma.Decimal;
  expense: Prisma.Decimal;
  hasActuals: boolean;
};

export type ForecastMonthResult = {
  month: string;
  income: Prisma.Decimal | null;
  expense: Prisma.Decimal | null;
  basisMonths: string[];
};

export function monthKeyOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export function addMonthKeys(monthKey: string, offset: number): string {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

// 過去Nか月の平均。実績のある月だけを母数にし、欠損月を0円としては扱わない。
export function forecastByMonthlyAverage(
  actuals: MonthlyTypeTotals[],
  targetMonth: string,
  lookbackMonths: number,
): ForecastMonthResult {
  const candidates: MonthlyTypeTotals[] = [];
  for (let offset = 1; offset <= lookbackMonths; offset += 1) {
    const key = addMonthKeys(targetMonth, -offset);
    const actual = actuals.find((entry) => entry.month === key);
    if (actual?.hasActuals) {
      candidates.push(actual);
    }
  }
  if (candidates.length === 0) {
    return { month: targetMonth, income: null, expense: null, basisMonths: [] };
  }
  const count = new Prisma.Decimal(candidates.length);
  const income = candidates
    .reduce((sum, entry) => sum.plus(entry.income), new Prisma.Decimal(0))
    .div(count);
  const expense = candidates
    .reduce((sum, entry) => sum.plus(entry.expense), new Prisma.Decimal(0))
    .div(count);
  return {
    month: targetMonth,
    income,
    expense,
    basisMonths: candidates.map((entry) => entry.month),
  };
}

// 前年同月の実績をそのまま使う。前年同月に実績がなければ算出不可。
export function forecastBySameMonthLastYear(
  actuals: MonthlyTypeTotals[],
  targetMonth: string,
): ForecastMonthResult {
  const key = addMonthKeys(targetMonth, -12);
  const actual = actuals.find((entry) => entry.month === key);
  if (!actual?.hasActuals) {
    return { month: targetMonth, income: null, expense: null, basisMonths: [] };
  }
  return {
    month: targetMonth,
    income: new Prisma.Decimal(actual.income.toString()),
    expense: new Prisma.Decimal(actual.expense.toString()),
    basisMonths: [key],
  };
}

export function aggregateMonthlyTypeTotals(
  transactions: { type: TransactionType; occurredOn: Date; amount: Prisma.Decimal | string }[],
): MonthlyTypeTotals[] {
  const map = new Map<string, MonthlyTypeTotals>();
  for (const transaction of transactions) {
    const key = monthKeyOf(transaction.occurredOn);
    const existing = map.get(key) ?? {
      month: key,
      income: new Prisma.Decimal(0),
      expense: new Prisma.Decimal(0),
      hasActuals: true,
    };
    const amount = new Prisma.Decimal(transaction.amount.toString());
    if (transaction.type === "INCOME") {
      existing.income = existing.income.plus(amount);
    } else {
      existing.expense = existing.expense.plus(amount);
    }
    map.set(key, existing);
  }
  return [...map.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
}

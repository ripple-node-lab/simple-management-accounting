import { Prisma, TransactionType } from "@prisma/client";

export type MonthlyTypeTotals = {
  // "YYYY-MM" 形式の月キー
  month: string;
  income: Prisma.Decimal;
  expense: Prisma.Decimal;
  hasActuals: boolean;
  // その月に収入/支出の明細が1件でもあるか。ない型は未記録の可能性があるため0円と断言しない。
  hasIncome: boolean;
  hasExpense: boolean;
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
  // 母数となる全月で1件も明細がない型は、0円ではなく算出不可とする
  const income = candidates.some((entry) => entry.hasIncome)
    ? candidates.reduce((sum, entry) => sum.plus(entry.income), new Prisma.Decimal(0)).div(count)
    : null;
  const expense = candidates.some((entry) => entry.hasExpense)
    ? candidates.reduce((sum, entry) => sum.plus(entry.expense), new Prisma.Decimal(0)).div(count)
    : null;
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
    income: actual.hasIncome ? new Prisma.Decimal(actual.income.toString()) : null,
    expense: actual.hasExpense ? new Prisma.Decimal(actual.expense.toString()) : null,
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
      hasIncome: false,
      hasExpense: false,
    };
    const amount = new Prisma.Decimal(transaction.amount.toString());
    if (transaction.type === "INCOME") {
      existing.income = existing.income.plus(amount);
      existing.hasIncome = true;
    } else {
      existing.expense = existing.expense.plus(amount);
      existing.hasExpense = true;
    }
    map.set(key, existing);
  }
  return [...map.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
}

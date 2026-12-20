import { Prisma, TransactionType } from "@prisma/client";

export type VarianceBudgetLine = {
  categoryId: string;
  month: number;
  amount: Prisma.Decimal | string;
};

export type VarianceTransaction = {
  type: TransactionType;
  categoryId: string | null;
  amount: Prisma.Decimal | string;
};

export type CategoryVarianceRow = {
  key: string;
  type: TransactionType;
  categoryId: string | null;
  categoryName: string | null;
  hasBudget: boolean;
  budget: Prisma.Decimal;
  actual: Prisma.Decimal;
  variance: Prisma.Decimal | null;
  achievementRate: number | null;
  favorable: boolean | null;
};

export function fiscalYearForMonth(year: number, month: number, startMonth: number): number {
  return month >= startMonth ? year : year - 1;
}

export function compareBySign(value: Prisma.Decimal): number {
  if (value.isPositive()) {
    return 1;
  }
  if (value.isNegative()) {
    return -1;
  }
  return 0;
}

export function computeCategoryVariance(
  budgetLines: VarianceBudgetLine[],
  transactions: VarianceTransaction[],
  month: number,
  categoryNames: Map<string, { name: string; type: TransactionType }>,
): CategoryVarianceRow[] {
  const budgetByCategory = new Map<string, Prisma.Decimal>();
  const typesByCategory = new Map<string, TransactionType>();
  for (const line of budgetLines) {
    if (line.month !== month) {
      continue;
    }
    const amount = new Prisma.Decimal(line.amount.toString());
    budgetByCategory.set(
      line.categoryId,
      (budgetByCategory.get(line.categoryId) ?? new Prisma.Decimal(0)).plus(amount),
    );
  }

  const actualByKey = new Map<string, { type: TransactionType; total: Prisma.Decimal }>();
  for (const transaction of transactions) {
    const key = `${transaction.type}:${transaction.categoryId ?? "uncategorized"}`;
    const existing = actualByKey.get(key) ?? {
      type: transaction.type,
      total: new Prisma.Decimal(0),
    };
    existing.total = existing.total.plus(transaction.amount.toString());
    actualByKey.set(key, existing);
  }

  const rows = new Map<string, CategoryVarianceRow>();

  for (const [categoryId, budget] of budgetByCategory) {
    const meta = categoryNames.get(categoryId);
    const type = meta?.type ?? "EXPENSE";
    if (meta) {
      typesByCategory.set(categoryId, meta.type);
    }
    rows.set(categoryId, {
      key: categoryId,
      type,
      categoryId,
      categoryName: meta?.name ?? null,
      hasBudget: true,
      budget,
      actual: new Prisma.Decimal(0),
      variance: null,
      achievementRate: null,
      favorable: null,
    });
  }

  for (const [actualKey, actual] of actualByKey) {
    const categoryId = actualKey.endsWith(":uncategorized")
      ? null
      : actualKey.slice(actualKey.indexOf(":") + 1);
    const meta = categoryId ? categoryNames.get(categoryId) : undefined;
    const existing = categoryId ? rows.get(categoryId) : undefined;
    if (existing && existing.type === actual.type) {
      existing.actual = existing.actual.plus(actual.total);
    } else {
      rows.set(actualKey, {
        key: actualKey,
        type: actual.type,
        categoryId,
        categoryName: meta?.name ?? null,
        hasBudget: false,
        budget: new Prisma.Decimal(0),
        actual: actual.total,
        variance: null,
        achievementRate: null,
        favorable: null,
      });
    }
  }

  for (const row of rows.values()) {
    if (!row.hasBudget) {
      continue;
    }
    row.variance = row.actual.minus(row.budget);
    if (!row.budget.isZero()) {
      row.achievementRate = row.actual.div(row.budget).toNumber();
    }
    if (!row.variance.isZero()) {
      const positive = row.variance.isPositive();
      row.favorable = row.type === "INCOME" ? positive : !positive;
    }
  }

  return [...rows.values()].sort((left, right) => {
    if (left.type !== right.type) {
      return left.type === "INCOME" ? -1 : 1;
    }
    const amountOrder = right.actual.plus(right.budget).comparedTo(left.actual.plus(left.budget));
    if (amountOrder !== 0) {
      return amountOrder;
    }
    const leftName = left.categoryName ?? "";
    const rightName = right.categoryName ?? "";
    if (leftName === rightName) {
      return 0;
    }
    return leftName < rightName ? -1 : 1;
  });
}

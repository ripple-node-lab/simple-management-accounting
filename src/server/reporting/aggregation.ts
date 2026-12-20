import { Prisma, TransactionType } from "@prisma/client";

export type AggregatableTransaction = {
  type: TransactionType;
  occurredOn: Date;
  amount: Prisma.Decimal | string;
  categoryId: string | null;
  category?: { name: string } | null;
  departmentId?: string | null;
  department?: { name: string } | null;
  projectId?: string | null;
  project?: { name: string } | null;
};

export type ManagementUnitAggregate = {
  key: string;
  unitId: string | null;
  unitName: string | null;
  income: Prisma.Decimal;
  expense: Prisma.Decimal;
  balance: Prisma.Decimal;
  transactionCount: number;
};

export type ManagementUnitTransaction = {
  type: TransactionType;
  amount: Prisma.Decimal | string;
  departmentId?: string | null;
  department?: { name: string } | null;
  projectId?: string | null;
  project?: { name: string } | null;
};

export function aggregateByManagementUnit(
  transactions: ManagementUnitTransaction[],
  dimension: "department" | "project",
): ManagementUnitAggregate[] {
  const idField = dimension === "department" ? "departmentId" : "projectId";
  const nameField = dimension === "department" ? "department" : "project";
  const map = new Map<string, ManagementUnitAggregate>();

  for (const transaction of transactions) {
    const unitId = transaction[idField] ?? null;
    const key = unitId ?? "unassigned";
    const existing = map.get(key) ?? {
      key,
      unitId,
      unitName: transaction[nameField]?.name ?? null,
      income: new Prisma.Decimal(0),
      expense: new Prisma.Decimal(0),
      balance: new Prisma.Decimal(0),
      transactionCount: 0,
    };
    const amount = new Prisma.Decimal(transaction.amount.toString());
    if (transaction.type === "INCOME") {
      existing.income = existing.income.plus(amount);
    } else {
      existing.expense = existing.expense.plus(amount);
    }
    existing.balance = existing.income.minus(existing.expense);
    existing.transactionCount += 1;
    map.set(key, existing);
  }

  return [...map.values()].sort((left, right) => {
    if (left.unitId === null && right.unitId !== null) {
      return 1;
    }
    if (left.unitId !== null && right.unitId === null) {
      return -1;
    }
    const amountOrder = right.expense.plus(right.income).comparedTo(left.expense.plus(left.income));
    if (amountOrder !== 0) {
      return amountOrder;
    }
    const leftName = left.unitName ?? "";
    const rightName = right.unitName ?? "";
    if (leftName === rightName) {
      return 0;
    }
    return leftName < rightName ? -1 : 1;
  });
}

export type AllocationFragment = {
  transactionId: string;
  departmentId: string | null;
  projectId: string | null;
  amount: Prisma.Decimal | string;
};

export type AttributableTransaction = {
  type: TransactionType;
  amount: Prisma.Decimal | string;
  departmentId: string | null;
  projectId: string | null;
};

// 配賦行がある明細は配賦額ごとに部門・プロジェクトへ按分し、
// 配賦されなかった残額は未割当（null）として返す。配賦行がない明細は直接指定をそのまま使う。
export function expandAllocations(
  transactions: (AttributableTransaction & { id: string })[],
  allocationsByTransaction: Map<string, AllocationFragment[]>,
): AttributableTransaction[] {
  const expanded: AttributableTransaction[] = [];
  for (const transaction of transactions) {
    const allocations = allocationsByTransaction.get(transaction.id) ?? [];
    if (allocations.length === 0) {
      expanded.push({
        type: transaction.type,
        amount: transaction.amount,
        departmentId: transaction.departmentId,
        projectId: transaction.projectId,
      });
      continue;
    }
    let allocatedTotal = new Prisma.Decimal(0);
    for (const allocation of allocations) {
      const amount = new Prisma.Decimal(allocation.amount.toString());
      allocatedTotal = allocatedTotal.plus(amount);
      expanded.push({
        type: transaction.type,
        amount,
        departmentId: allocation.departmentId,
        projectId: allocation.projectId,
      });
    }
    const remainder = new Prisma.Decimal(transaction.amount.toString()).minus(allocatedTotal);
    if (remainder.isPositive() && !remainder.isZero()) {
      expanded.push({
        type: transaction.type,
        amount: remainder,
        departmentId: null,
        projectId: null,
      });
    }
  }
  return expanded;
}

export type MonthlyAggregate = {
  month: string;
  income: Prisma.Decimal;
  expense: Prisma.Decimal;
  balance: Prisma.Decimal;
  transactionCount: number;
};

export type CategoryAggregate = {
  key: string;
  type: TransactionType;
  categoryId: string | null;
  categoryName: string | null;
  total: Prisma.Decimal;
  ratio: number | null;
  transactionCount: number;
};

export type DashboardAggregation = {
  selectedMonth: string;
  currentMonth: MonthlyAggregate;
  previousMonth: MonthlyAggregate;
  previousYearMonth: MonthlyAggregate;
  trendMonths: MonthlyAggregate[];
  allMonths: MonthlyAggregate[];
  categories: CategoryAggregate[];
  unclassifiedIncome: Prisma.Decimal;
  unclassifiedExpense: Prisma.Decimal;
  unclassifiedTransactionCount: number;
};

export function parseMonthInput(value: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(value.trim());
  if (!match) {
    throw new Error("month must use YYYY-MM format");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error("month must be between 01 and 12");
  }
  return { year, month };
}

export function monthStartUtc(year: number, month: number): Date {
  return new Date(Date.UTC(year, month - 1, 1));
}

export function addMonthsUtc(date: Date, months: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
}

export function monthKeyUtc(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function emptyMonth(month: string): MonthlyAggregate {
  return {
    month,
    income: new Prisma.Decimal(0),
    expense: new Prisma.Decimal(0),
    balance: new Prisma.Decimal(0),
    transactionCount: 0,
  };
}

export function aggregateDashboard(
  transactions: AggregatableTransaction[],
  selectedMonth: string,
): DashboardAggregation {
  const { year, month } = parseMonthInput(selectedMonth);
  const selectedStart = monthStartUtc(year, month);
  const firstTrendStart = addMonthsUtc(selectedStart, -12);
  const months: MonthlyAggregate[] = [];
  const monthMap = new Map<string, MonthlyAggregate>();
  for (let offset = 0; offset <= 12; offset += 1) {
    const key = monthKeyUtc(addMonthsUtc(firstTrendStart, offset));
    const aggregate = emptyMonth(key);
    months.push(aggregate);
    monthMap.set(key, aggregate);
  }

  const categoryMap = new Map<string, CategoryAggregate>();
  let unclassifiedIncome = new Prisma.Decimal(0);
  let unclassifiedExpense = new Prisma.Decimal(0);
  let unclassifiedTransactionCount = 0;

  for (const transaction of transactions) {
    const key = monthKeyUtc(transaction.occurredOn);
    const monthly = monthMap.get(key);
    if (!monthly) {
      continue;
    }
    const amount = new Prisma.Decimal(transaction.amount.toString());
    if (transaction.type === "INCOME") {
      monthly.income = monthly.income.plus(amount);
    } else {
      monthly.expense = monthly.expense.plus(amount);
    }
    monthly.balance = monthly.income.minus(monthly.expense);
    monthly.transactionCount += 1;

    if (key !== selectedMonth) {
      continue;
    }

    const categoryKey = `${transaction.type}:${transaction.categoryId ?? "uncategorized"}`;
    const existing = categoryMap.get(categoryKey) ?? {
      key: categoryKey,
      type: transaction.type,
      categoryId: transaction.categoryId,
      categoryName: transaction.category?.name ?? null,
      total: new Prisma.Decimal(0),
      ratio: null,
      transactionCount: 0,
    };
    existing.total = existing.total.plus(amount);
    existing.transactionCount += 1;
    categoryMap.set(categoryKey, existing);

    if (!transaction.categoryId) {
      unclassifiedTransactionCount += 1;
      if (transaction.type === "INCOME") {
        unclassifiedIncome = unclassifiedIncome.plus(amount);
      } else {
        unclassifiedExpense = unclassifiedExpense.plus(amount);
      }
    }
  }

  const currentMonth = monthMap.get(selectedMonth) ?? emptyMonth(selectedMonth);
  const incomeDenominator = currentMonth.income;
  const expenseDenominator = currentMonth.expense;
  const categories = [...categoryMap.values()]
    .map((category) => {
      const denominator = category.type === "INCOME" ? incomeDenominator : expenseDenominator;
      return {
        ...category,
        ratio: denominator.isZero() ? null : category.total.div(denominator).toNumber(),
      };
    })
    .sort((left, right) => {
      if (left.type !== right.type) {
        return left.type === "INCOME" ? -1 : 1;
      }
      const amountOrder = right.total.comparedTo(left.total);
      if (amountOrder !== 0) {
        return amountOrder;
      }
      const leftName = left.categoryName ?? "";
      const rightName = right.categoryName ?? "";
      if (leftName === rightName) {
        return 0;
      }
      return leftName < rightName ? -1 : 1;
    })
    .map((category) => category);

  const allMonths = months;
  return {
    selectedMonth,
    currentMonth,
    previousMonth:
      allMonths[allMonths.length - 2] ?? emptyMonth(monthKeyUtc(addMonthsUtc(selectedStart, -1))),
    previousYearMonth: allMonths[0] ?? emptyMonth(monthKeyUtc(firstTrendStart)),
    trendMonths: allMonths.slice(1),
    allMonths,
    categories,
    unclassifiedIncome,
    unclassifiedExpense,
    unclassifiedTransactionCount,
  };
}

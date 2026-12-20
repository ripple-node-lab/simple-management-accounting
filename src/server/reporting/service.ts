import { Prisma } from "@prisma/client";
import { requireOrganizationAccess } from "@/server/rbac";
import { prisma } from "@/server/db/prisma";
import {
  addMonthsUtc,
  aggregateByManagementUnit,
  expandAllocations,
  aggregateDashboard,
  monthKeyUtc,
  monthStartUtc,
  parseMonthInput,
  type DashboardAggregation,
  type ManagementUnitAggregate,
} from "./aggregation";

export type DashboardReport = {
  aggregation: DashboardAggregation;
  departments: ManagementUnitAggregate[];
  projects: ManagementUnitAggregate[];
};

export async function getDashboardAggregation(
  userId: string,
  organizationId: string,
  selectedMonth: string,
): Promise<DashboardReport> {
  await requireOrganizationAccess(userId, organizationId, "VIEWER");
  const { year, month } = parseMonthInput(selectedMonth);
  const selectedStart = monthStartUtc(year, month);
  const rangeStart = addMonthsUtc(selectedStart, -12);
  const rangeEnd = addMonthsUtc(selectedStart, 1);
  const transactions = await prisma.transaction.findMany({
    where: {
      organizationId,
      occurredOn: {
        gte: rangeStart,
        lt: rangeEnd,
      },
    },
    select: {
      id: true,
      type: true,
      occurredOn: true,
      amount: true,
      categoryId: true,
      category: { select: { name: true } },
      departmentId: true,
      department: { select: { name: true } },
      projectId: true,
      project: { select: { name: true } },
    },
  });
  const allocations = await prisma.transactionAllocation.findMany({
    where: {
      organizationId,
      transactionId: { in: transactions.map((transaction) => transaction.id) },
    },
    include: { department: { select: { name: true } }, project: { select: { name: true } } },
  });
  const allocationsByTransaction = new Map<string, typeof allocations>();
  for (const allocation of allocations) {
    const list = allocationsByTransaction.get(allocation.transactionId) ?? [];
    list.push(allocation);
    allocationsByTransaction.set(allocation.transactionId, list);
  }

  const selectedMonthTransactions = transactions.filter(
    (transaction) => monthKeyUtc(transaction.occurredOn) === selectedMonth,
  );

  // 部門・プロジェクト別集計は配賦行で按分する。未配賦の残額は未割当に含まれる。
  const attributions = expandAllocations(
    selectedMonthTransactions.map((transaction) => ({
      id: transaction.id,
      type: transaction.type,
      amount: transaction.amount,
      departmentId: transaction.departmentId,
      projectId: transaction.projectId,
    })),
    allocationsByTransaction,
  );
  // 名称解決: 配賦行の部門/プロジェクト名を使う
  const departmentNames = new Map<string, string | null>();
  const projectNames = new Map<string, string | null>();
  for (const allocation of allocations) {
    if (allocation.departmentId) {
      departmentNames.set(allocation.departmentId, allocation.department?.name ?? null);
    }
    if (allocation.projectId) {
      projectNames.set(allocation.projectId, allocation.project?.name ?? null);
    }
  }
  for (const transaction of selectedMonthTransactions) {
    if (transaction.departmentId) {
      departmentNames.set(transaction.departmentId, transaction.department?.name ?? null);
    }
    if (transaction.projectId) {
      projectNames.set(transaction.projectId, transaction.project?.name ?? null);
    }
  }
  const withNames = attributions.map((fragment) => ({
    type: fragment.type,
    amount: fragment.amount,
    departmentId: fragment.departmentId,
    department: fragment.departmentId
      ? { name: departmentNames.get(fragment.departmentId) ?? "" }
      : null,
    projectId: fragment.projectId,
    project: fragment.projectId ? { name: projectNames.get(fragment.projectId) ?? "" } : null,
  }));

  return {
    aggregation: aggregateDashboard(transactions, selectedMonth),
    departments: aggregateByManagementUnit(withNames, "department"),
    projects: aggregateByManagementUnit(withNames, "project"),
  };
}

export type ProfitabilityReport = {
  month: string;
  dimension: "department" | "project";
  rows: ManagementUnitAggregate[];
  totalIncome: Prisma.Decimal;
  totalExpense: Prisma.Decimal;
  totalBalance: Prisma.Decimal;
  unassigned: ManagementUnitAggregate | null;
  hasAllocations: boolean;
  transactionCount: number;
};

// 部門・プロジェクト別の簡易採算。入出金ベースの確定実績であり、会計上の利益ではない。
export async function getProfitabilityReport(
  userId: string,
  organizationId: string,
  selectedMonth: string,
  dimension: "department" | "project",
): Promise<ProfitabilityReport> {
  await requireOrganizationAccess(userId, organizationId, "VIEWER");
  const { year, month } = parseMonthInput(selectedMonth);
  const monthStart = monthStartUtc(year, month);
  const monthEnd = addMonthsUtc(monthStart, 1);
  const transactions = await prisma.transaction.findMany({
    where: {
      organizationId,
      occurredOn: { gte: monthStart, lt: monthEnd },
    },
    select: {
      id: true,
      type: true,
      amount: true,
      departmentId: true,
      department: { select: { name: true } },
      projectId: true,
      project: { select: { name: true } },
    },
  });
  const allocations = await prisma.transactionAllocation.findMany({
    where: {
      organizationId,
      transactionId: { in: transactions.map((transaction) => transaction.id) },
    },
    include: { department: { select: { name: true } }, project: { select: { name: true } } },
  });
  const allocationsByTransaction = new Map<string, typeof allocations>();
  for (const allocation of allocations) {
    const list = allocationsByTransaction.get(allocation.transactionId) ?? [];
    list.push(allocation);
    allocationsByTransaction.set(allocation.transactionId, list);
  }

  const attributions = expandAllocations(
    transactions.map((transaction) => ({
      id: transaction.id,
      type: transaction.type,
      amount: transaction.amount,
      departmentId: transaction.departmentId,
      projectId: transaction.projectId,
    })),
    allocationsByTransaction,
  );
  const departmentNames = new Map<string, string | null>();
  const projectNames = new Map<string, string | null>();
  for (const allocation of allocations) {
    if (allocation.departmentId) {
      departmentNames.set(allocation.departmentId, allocation.department?.name ?? null);
    }
    if (allocation.projectId) {
      projectNames.set(allocation.projectId, allocation.project?.name ?? null);
    }
  }
  for (const transaction of transactions) {
    if (transaction.departmentId) {
      departmentNames.set(transaction.departmentId, transaction.department?.name ?? null);
    }
    if (transaction.projectId) {
      projectNames.set(transaction.projectId, transaction.project?.name ?? null);
    }
  }
  const withNames = attributions.map((fragment) => ({
    type: fragment.type,
    amount: fragment.amount,
    departmentId: fragment.departmentId,
    department: fragment.departmentId
      ? { name: departmentNames.get(fragment.departmentId) ?? "" }
      : null,
    projectId: fragment.projectId,
    project: fragment.projectId ? { name: projectNames.get(fragment.projectId) ?? "" } : null,
  }));

  const rows = aggregateByManagementUnit(withNames, dimension);
  const unassigned = rows.find((row) => row.unitId === null) ?? null;
  const totalIncome = rows.reduce((sum, row) => sum.plus(row.income), new Prisma.Decimal(0));
  const totalExpense = rows.reduce((sum, row) => sum.plus(row.expense), new Prisma.Decimal(0));

  return {
    month: selectedMonth,
    dimension,
    rows,
    totalIncome,
    totalExpense,
    totalBalance: totalIncome.minus(totalExpense),
    unassigned,
    hasAllocations: allocations.length > 0,
    transactionCount: transactions.length,
  };
}

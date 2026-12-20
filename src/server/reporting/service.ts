import { requireOrganizationAccess } from "@/server/rbac";
import { prisma } from "@/server/db/prisma";
import {
  addMonthsUtc,
  aggregateByManagementUnit,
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

  const selectedMonthTransactions = transactions.filter(
    (transaction) => monthKeyUtc(transaction.occurredOn) === selectedMonth,
  );

  return {
    aggregation: aggregateDashboard(transactions, selectedMonth),
    departments: aggregateByManagementUnit(selectedMonthTransactions, "department"),
    projects: aggregateByManagementUnit(selectedMonthTransactions, "project"),
  };
}

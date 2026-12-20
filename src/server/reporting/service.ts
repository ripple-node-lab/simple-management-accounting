import { requireOrganizationAccess } from "@/server/rbac";
import { prisma } from "@/server/db/prisma";
import {
  addMonthsUtc,
  aggregateDashboard,
  monthStartUtc,
  parseMonthInput,
  type DashboardAggregation,
} from "./aggregation";

export async function getDashboardAggregation(
  userId: string,
  organizationId: string,
  selectedMonth: string,
): Promise<DashboardAggregation> {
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
    },
  });

  return aggregateDashboard(transactions, selectedMonth);
}

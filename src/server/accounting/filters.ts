import type { Prisma } from "@prisma/client";
import { parseOccurredOnInput } from "./validation";

export type TransactionFilters = {
  q?: string;
  type?: string;
  categoryId?: string;
  departmentId?: string;
  projectId?: string;
  from?: string;
  to?: string;
};

function parseDateBoundary(value: string | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  try {
    return parseOccurredOnInput(value);
  } catch {
    return null;
  }
}

export function buildTransactionWhere(
  organizationId: string,
  filters: TransactionFilters,
): Prisma.TransactionWhereInput {
  const where: Prisma.TransactionWhereInput = { organizationId };
  const q = filters.q?.trim();
  if (q) {
    where.description = { contains: q, mode: "insensitive" };
  }
  if (filters.type === "INCOME" || filters.type === "EXPENSE") {
    where.type = filters.type;
  }
  if (filters.categoryId === "uncategorized") {
    where.categoryId = null;
  } else if (filters.categoryId) {
    where.categoryId = filters.categoryId;
  }
  // 部門・プロジェクトの絞り込みは直接指定に加えて配賦行のある明細も含める。
  // 配賦集計のドリルダウンで按分元の明細が抜けないようにするため。
  const unitConditions: Prisma.TransactionWhereInput[] = [];
  if (filters.departmentId === "unassigned") {
    where.departmentId = null;
    unitConditions.push({ NOT: { allocations: { some: { departmentId: { not: null } } } } });
  } else if (filters.departmentId) {
    unitConditions.push({
      OR: [
        { departmentId: filters.departmentId },
        { allocations: { some: { departmentId: filters.departmentId } } },
      ],
    });
  }
  if (filters.projectId === "unassigned") {
    where.projectId = null;
    unitConditions.push({ NOT: { allocations: { some: { projectId: { not: null } } } } });
  } else if (filters.projectId) {
    unitConditions.push({
      OR: [
        { projectId: filters.projectId },
        { allocations: { some: { projectId: filters.projectId } } },
      ],
    });
  }
  if (unitConditions.length > 0) {
    where.AND = unitConditions;
  }

  const from = parseDateBoundary(filters.from);
  const to = parseDateBoundary(filters.to);
  if (from || to) {
    where.occurredOn = {
      ...(from ? { gte: from } : {}),
      ...(to ? { lte: to } : {}),
    };
  }

  return where;
}

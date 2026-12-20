import type { Prisma } from "@prisma/client";
import { parseOccurredOnInput } from "./validation";

export type TransactionFilters = {
  q?: string;
  type?: string;
  categoryId?: string;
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

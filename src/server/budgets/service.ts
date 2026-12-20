import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { Budget, BudgetKind } from "@prisma/client";
import { recordAuditEvent } from "@/server/audit";
import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";
import { computeCategoryVariance, fiscalYearForMonth } from "@/server/budgets/variance";
import {
  BudgetInputError,
  normalizeBudgetLineInput,
  normalizeBudgetVersionInput,
  type BudgetLineInput,
  type BudgetVersionInput,
} from "@/server/budgets/validation";

function inputError(code: string, message: string): never {
  throw new BudgetInputError(code, message);
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

const kindLabels: Record<BudgetKind, string> = {
  INITIAL: "当初予算",
  REVISED: "修正予算",
};

function budgetSnapshot(budget: Budget): Prisma.InputJsonValue {
  return {
    fiscalYear: budget.fiscalYear,
    name: budget.name,
    kind: budget.kind,
    kindLabel: kindLabels[budget.kind],
  };
}

export async function createBudgetVersion(
  userId: string,
  organizationId: string,
  input: BudgetVersionInput,
): Promise<Budget> {
  await requireOrganizationAccess(userId, organizationId, "ADMIN");
  const normalized = normalizeBudgetVersionInput(input);

  try {
    return await prisma.$transaction(async (tx) => {
      let copyLines:
        | {
            categoryId: string;
            month: number;
            amount: Prisma.Decimal;
            departmentId: string | null;
            projectId: string | null;
          }[]
        | null = null;
      if (normalized.copyFromBudgetId) {
        const source = await tx.budget.findFirst({
          where: { id: normalized.copyFromBudgetId, organizationId },
          include: { lines: true },
        });
        if (!source) {
          inputError("BUDGET_NOT_FOUND", "コピー元の予算版が見つかりません。");
        }
        if (source.fiscalYear !== normalized.fiscalYear) {
          inputError("FISCAL_YEAR_MISMATCH", "コピー元と同じ年度の予算版のみコピーできます。");
        }
        copyLines = source.lines.map((line) => ({
          categoryId: line.categoryId,
          month: line.month,
          amount: line.amount,
          departmentId: line.departmentId,
          projectId: line.projectId,
        }));
      }

      const budget = await tx.budget.create({
        data: {
          organizationId,
          fiscalYear: normalized.fiscalYear,
          name: normalized.name,
          kind: normalized.kind,
          createdById: userId,
        },
      });

      if (copyLines?.length) {
        await tx.budgetLine.createMany({
          data: copyLines.map((line) => ({
            budgetId: budget.id,
            categoryId: line.categoryId,
            month: line.month,
            amount: line.amount,
            departmentId: line.departmentId,
            projectId: line.projectId,
          })),
        });
      }

      await recordAuditEvent(
        {
          organizationId,
          actorUserId: userId,
          action: "budget.created",
          entityType: "budget",
          entityId: budget.id,
          metadata: {
            after: budgetSnapshot(budget),
            copiedFromBudgetId: normalized.copyFromBudgetId,
            copiedLineCount: copyLines?.length ?? 0,
          },
        },
        tx,
      );

      return budget;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      inputError(
        "DUPLICATE_BUDGET",
        "同じ年度に同名の予算版があります。別の名前を使用してください。",
      );
    }
    throw error;
  }
}

export type SavedBudgetLine = {
  key: string;
  categoryId: string;
  month: number;
  departmentId: string | null;
  projectId: string | null;
  amount: string;
};

function lineKey(line: {
  categoryId: string;
  month: number;
  departmentId: string | null;
  projectId: string | null;
}): string {
  return `${line.categoryId}:${line.month}:${line.departmentId ?? ""}:${line.projectId ?? ""}`;
}

export function budgetLinesVersionToken(
  lines: { id: string; amount: Prisma.Decimal; updatedAt: Date }[],
): string {
  const serialized = lines
    .map((line) => `${line.id}:${line.amount.toString()}:${line.updatedAt.getTime()}`)
    .sort()
    .join("\n");

  return createHash("sha256").update(serialized).digest("hex").slice(0, 24);
}

export async function saveBudgetLines(
  userId: string,
  organizationId: string,
  budgetId: string,
  inputs: BudgetLineInput[],
  expectedVersion?: string,
): Promise<{ savedCount: number }> {
  await requireOrganizationAccess(userId, organizationId, "ADMIN");
  const normalized = inputs.map((input) => normalizeBudgetLineInput(input));

  return prisma.$transaction(async (tx) => {
    const budget = await tx.budget.findFirst({
      where: { id: budgetId, organizationId },
    });
    if (!budget) {
      inputError("BUDGET_NOT_FOUND", "予算版が見つかりません。");
    }

    const seenKeys = new Set<string>();
    for (const line of normalized) {
      const key = lineKey(line);
      if (seenKeys.has(key)) {
        inputError("DUPLICATE_LINE", "同じ分類・月・部門・プロジェクトの予算行が重複しています。");
      }
      seenKeys.add(key);
    }

    const categoryIds = [...new Set(normalized.map((line) => line.categoryId))];
    const categories = await tx.category.findMany({
      where: { id: { in: categoryIds }, organizationId },
    });
    if (categories.length !== categoryIds.length) {
      inputError("CATEGORY_NOT_FOUND", "選択された分類が見つかりません。");
    }

    for (const departmentId of [
      ...new Set(normalized.map((line) => line.departmentId).filter(Boolean)),
    ]) {
      const department = await tx.department.findFirst({
        where: { id: departmentId as string, organizationId },
      });
      if (!department) {
        inputError("DEPARTMENT_NOT_FOUND", "選択された部門が見つかりません。");
      }
    }
    for (const projectId of [
      ...new Set(normalized.map((line) => line.projectId).filter(Boolean)),
    ]) {
      const project = await tx.project.findFirst({
        where: { id: projectId as string, organizationId },
      });
      if (!project) {
        inputError("PROJECT_NOT_FOUND", "選択されたプロジェクトが見つかりません。");
      }
    }

    const existingLines = await tx.budgetLine.findMany({ where: { budgetId: budget.id } });
    if (expectedVersion !== undefined) {
      const currentVersion = budgetLinesVersionToken(existingLines);
      if (currentVersion !== expectedVersion) {
        inputError(
          "CONCURRENT_MODIFICATION",
          "この予算は他の画面で更新されました。最新の状態を読み込み直してください。",
        );
      }
    }
    const existingByKey = new Map(existingLines.map((line) => [lineKey(line), line]));

    const before: SavedBudgetLine[] = [];
    const after: SavedBudgetLine[] = [];
    let savedCount = 0;

    for (const line of normalized) {
      const key = lineKey(line);
      const existing = existingByKey.get(key);
      if (line.amount.isZero()) {
        if (existing) {
          await tx.budgetLine.delete({ where: { id: existing.id } });
          before.push({ key, ...line, amount: existing.amount.toString() });
          savedCount += 1;
        }
        continue;
      }

      if (existing) {
        if (!existing.amount.equals(line.amount)) {
          await tx.budgetLine.update({
            where: { id: existing.id },
            data: { amount: line.amount },
          });
          before.push({ key, ...line, amount: existing.amount.toString() });
          after.push({ key, ...line, amount: line.amount.toString() });
          savedCount += 1;
        }
      } else {
        await tx.budgetLine.create({
          data: {
            budgetId: budget.id,
            categoryId: line.categoryId,
            month: line.month,
            amount: line.amount,
            departmentId: line.departmentId,
            projectId: line.projectId,
          },
        });
        after.push({ key, ...line, amount: line.amount.toString() });
        savedCount += 1;
      }
    }

    if (savedCount > 0) {
      await recordAuditEvent(
        {
          organizationId,
          actorUserId: userId,
          action: "budget.lines_updated",
          entityType: "budget",
          entityId: budget.id,
          metadata: {
            budgetName: budget.name,
            fiscalYear: budget.fiscalYear,
            changedCount: savedCount,
            before: before.slice(0, 100),
            after: after.slice(0, 100),
          },
        },
        tx,
      );
    }

    return { savedCount };
  });
}

export type BudgetVarianceReport = {
  hasTransactions: boolean;
  budget: {
    id: string;
    name: string;
    kind: BudgetKind;
    fiscalYear: number;
  } | null;
  rows: import("@/server/budgets/variance").CategoryVarianceRow[];
  availableBudgets: {
    id: string;
    name: string;
    kind: BudgetKind;
    fiscalYear: number;
  }[];
  month: number;
  fiscalYear: number;
};

export async function getBudgetVariance(
  userId: string,
  organizationId: string,
  year: number,
  month: number,
  budgetId?: string | null,
): Promise<BudgetVarianceReport> {
  await requireOrganizationAccess(userId, organizationId, "VIEWER");
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { fiscalYearStartMonth: true },
  });
  const fiscalYear = fiscalYearForMonth(year, month, organization.fiscalYearStartMonth);
  const availableBudgets = await prisma.budget.findMany({
    where: { organizationId, fiscalYear },
    select: { id: true, name: true, kind: true, fiscalYear: true },
    orderBy: [{ kind: "desc" }, { createdAt: "desc" }],
  });

  let budget = null;
  if (budgetId) {
    budget = availableBudgets.find((candidate) => candidate.id === budgetId) ?? null;
  }
  if (!budget) {
    budget =
      availableBudgets.find((candidate) => candidate.kind === "REVISED") ??
      availableBudgets[0] ??
      null;
  }

  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 1));
  const transactions = await prisma.transaction.findMany({
    where: {
      organizationId,
      occurredOn: { gte: monthStart, lt: monthEnd },
    },
    select: { type: true, categoryId: true, amount: true },
  });
  const categories = await prisma.category.findMany({
    where: { organizationId },
    select: { id: true, name: true, type: true },
  });
  const categoryNames = new Map(
    categories.map((category) => [category.id, { name: category.name, type: category.type }]),
  );

  // 対象月に明細が1件もない場合は欠損月であり、実績を0円として予実比較しない
  const hasTransactions = transactions.length > 0;
  let rows: import("@/server/budgets/variance").CategoryVarianceRow[] = [];
  if (budget && hasTransactions) {
    const lines = await prisma.budgetLine.findMany({
      where: { budgetId: budget.id, departmentId: null, projectId: null },
      select: { categoryId: true, month: true, amount: true },
    });
    rows = computeCategoryVariance(lines, transactions, month, categoryNames);
  } else if (hasTransactions) {
    rows = computeCategoryVariance([], transactions, month, categoryNames);
  }

  return {
    budget,
    rows,
    availableBudgets,
    month,
    fiscalYear,
    hasTransactions,
  };
}

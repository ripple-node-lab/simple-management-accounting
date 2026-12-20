import { Prisma, TransactionType } from "@prisma/client";
import type { Category, Transaction } from "@prisma/client";
import { recordAuditEvent } from "@/server/audit";
import { resolveDepartment, resolveProject } from "@/server/management-units/service";
import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";
import {
  AccountingInputError,
  formatDateValue,
  normalizeCategoryInput,
  normalizeTransactionInput,
  type CategoryInput,
  type TransactionInput,
} from "@/server/accounting/validation";

type DbClient = Prisma.TransactionClient;

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function categorySnapshot(category: Category): Prisma.InputJsonValue {
  return {
    name: category.name,
    type: category.type,
    sortOrder: category.sortOrder,
    isActive: category.isActive,
  };
}

function transactionSnapshot(transaction: Transaction): Prisma.InputJsonValue {
  return {
    type: transaction.type,
    occurredOn: formatDateValue(transaction.occurredOn),
    amount: transaction.amount.toString(),
    currency: transaction.currency,
    categoryId: transaction.categoryId,
    departmentId: transaction.departmentId,
    projectId: transaction.projectId,
    description: transaction.description,
  };
}

async function requireOrganizationCurrency(
  client: DbClient,
  organizationId: string,
  currency: string,
): Promise<void> {
  const organization = await client.organization.findUnique({
    where: { id: organizationId },
    select: { defaultCurrency: true },
  });
  if (!organization) {
    inputError("ORGANIZATION_NOT_FOUND", "組織が見つかりません。");
  }
  if (organization.defaultCurrency !== currency) {
    inputError(
      "CURRENCY_MISMATCH",
      `この組織では${organization.defaultCurrency}の明細のみ登録できます。`,
    );
  }
}

async function resolveCategory(
  client: DbClient,
  organizationId: string,
  categoryId: string | null,
  type: TransactionType,
  options: { allowInactive?: boolean } = {},
): Promise<Category | null> {
  if (!categoryId) {
    return null;
  }

  const category = await client.category.findFirst({
    where: { id: categoryId, organizationId },
  });
  if (!category) {
    inputError("CATEGORY_NOT_FOUND", "選択された分類が見つかりません。");
  }
  if (category.type !== type) {
    inputError("CATEGORY_TYPE_MISMATCH", "収支区分と分類の種別が一致しません。");
  }
  if (!category.isActive && !options.allowInactive) {
    inputError("CATEGORY_INACTIVE", "無効化された分類は新しく割り当てられません。");
  }

  return category;
}

export async function createCategory(
  userId: string,
  organizationId: string,
  input: CategoryInput,
): Promise<Category> {
  await requireOrganizationAccess(userId, organizationId, "ADMIN");
  const normalized = normalizeCategoryInput(input);

  try {
    return await prisma.$transaction(async (tx) => {
      const category = await tx.category.create({
        data: {
          organizationId,
          name: normalized.name,
          type: normalized.type,
          sortOrder: normalized.sortOrder,
          isActive: normalized.isActive,
        },
      });

      await recordAuditEvent(
        {
          organizationId,
          actorUserId: userId,
          action: "category.created",
          entityType: "category",
          entityId: category.id,
          metadata: { after: categorySnapshot(category) },
        },
        tx,
      );

      return category;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      inputError("DUPLICATE_CATEGORY", "同じ収支区分に同名の分類があります。");
    }
    throw error;
  }
}

export async function updateCategory(
  userId: string,
  organizationId: string,
  categoryId: string,
  input: CategoryInput,
): Promise<Category> {
  await requireOrganizationAccess(userId, organizationId, "ADMIN");
  const normalized = normalizeCategoryInput(input);

  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.category.findFirst({
        where: { id: categoryId, organizationId },
      });
      if (!existing) {
        inputError("CATEGORY_NOT_FOUND", "分類が見つかりません。");
      }

      const transactionCount = await tx.transaction.count({ where: { categoryId } });
      const budgetLineCount = await tx.budgetLine.count({ where: { categoryId } });
      if ((transactionCount > 0 || budgetLineCount > 0) && normalized.type !== existing.type) {
        inputError(
          "CATEGORY_TYPE_LOCKED",
          transactionCount > 0
            ? "この分類を使う明細があるため、収支区分は変更できません。"
            : "この分類に登録済みの予算があるため、収支区分は変更できません。",
        );
      }

      const category = await tx.category.update({
        where: { id: existing.id },
        data: {
          name: normalized.name,
          type: normalized.type,
          sortOrder: normalized.sortOrder,
          isActive: normalized.isActive,
        },
      });
      const action =
        existing.isActive !== category.isActive
          ? category.isActive
            ? "category.activated"
            : "category.deactivated"
          : "category.updated";

      await recordAuditEvent(
        {
          organizationId,
          actorUserId: userId,
          action,
          entityType: "category",
          entityId: category.id,
          metadata: {
            before: categorySnapshot(existing),
            after: categorySnapshot(category),
          },
        },
        tx,
      );

      return category;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      inputError("DUPLICATE_CATEGORY", "同じ収支区分に同名の分類があります。");
    }
    throw error;
  }
}

export async function createTransaction(
  userId: string,
  organizationId: string,
  input: TransactionInput,
): Promise<Transaction> {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  const normalized = normalizeTransactionInput(input);

  return prisma.$transaction(async (tx) => {
    await requireOrganizationCurrency(tx, organizationId, normalized.currency);
    await resolveCategory(tx, organizationId, normalized.categoryId, normalized.type);
    await resolveDepartment(tx, organizationId, normalized.departmentId);
    await resolveProject(tx, organizationId, normalized.projectId);

    const transaction = await tx.transaction.create({
      data: {
        organizationId,
        categoryId: normalized.categoryId,
        departmentId: normalized.departmentId,
        projectId: normalized.projectId,
        type: normalized.type,
        occurredOn: normalized.occurredOn,
        amount: normalized.amount,
        currency: normalized.currency,
        description: normalized.description,
        createdById: userId,
      },
    });

    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "transaction.created",
        entityType: "transaction",
        entityId: transaction.id,
        metadata: { after: transactionSnapshot(transaction) },
      },
      tx,
    );

    return transaction;
  });
}

export async function updateTransaction(
  userId: string,
  organizationId: string,
  transactionId: string,
  input: TransactionInput,
): Promise<Transaction> {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  const normalized = normalizeTransactionInput(input);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.transaction.findFirst({
      where: { id: transactionId, organizationId },
    });
    if (!existing) {
      inputError("TRANSACTION_NOT_FOUND", "明細が見つかりません。");
    }

    await requireOrganizationCurrency(tx, organizationId, normalized.currency);
    await resolveCategory(tx, organizationId, normalized.categoryId, normalized.type, {
      allowInactive: normalized.categoryId === existing.categoryId,
    });
    await resolveDepartment(tx, organizationId, normalized.departmentId, {
      allowInactive: normalized.departmentId === existing.departmentId,
    });
    await resolveProject(tx, organizationId, normalized.projectId, {
      allowInactive: normalized.projectId === existing.projectId,
    });

    const allocationTotal = await tx.transactionAllocation.aggregate({
      where: { transactionId: existing.id },
      _sum: { amount: true },
    });
    const allocatedSum = new Prisma.Decimal(allocationTotal._sum.amount?.toString() ?? "0");
    if (allocatedSum.greaterThan(normalized.amount)) {
      inputError(
        "ALLOCATION_EXCEEDS_AMOUNT",
        "登録済みの配賦額の合計を下回る金額には変更できません。先に配賦を調整してください。",
      );
    }

    const transaction = await tx.transaction.update({
      where: { id: existing.id },
      data: {
        categoryId: normalized.categoryId,
        departmentId: normalized.departmentId,
        projectId: normalized.projectId,
        type: normalized.type,
        occurredOn: normalized.occurredOn,
        amount: normalized.amount,
        currency: normalized.currency,
        description: normalized.description,
      },
    });

    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "transaction.updated",
        entityType: "transaction",
        entityId: transaction.id,
        metadata: {
          before: transactionSnapshot(existing),
          after: transactionSnapshot(transaction),
        },
      },
      tx,
    );

    return transaction;
  });
}

export async function deleteTransaction(
  userId: string,
  organizationId: string,
  transactionId: string,
): Promise<void> {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");

  await prisma.$transaction(async (tx) => {
    const existing = await tx.transaction.findFirst({
      where: { id: transactionId, organizationId },
    });
    if (!existing) {
      inputError("TRANSACTION_NOT_FOUND", "明細が見つかりません。");
    }

    await tx.transaction.delete({ where: { id: existing.id } });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "transaction.deleted",
        entityType: "transaction",
        entityId: existing.id,
        metadata: { before: transactionSnapshot(existing) },
      },
      tx,
    );
  });
}

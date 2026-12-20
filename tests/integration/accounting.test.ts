import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  createCategory,
  createTransaction,
  deleteTransaction,
  updateCategory,
  updateTransaction,
} from "@/server/accounting/service";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let otherOrganizationId = "";
let ownerId = "";
let adminId = "";
let editorId = "";
let viewerId = "";
let expenseCategoryId = "";
let incomeCategoryId = "";
const createdUserIds: string[] = [];

async function createUser(label: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `accounting-${label}-${runId}-${randomUUID()}@example.com`,
      name: `Accounting ${label}`,
    },
  });
  createdUserIds.push(user.id);
  return user.id;
}

async function createMembership(userId: string, role: Role, orgId = organizationId): Promise<void> {
  await prisma.membership.create({
    data: { userId, organizationId: orgId, role },
  });
}

async function setup() {
  if (organizationId) {
    return;
  }

  const [organization, otherOrganization] = await Promise.all([
    prisma.organization.create({ data: { name: `Accounting ${runId}` } }),
    prisma.organization.create({ data: { name: `Accounting Other ${runId}` } }),
  ]);
  organizationId = organization.id;
  otherOrganizationId = otherOrganization.id;

  ownerId = await createUser("owner");
  adminId = await createUser("admin");
  editorId = await createUser("editor");
  viewerId = await createUser("viewer");
  await createMembership(ownerId, "OWNER");
  await createMembership(adminId, "ADMIN");
  await createMembership(editorId, "EDITOR");
  await createMembership(viewerId, "VIEWER");

  const expenseCategory = await createCategory(adminId, organizationId, {
    name: "交通費",
    type: "EXPENSE",
    sortOrder: "10",
  });
  const incomeCategory = await createCategory(adminId, organizationId, {
    name: "売上",
    type: "INCOME",
    sortOrder: "10",
  });
  expenseCategoryId = expenseCategory.id;
  incomeCategoryId = incomeCategory.id;
}

describe("accounting service integration", () => {
  it("creates a transaction with exact decimal amount and an audit event", async () => {
    await setup();

    const transaction = await createTransaction(editorId, organizationId, {
      type: "EXPENSE",
      occurredOn: "2026-12-01",
      amount: "123456789.1234",
      currency: "jpy",
      categoryId: expenseCategoryId,
      description: "固定小数テスト",
    });

    expect(transaction.amount.toString()).toBe("123456789.1234");
    expect(transaction.currency).toBe("JPY");
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        organizationId,
        action: "transaction.created",
        entityType: "transaction",
        entityId: transaction.id,
      },
    });
    expect(audit.actorUserId).toBe(editorId);
    expect(audit.metadata).toMatchObject({
      after: { amount: "123456789.1234", currency: "JPY", categoryId: expenseCategoryId },
    });
  });

  it("creates an uncategorized transaction and preserves it as visible data", async () => {
    await setup();

    const transaction = await createTransaction(editorId, organizationId, {
      type: "EXPENSE",
      occurredOn: "2026-12-02",
      amount: "3200",
      categoryId: "",
      description: "未分類テスト",
    });

    expect(transaction.categoryId).toBeNull();
    const stored = await prisma.transaction.findUniqueOrThrow({ where: { id: transaction.id } });
    expect(stored.categoryId).toBeNull();
  });

  it("rejects transaction creation for viewers and category creation for editors", async () => {
    await setup();

    await expect(
      createTransaction(viewerId, organizationId, {
        type: "EXPENSE",
        occurredOn: "2026-12-01",
        amount: "100",
      }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_ROLE" });
    await expect(
      createCategory(editorId, organizationId, {
        name: "権限テスト",
        type: "EXPENSE",
      }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_ROLE" });
  });

  it("rejects cross-organization category assignment", async () => {
    await setup();
    const otherUser = await createUser("other-owner");
    await createMembership(otherUser, "OWNER", otherOrganizationId);
    const otherCategory = await createCategory(otherUser, otherOrganizationId, {
      name: "別組織分類",
      type: "EXPENSE",
    });

    await expect(
      createTransaction(editorId, organizationId, {
        type: "EXPENSE",
        occurredOn: "2026-12-01",
        amount: "100",
        categoryId: otherCategory.id,
      }),
    ).rejects.toMatchObject({ code: "CATEGORY_NOT_FOUND" });
  });

  it("rejects mismatched, inactive, or invalid transaction input", async () => {
    await setup();

    await expect(
      createTransaction(editorId, organizationId, {
        type: "EXPENSE",
        occurredOn: "2026-12-01",
        amount: "100",
        categoryId: incomeCategoryId,
      }),
    ).rejects.toMatchObject({ code: "CATEGORY_TYPE_MISMATCH" });

    const existingTransaction = await createTransaction(editorId, organizationId, {
      type: "EXPENSE",
      occurredOn: "2026-12-01",
      amount: "100",
      categoryId: expenseCategoryId,
    });
    await updateCategory(adminId, organizationId, expenseCategoryId, {
      name: "交通費",
      type: "EXPENSE",
      sortOrder: "10",
      isActive: false,
    });
    await expect(
      createTransaction(editorId, organizationId, {
        type: "EXPENSE",
        occurredOn: "2026-12-01",
        amount: "100",
        categoryId: expenseCategoryId,
      }),
    ).rejects.toMatchObject({ code: "CATEGORY_INACTIVE" });

    const updatedHistoricalTransaction = await updateTransaction(
      editorId,
      organizationId,
      existingTransaction.id,
      {
        type: "EXPENSE",
        occurredOn: "2026-12-01",
        amount: "100",
        categoryId: expenseCategoryId,
        description: "既存分類のまま摘要だけ修正",
      },
    );
    expect(updatedHistoricalTransaction.categoryId).toBe(expenseCategoryId);
    await deleteTransaction(editorId, organizationId, existingTransaction.id);

    await updateCategory(adminId, organizationId, expenseCategoryId, {
      name: "交通費",
      type: "EXPENSE",
      sortOrder: "10",
      isActive: true,
    });

    await expect(
      createTransaction(editorId, organizationId, {
        type: "EXPENSE",
        occurredOn: "2026-12-01",
        amount: "1.00001",
      }),
    ).rejects.toMatchObject({ code: "INVALID_AMOUNT" });
    await expect(
      createTransaction(editorId, organizationId, {
        type: "EXPENSE",
        occurredOn: "2026-12-01",
        amount: "100",
        currency: "USD",
      }),
    ).rejects.toMatchObject({ code: "CURRENCY_MISMATCH" });
  });

  it("locks the type of a category used by transactions", async () => {
    await setup();
    const transaction = await createTransaction(editorId, organizationId, {
      type: "EXPENSE",
      occurredOn: "2026-12-03",
      amount: "100",
      categoryId: expenseCategoryId,
    });

    await expect(
      updateCategory(adminId, organizationId, expenseCategoryId, {
        name: "交通費",
        type: "INCOME",
        sortOrder: "10",
        isActive: true,
      }),
    ).rejects.toMatchObject({ code: "CATEGORY_TYPE_LOCKED" });
    await deleteTransaction(editorId, organizationId, transaction.id);
  });

  it("updates a transaction with before/after audit metadata", async () => {
    await setup();
    const transaction = await createTransaction(editorId, organizationId, {
      type: "EXPENSE",
      occurredOn: "2026-12-04",
      amount: "1000",
      description: "更新前",
    });

    const updated = await updateTransaction(editorId, organizationId, transaction.id, {
      type: "INCOME",
      occurredOn: "2026-12-05",
      amount: "2000.25",
      categoryId: incomeCategoryId,
      description: "更新後",
    });

    expect(updated.type).toBe("INCOME");
    expect(updated.amount.toString()).toBe("2000.25");
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        organizationId,
        action: "transaction.updated",
        entityId: transaction.id,
      },
    });
    expect(audit.metadata).toMatchObject({
      before: { type: "EXPENSE", amount: "1000" },
      after: { type: "INCOME", amount: "2000.25" },
    });
    await deleteTransaction(editorId, organizationId, transaction.id);
  });

  it("deletes a transaction and stores its snapshot in the audit event", async () => {
    await setup();
    const transaction = await createTransaction(editorId, organizationId, {
      type: "EXPENSE",
      occurredOn: "2026-12-06",
      amount: "777",
      description: "削除対象",
    });

    await deleteTransaction(editorId, organizationId, transaction.id);

    expect(await prisma.transaction.findUnique({ where: { id: transaction.id } })).toBeNull();
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        organizationId,
        action: "transaction.deleted",
        entityId: transaction.id,
      },
    });
    expect(audit.metadata).toMatchObject({
      before: { amount: "777", description: "削除対象" },
    });
  });

  it("keeps category and transaction data invisible to another organization", async () => {
    await setup();
    const transaction = await createTransaction(editorId, organizationId, {
      type: "EXPENSE",
      occurredOn: "2026-12-07",
      amount: "100",
    });
    const otherUser = await createUser("other-editor");
    await createMembership(otherUser, "EDITOR", otherOrganizationId);

    await expect(
      updateTransaction(otherUser, otherOrganizationId, transaction.id, {
        type: "EXPENSE",
        occurredOn: "2026-12-08",
        amount: "200",
      }),
    ).rejects.toMatchObject({ code: "TRANSACTION_NOT_FOUND" });
    await expect(
      deleteTransaction(otherUser, otherOrganizationId, transaction.id),
    ).rejects.toMatchObject({
      code: "TRANSACTION_NOT_FOUND",
    });
    await deleteTransaction(editorId, organizationId, transaction.id);
  });

  it("records category create and deactivate audit events", async () => {
    await setup();
    const category = await createCategory(adminId, organizationId, {
      name: `監査対象${runId.slice(0, 8)}`,
      type: "EXPENSE",
      sortOrder: "99",
    });
    await updateCategory(adminId, organizationId, category.id, {
      name: category.name,
      type: "EXPENSE",
      sortOrder: "99",
      isActive: false,
    });

    const events = await prisma.auditEvent.findMany({
      where: {
        organizationId,
        entityType: "category",
        entityId: category.id,
        action: { in: ["category.created", "category.deactivated"] },
      },
    });
    expect(events.map((event) => event.action).sort()).toEqual([
      "category.created",
      "category.deactivated",
    ]);
    expect(events.every((event) => event.actorUserId === adminId)).toBe(true);
  });

  it("rejects duplicate active category names in the same organization and type", async () => {
    await setup();

    await expect(
      createCategory(adminId, organizationId, {
        name: "交通費",
        type: "EXPENSE",
      }),
    ).rejects.toMatchObject({ code: "DUPLICATE_CATEGORY" });
  });
});

afterAll(async () => {
  if (organizationId || otherOrganizationId) {
    await prisma.organization.deleteMany({
      where: { id: { in: [organizationId, otherOrganizationId].filter(Boolean) } },
    });
  }
  if (createdUserIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
  await prisma.$disconnect();
});

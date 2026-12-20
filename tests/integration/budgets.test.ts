import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createCategory } from "@/server/accounting/service";
import { createBudgetVersion, saveBudgetLines } from "@/server/budgets/service";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let otherOrganizationId = "";
let adminId = "";
let editorId = "";
let expenseCategoryId = "";
const createdUserIds: string[] = [];

async function createUser(label: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `budgets-${label}-${runId}-${randomUUID()}@example.com`,
      name: `Budgets ${label}`,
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
    prisma.organization.create({ data: { name: `Budgets ${runId}` } }),
    prisma.organization.create({ data: { name: `Budgets Other ${runId}` } }),
  ]);
  organizationId = organization.id;
  otherOrganizationId = otherOrganization.id;

  adminId = await createUser("admin");
  editorId = await createUser("editor");
  await createMembership(adminId, "ADMIN");
  await createMembership(editorId, "EDITOR");

  const expenseCategory = await createCategory(adminId, organizationId, {
    name: "交通費",
    type: "EXPENSE",
  });
  expenseCategoryId = expenseCategory.id;
}

describe("budgets integration", () => {
  it("creates initial and revised versions as separate budgets with audit events", async () => {
    await setup();

    const initial = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2026",
      name: "2026年度当初予算",
      kind: "INITIAL",
    });
    const revised = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2026",
      name: "2026年度修正予算",
      kind: "REVISED",
    });

    expect(initial.id).not.toBe(revised.id);
    const events = await prisma.auditEvent.findMany({
      where: { organizationId, entityType: "budget", action: "budget.created" },
    });
    expect(events).toHaveLength(2);
  });

  it("copies lines from a source version in the same fiscal year only", async () => {
    await setup();
    const initial = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2027",
      name: "コピー元",
      kind: "INITIAL",
    });
    await saveBudgetLines(adminId, organizationId, initial.id, [
      { categoryId: expenseCategoryId, month: 4, amount: "10000" },
      { categoryId: expenseCategoryId, month: 5, amount: "12000" },
    ]);

    const revised = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2027",
      name: "コピー先",
      kind: "REVISED",
      copyFromBudgetId: initial.id,
    });
    const copiedLines = await prisma.budgetLine.findMany({ where: { budgetId: revised.id } });
    expect(copiedLines).toHaveLength(2);
    expect(copiedLines.find((line) => line.month === 4)?.amount.toString()).toBe("10000");

    const otherYear = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2028",
      name: "別年度",
      kind: "INITIAL",
    });
    await expect(
      createBudgetVersion(adminId, organizationId, {
        fiscalYear: "2028",
        name: "別年度コピー",
        kind: "REVISED",
        copyFromBudgetId: initial.id,
      }),
    ).rejects.toMatchObject({ code: "FISCAL_YEAR_MISMATCH" });
    expect(otherYear).toBeTruthy();
  });

  it("rejects duplicate version names in the same fiscal year", async () => {
    await setup();
    await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2029",
      name: "重複予算",
      kind: "INITIAL",
    });

    await expect(
      createBudgetVersion(adminId, organizationId, {
        fiscalYear: "2029",
        name: "重複予算",
        kind: "REVISED",
      }),
    ).rejects.toMatchObject({ code: "DUPLICATE_BUDGET" });
  });

  it("rejects budget creation for editor role", async () => {
    await setup();

    await expect(
      createBudgetVersion(editorId, organizationId, {
        fiscalYear: "2026",
        name: "編集者予算",
        kind: "INITIAL",
      }),
    ).rejects.toThrow();
  });

  it("saves lines with exact decimals, updates changed lines, and deletes zeroed lines", async () => {
    await setup();
    const budget = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2030",
      name: "行テスト",
      kind: "INITIAL",
    });

    await saveBudgetLines(adminId, organizationId, budget.id, [
      { categoryId: expenseCategoryId, month: 4, amount: "1000.25" },
    ]);
    let lines = await prisma.budgetLine.findMany({ where: { budgetId: budget.id } });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.amount.toString()).toBe("1000.25");

    await saveBudgetLines(adminId, organizationId, budget.id, [
      { categoryId: expenseCategoryId, month: 4, amount: "2000" },
    ]);
    lines = await prisma.budgetLine.findMany({ where: { budgetId: budget.id } });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.amount.toString()).toBe("2000");

    await saveBudgetLines(adminId, organizationId, budget.id, [
      { categoryId: expenseCategoryId, month: 4, amount: "0" },
    ]);
    lines = await prisma.budgetLine.findMany({ where: { budgetId: budget.id } });
    expect(lines).toHaveLength(0);

    const auditEvents = await prisma.auditEvent.findMany({
      where: { entityType: "budget", entityId: budget.id, action: "budget.lines_updated" },
    });
    expect(auditEvents.length).toBe(3);
  });

  it("rejects duplicate lines for the same cell in one save", async () => {
    await setup();
    const budget = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2031",
      name: "重複行テスト",
      kind: "INITIAL",
    });

    await expect(
      saveBudgetLines(adminId, organizationId, budget.id, [
        { categoryId: expenseCategoryId, month: 4, amount: "100" },
        { categoryId: expenseCategoryId, month: 4, amount: "200" },
      ]),
    ).rejects.toMatchObject({ code: "DUPLICATE_LINE" });
  });

  it("rejects lines for categories of another organization", async () => {
    await setup();
    const otherAdmin = await createUser("xorg-admin");
    await createMembership(otherAdmin, "ADMIN", otherOrganizationId);
    const foreignCategory = await createCategory(otherAdmin, otherOrganizationId, {
      name: "他組織分類",
      type: "EXPENSE",
    });
    const budget = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2032",
      name: "組織分離テスト",
      kind: "INITIAL",
    });

    await expect(
      saveBudgetLines(adminId, organizationId, budget.id, [
        { categoryId: foreignCategory.id, month: 4, amount: "100" },
      ]),
    ).rejects.toMatchObject({ code: "CATEGORY_NOT_FOUND" });
  });

  it("does not write audit events when nothing changed", async () => {
    await setup();
    const budget = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2033",
      name: "無変更テスト",
      kind: "INITIAL",
    });
    await saveBudgetLines(adminId, organizationId, budget.id, [
      { categoryId: expenseCategoryId, month: 4, amount: "500" },
    ]);
    const result = await saveBudgetLines(adminId, organizationId, budget.id, [
      { categoryId: expenseCategoryId, month: 4, amount: "500" },
    ]);

    expect(result.savedCount).toBe(0);
    const auditEvents = await prisma.auditEvent.findMany({
      where: { entityType: "budget", entityId: budget.id, action: "budget.lines_updated" },
    });
    expect(auditEvents).toHaveLength(1);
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

describe("budget concurrency and category lock", () => {
  it("rejects a save with a stale lines version", async () => {
    await setup();
    const budget = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2034",
      name: "競合テスト",
      kind: "INITIAL",
    });
    const { budgetLinesVersionToken } = await import("@/server/budgets/service");

    const before = await prisma.budgetLine.findMany({ where: { budgetId: budget.id } });
    const staleVersion = budgetLinesVersionToken(before);

    await saveBudgetLines(adminId, organizationId, budget.id, [
      { categoryId: expenseCategoryId, month: 4, amount: "100" },
    ]);

    await expect(
      saveBudgetLines(
        adminId,
        organizationId,
        budget.id,
        [{ categoryId: expenseCategoryId, month: 5, amount: "200" }],
        staleVersion,
      ),
    ).rejects.toMatchObject({ code: "CONCURRENT_MODIFICATION" });

    await expect(
      saveBudgetLines(
        adminId,
        organizationId,
        budget.id,
        [{ categoryId: expenseCategoryId, month: 5, amount: "200" }],
        budgetLinesVersionToken(
          await prisma.budgetLine.findMany({ where: { budgetId: budget.id } }),
        ),
      ),
    ).resolves.toMatchObject({ savedCount: 1 });
  });

  it("locks category type change when budget lines exist", async () => {
    await setup();
    const { updateCategory } = await import("@/server/accounting/service");
    const category = await createCategory(adminId, organizationId, {
      name: "予算ロック分類",
      type: "EXPENSE",
    });
    const budget = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2035",
      name: "ロックテスト",
      kind: "INITIAL",
    });
    await saveBudgetLines(adminId, organizationId, budget.id, [
      { categoryId: category.id, month: 4, amount: "100" },
    ]);

    await expect(
      updateCategory(adminId, organizationId, category.id, {
        name: "予算ロック分類",
        type: "INCOME",
      }),
    ).rejects.toMatchObject({ code: "CATEGORY_TYPE_LOCKED" });

    await expect(
      updateCategory(adminId, organizationId, category.id, {
        name: "予算ロック分類改名",
        type: "EXPENSE",
      }),
    ).resolves.toBeTruthy();
  });
});

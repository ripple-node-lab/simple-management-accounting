import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createCategory, createTransaction, updateTransaction } from "@/server/accounting/service";
import { getDashboardAggregation } from "@/server/reporting/service";

const prisma = new PrismaClient();
const runId = randomUUID();
const createdUserIds: string[] = [];

async function createUser(label: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `reporting-${label}-${runId}-${randomUUID()}@example.com`,
      name: `Reporting ${label}`,
    },
  });
  createdUserIds.push(user.id);
  return user.id;
}

async function createMembership(userId: string, role: Role, organizationId: string): Promise<void> {
  await prisma.membership.create({ data: { userId, organizationId, role } });
}

describe("reporting aggregation integration", () => {
  it("aggregates only the selected organization and 13-month window with exact decimals", async () => {
    const organization = await prisma.organization.create({
      data: { name: `Reporting ${runId}` },
    });
    const otherOrganization = await prisma.organization.create({
      data: { name: `Reporting Other ${runId}` },
    });
    const ownerId = await createUser("owner");
    const viewerId = await createUser("viewer");
    const otherOwnerId = await createUser("other-owner");
    await createMembership(ownerId, "OWNER", organization.id);
    await createMembership(viewerId, "VIEWER", organization.id);
    await createMembership(otherOwnerId, "OWNER", otherOrganization.id);

    const incomeCategory = await createCategory(ownerId, organization.id, {
      name: "売上",
      type: "INCOME",
    });
    const expenseCategory = await createCategory(ownerId, organization.id, {
      name: "交通費",
      type: "EXPENSE",
    });
    await createTransaction(ownerId, organization.id, {
      type: "INCOME",
      occurredOn: "2026-12-01",
      amount: "1000.25",
      categoryId: incomeCategory.id,
    });
    await createTransaction(ownerId, organization.id, {
      type: "EXPENSE",
      occurredOn: "2026-12-31",
      amount: "400.10",
      categoryId: expenseCategory.id,
    });
    await createTransaction(ownerId, organization.id, {
      type: "EXPENSE",
      occurredOn: "2026-12-15",
      amount: "100",
      categoryId: "",
    });
    await createTransaction(ownerId, organization.id, {
      type: "INCOME",
      occurredOn: "2026-11-01",
      amount: "500",
      categoryId: incomeCategory.id,
    });
    await createTransaction(ownerId, organization.id, {
      type: "INCOME",
      occurredOn: "2025-12-01",
      amount: "2000",
      categoryId: incomeCategory.id,
    });
    await createTransaction(ownerId, organization.id, {
      type: "INCOME",
      occurredOn: "2025-11-30",
      amount: "9999",
      categoryId: incomeCategory.id,
    });
    await createTransaction(otherOwnerId, otherOrganization.id, {
      type: "INCOME",
      occurredOn: "2026-12-01",
      amount: "8888",
    });

    const { aggregation } = await getDashboardAggregation(viewerId, organization.id, "2026-12");

    expect(aggregation.currentMonth.transactionCount).toBe(3);
    expect(aggregation.currentMonth.income.toString()).toBe("1000.25");
    expect(aggregation.currentMonth.expense.toString()).toBe("500.1");
    expect(aggregation.currentMonth.balance.toString()).toBe("500.15");
    expect(aggregation.previousMonth.income.toString()).toBe("500");
    expect(aggregation.previousYearMonth.income.toString()).toBe("2000");
    expect(aggregation.unclassifiedExpense.toString()).toBe("100");
    expect(aggregation.unclassifiedTransactionCount).toBe(1);
    expect(aggregation.categories.map((category) => category.total.toString()).sort()).toEqual([
      "100",
      "1000.25",
      "400.1",
    ]);
    expect(
      aggregation.categories.find((category) => category.categoryId === incomeCategory.id)?.ratio,
    ).toBe(1);
    expect(aggregation.trendMonths).toHaveLength(12);
    expect(aggregation.trendMonths.some((month) => month.income.toString() === "9999")).toBe(false);
    expect(aggregation.currentMonth.income.toString()).not.toBe("8888");
  });

  it("reflects transaction corrections in subsequent aggregation queries", async () => {
    const organization = await prisma.organization.create({
      data: { name: `Reporting Correction ${runId}` },
    });
    const ownerId = await createUser("correction-owner");
    await createMembership(ownerId, "OWNER", organization.id);
    const transaction = await createTransaction(ownerId, organization.id, {
      type: "EXPENSE",
      occurredOn: "2026-12-10",
      amount: "1000",
      description: "集計反映テスト",
    });

    const { aggregation: before } = await getDashboardAggregation(
      ownerId,
      organization.id,
      "2026-12",
    );
    expect(before.currentMonth.expense.toString()).toBe("1000");

    await updateTransaction(ownerId, organization.id, transaction.id, {
      type: "EXPENSE",
      occurredOn: "2026-12-10",
      amount: "1400.25",
      description: "集計反映テスト",
    });

    const { aggregation: after } = await getDashboardAggregation(
      ownerId,
      organization.id,
      "2026-12",
    );
    expect(after.currentMonth.expense.toString()).toBe("1400.25");
    expect(after.currentMonth.balance.toString()).toBe("-1400.25");
  });

  it("rejects users without organization membership", async () => {
    const organization = await prisma.organization.create({
      data: { name: `Reporting Access ${runId}` },
    });
    const outsiderId = await createUser("outsider");

    await expect(
      getDashboardAggregation(outsiderId, organization.id, "2026-12"),
    ).rejects.toMatchObject({
      code: "NOT_MEMBER",
    });
  });
});

afterAll(async () => {
  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
  await prisma.$disconnect();
});

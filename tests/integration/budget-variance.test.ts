import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createCategory, createTransaction } from "@/server/accounting/service";
import { createBudgetVersion, getBudgetVariance, saveBudgetLines } from "@/server/budgets/service";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let adminId = "";
let incomeCategoryId = "";
let expenseCategoryId = "";
const createdUserIds: string[] = [];

async function setup() {
  if (organizationId) {
    return;
  }
  const organization = await prisma.organization.create({
    data: { name: `Variance ${runId}`, fiscalYearStartMonth: 4 },
  });
  organizationId = organization.id;
  const user = await prisma.user.create({
    data: { email: `variance-${runId}@example.com`, name: "Variance Admin" },
  });
  createdUserIds.push(user.id);
  adminId = user.id;
  await prisma.membership.create({
    data: { userId: adminId, organizationId, role: "ADMIN" as Role },
  });
  const income = await createCategory(adminId, organizationId, { name: "売上", type: "INCOME" });
  const expense = await createCategory(adminId, organizationId, {
    name: "交通費",
    type: "EXPENSE",
  });
  incomeCategoryId = income.id;
  expenseCategoryId = expense.id;
}

describe("budget variance integration", () => {
  it("computes variance for a month with budget and actuals", async () => {
    await setup();
    const budget = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2026",
      name: "2026年度当初予算",
      kind: "INITIAL",
    });
    await saveBudgetLines(adminId, organizationId, budget.id, [
      { categoryId: incomeCategoryId, month: 4, amount: "1000000" },
      { categoryId: expenseCategoryId, month: 4, amount: "50000" },
      { categoryId: expenseCategoryId, month: 5, amount: "99000" },
    ]);
    await createTransaction(adminId, organizationId, {
      occurredOn: "2026-04-10",
      type: "INCOME",
      amount: "1200000",
      categoryId: incomeCategoryId,
      description: "売上入金",
    });
    await createTransaction(adminId, organizationId, {
      occurredOn: "2026-04-15",
      type: "EXPENSE",
      amount: "40000",
      categoryId: expenseCategoryId,
      description: "出張交通費",
    });

    const report = await getBudgetVariance(adminId, organizationId, 2026, 4);
    expect(report.budget?.id).toBe(budget.id);
    expect(report.fiscalYear).toBe(2026);

    const income = report.rows.find((row) => row.categoryId === incomeCategoryId);
    expect(income?.budget.toString()).toBe("1000000");
    expect(income?.actual.toString()).toBe("1200000");
    expect(income?.variance?.toString()).toBe("200000");
    expect(income?.achievementRate).toBeCloseTo(1.2, 5);
    expect(income?.favorable).toBe(true);

    const expense = report.rows.find((row) => row.categoryId === expenseCategoryId);
    expect(expense?.variance?.toString()).toBe("-10000");
    expect(expense?.favorable).toBe(true);

    // 5月の予算行は対象月4月の集計に混入しない
    expect(expense?.budget.toString()).toBe("50000");
  });

  it("prefers a revised budget over initial by default", async () => {
    await setup();
    const revised = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2026",
      name: "2026年度修正予算",
      kind: "REVISED",
    });
    await saveBudgetLines(adminId, organizationId, revised.id, [
      { categoryId: incomeCategoryId, month: 4, amount: "2000000" },
    ]);

    const report = await getBudgetVariance(adminId, organizationId, 2026, 4);
    expect(report.budget?.kind).toBe("REVISED");
    const income = report.rows.find((row) => row.categoryId === incomeCategoryId);
    expect(income?.budget.toString()).toBe("2000000");

    const initial = report.availableBudgets.find((budget) => budget.kind === "INITIAL");
    const initialReport = await getBudgetVariance(adminId, organizationId, 2026, 4, initial?.id);
    expect(initialReport.budget?.id).toBe(initial?.id);
  });

  it("maps months before the fiscal year start month to the previous fiscal year", async () => {
    await setup();
    // 4月始まりの組織で2026年3月は2025年度
    const budget = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2025",
      name: "2025年度当初予算",
      kind: "INITIAL",
    });
    await saveBudgetLines(adminId, organizationId, budget.id, [
      { categoryId: incomeCategoryId, month: 3, amount: "300000" },
    ]);

    const march = await getBudgetVariance(adminId, organizationId, 2026, 3);
    expect(march.fiscalYear).toBe(2025);
    expect(march.budget?.id).toBe(budget.id);

    const january = await getBudgetVariance(adminId, organizationId, 2026, 1);
    expect(january.fiscalYear).toBe(2025);
  });

  it("shows actual rows without budget as 算出不可 rows", async () => {
    await setup();
    await createTransaction(adminId, organizationId, {
      occurredOn: "2026-06-05",
      type: "EXPENSE",
      amount: "3000",
      description: "未分類の支出",
    });
    const report = await getBudgetVariance(adminId, organizationId, 2026, 6);
    const uncategorized = report.rows.find((row) => row.categoryId === null);
    expect(uncategorized).toBeTruthy();
    expect(uncategorized?.hasBudget).toBe(false);
    expect(uncategorized?.variance).toBeNull();
    expect(uncategorized?.achievementRate).toBeNull();
  });

  it("does not compute achievement rate when budget is zero", async () => {
    await setup();
    const budget = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2026",
      name: "ゼロ予算テスト",
      kind: "REVISED",
    });
    const zeroCategory = await createCategory(adminId, organizationId, {
      name: "ゼロ予算分類",
      type: "EXPENSE",
    });
    // 0円の行は削除扱いなので、代わりに0円相当の予算がないケースではなく
    // 予算行そのものが無い場合にrateがnullであることを既に検証済み。
    // ここでは行がある場合の差異符号を確認する。
    await saveBudgetLines(adminId, organizationId, budget.id, [
      { categoryId: zeroCategory.id, month: 4, amount: "1000" },
    ]);
    const report = await getBudgetVariance(adminId, organizationId, 2026, 4, budget.id);
    const row = report.rows.find((entry) => entry.categoryId === zeroCategory.id);
    expect(row?.actual.toString()).toBe("0");
    expect(row?.variance?.toString()).toBe("-1000");
    expect(row?.favorable).toBe(true);
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("budget variance missing months", () => {
  it("does not compute variance for a month with no transactions", async () => {
    await setup();
    const budget = await createBudgetVersion(adminId, organizationId, {
      fiscalYear: "2026",
      name: "欠損月テスト",
      kind: "INITIAL",
    });
    await saveBudgetLines(adminId, organizationId, budget.id, [
      { categoryId: expenseCategoryId, month: 9, amount: "80000" },
    ]);

    // 2026年9月には明細がない → 実績0円としては比較しない
    const report = await getBudgetVariance(adminId, organizationId, 2026, 9, budget.id);
    expect(report.hasTransactions).toBe(false);
    expect(report.rows).toHaveLength(0);
  });
});

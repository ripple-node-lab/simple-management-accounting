import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createTransaction } from "@/server/accounting/service";
import { createDepartment, createProject } from "@/server/management-units/service";
import { saveTransactionAllocations } from "@/server/allocations/service";
import { getProfitabilityReport } from "@/server/reporting/service";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let adminId = "";
let departmentAId = "";
let departmentBId = "";
let projectId = "";
const createdUserIds: string[] = [];

async function setup() {
  if (organizationId) {
    return;
  }
  const organization = await prisma.organization.create({ data: { name: `Profit ${runId}` } });
  organizationId = organization.id;
  const admin = await prisma.user.create({
    data: { email: `profit-${runId}@example.com`, name: "Profit Admin" },
  });
  createdUserIds.push(admin.id);
  adminId = admin.id;
  await prisma.membership.create({
    data: { userId: adminId, organizationId, role: "ADMIN" as Role },
  });
  const deptA = await createDepartment(adminId, organizationId, { name: "営業部" });
  const deptB = await createDepartment(adminId, organizationId, { name: "開発部" });
  const project = await createProject(adminId, organizationId, { name: "新サービス" });
  departmentAId = deptA.id;
  departmentBId = deptB.id;
  projectId = project.id;
}

describe("profitability report", () => {
  it("computes income, expense and balance per department with allocations", async () => {
    await setup();
    await createTransaction(adminId, organizationId, {
      occurredOn: "2026-09-05",
      type: "INCOME",
      amount: "100000",
      departmentId: departmentAId,
      description: "営業部の売上",
    });
    const shared = await createTransaction(adminId, organizationId, {
      occurredOn: "2026-09-10",
      type: "EXPENSE",
      amount: "30000",
      description: "共通費",
    });
    await saveTransactionAllocations(adminId, organizationId, shared.id, [
      { departmentId: departmentAId, projectId: null, amount: "20000" },
      { departmentId: departmentBId, projectId: null, amount: "8000" },
    ]);

    const report = await getProfitabilityReport(adminId, organizationId, "2026-09", "department");
    expect(report.hasAllocations).toBe(true);
    const deptA = report.rows.find((row) => row.unitId === departmentAId);
    expect(deptA?.income.toString()).toBe("100000");
    expect(deptA?.expense.toString()).toBe("20000");
    expect(deptA?.balance.toString()).toBe("80000");

    const deptB = report.rows.find((row) => row.unitId === departmentBId);
    expect(deptB?.expense.toString()).toBe("8000");
    expect(deptB?.balance.toString()).toBe("-8000");

    // 未配賦2000は未割当へ。隠れない
    expect(report.unassigned?.expense.toString()).toBe("2000");
    // 合計は部門+未割当の総和と一致
    expect(report.totalExpense.toString()).toBe("30000");
    expect(report.totalIncome.toString()).toBe("100000");
  });

  it("reports project dimension independently", async () => {
    await setup();
    const expense = await createTransaction(adminId, organizationId, {
      occurredOn: "2026-10-05",
      type: "EXPENSE",
      amount: "10000",
      description: "プロジェクト配賦",
    });
    await saveTransactionAllocations(adminId, organizationId, expense.id, [
      { departmentId: null, projectId, amount: "6000" },
    ]);
    const report = await getProfitabilityReport(adminId, organizationId, "2026-10", "project");
    const projectRow = report.rows.find((row) => row.unitId === projectId);
    expect(projectRow?.expense.toString()).toBe("6000");
    expect(report.unassigned?.expense.toString()).toBe("4000");
  });

  it("flags months without allocations as simple estimates", async () => {
    await setup();
    const report = await getProfitabilityReport(adminId, organizationId, "2026-11", "department");
    expect(report.transactionCount).toBe(0);
    expect(report.hasAllocations).toBe(false);
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

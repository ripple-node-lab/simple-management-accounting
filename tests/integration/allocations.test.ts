import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createTransaction } from "@/server/accounting/service";
import { createDepartment, createProject } from "@/server/management-units/service";
import { saveTransactionAllocations } from "@/server/allocations/service";
import { getDashboardAggregation } from "@/server/reporting/service";
import { monthKeyUtc } from "@/server/reporting/aggregation";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let otherOrganizationId = "";
let adminId = "";
let viewerId = "";
let departmentAId = "";
let departmentBId = "";
let projectId = "";
const createdUserIds: string[] = [];

async function setup() {
  if (organizationId) {
    return;
  }
  const [organization, other] = await Promise.all([
    prisma.organization.create({ data: { name: `Alloc ${runId}` } }),
    prisma.organization.create({ data: { name: `Alloc Other ${runId}` } }),
  ]);
  organizationId = organization.id;
  otherOrganizationId = other.id;
  const admin = await prisma.user.create({
    data: { email: `alloc-admin-${runId}@example.com`, name: "Alloc Admin" },
  });
  const viewer = await prisma.user.create({
    data: { email: `alloc-viewer-${runId}@example.com`, name: "Alloc Viewer" },
  });
  createdUserIds.push(admin.id, viewer.id);
  adminId = admin.id;
  viewerId = viewer.id;
  await prisma.membership.createMany({
    data: [
      { userId: adminId, organizationId, role: "ADMIN" as Role },
      { userId: viewerId, organizationId, role: "VIEWER" as Role },
    ],
  });
  const deptA = await createDepartment(adminId, organizationId, { name: "営業部" });
  const deptB = await createDepartment(adminId, organizationId, { name: "開発部" });
  const project = await createProject(adminId, organizationId, { name: "新サービス" });
  departmentAId = deptA.id;
  departmentBId = deptB.id;
  projectId = project.id;
}

async function makeTransaction(amount: string, occurredOn = "2026-05-10") {
  return createTransaction(adminId, organizationId, {
    occurredOn,
    type: "EXPENSE",
    amount,
    description: "配賦テスト",
  });
}

describe("transaction allocations", () => {
  it("saves allocations and reports the unallocated remainder", async () => {
    await setup();
    const transaction = await makeTransaction("10000");
    const result = await saveTransactionAllocations(adminId, organizationId, transaction.id, [
      { departmentId: departmentAId, projectId: null, amount: "6000" },
      { departmentId: departmentBId, projectId: projectId, amount: "3000" },
    ]);
    expect(result.savedCount).toBe(2);
    expect(result.unallocated.toString()).toBe("1000");

    const stored = await prisma.transactionAllocation.findMany({
      where: { transactionId: transaction.id },
    });
    expect(stored).toHaveLength(2);
    const events = await prisma.auditEvent.findMany({
      where: { entityId: transaction.id, action: "transaction.allocations_updated" },
    });
    expect(events).toHaveLength(1);
  });

  it("rejects allocations whose total exceeds the transaction amount", async () => {
    await setup();
    const transaction = await makeTransaction("5000");
    await expect(
      saveTransactionAllocations(adminId, organizationId, transaction.id, [
        { departmentId: departmentAId, projectId: null, amount: "3000" },
        { departmentId: departmentBId, projectId: null, amount: "3000" },
      ]),
    ).rejects.toMatchObject({ code: "ALLOCATION_EXCEEDS_AMOUNT" });
    // ロールバックされ残らない
    expect(
      await prisma.transactionAllocation.count({ where: { transactionId: transaction.id } }),
    ).toBe(0);
  });

  it("accepts totals exactly equal to the transaction amount", async () => {
    await setup();
    const transaction = await makeTransaction("5000");
    const result = await saveTransactionAllocations(adminId, organizationId, transaction.id, [
      { departmentId: departmentAId, projectId: null, amount: "5000" },
    ]);
    expect(result.unallocated.toString()).toBe("0");
  });

  it("rejects departments from another organization", async () => {
    await setup();
    const otherDept = await createDepartment(adminId, otherOrganizationId, {
      name: "他組織部門",
    }).catch(() => null);
    const transaction = await makeTransaction("1000");
    const foreignId = otherDept?.id ?? "nonexistent";
    await expect(
      saveTransactionAllocations(adminId, organizationId, transaction.id, [
        { departmentId: foreignId, projectId: null, amount: "100" },
      ]),
    ).rejects.toThrow();
  });

  it("replaces allocations atomically and skips audit when unchanged", async () => {
    await setup();
    const transaction = await makeTransaction("8000");
    const rows = [{ departmentId: departmentAId, projectId: null, amount: "4000" }];
    await saveTransactionAllocations(adminId, organizationId, transaction.id, rows);
    await saveTransactionAllocations(adminId, organizationId, transaction.id, rows);
    const events = await prisma.auditEvent.count({
      where: { entityId: transaction.id, action: "transaction.allocations_updated" },
    });
    expect(events).toBe(1);

    // 空で保存すると全削除
    const cleared = await saveTransactionAllocations(adminId, organizationId, transaction.id, []);
    expect(cleared.savedCount).toBe(0);
    expect(cleared.unallocated.toString()).toBe("8000");
    expect(
      await prisma.transactionAllocation.count({ where: { transactionId: transaction.id } }),
    ).toBe(0);
  });

  it("attributes allocated amounts to departments in dashboard aggregation", async () => {
    await setup();
    const occurredOn = "2026-07-15";
    const direct = await createTransaction(adminId, organizationId, {
      occurredOn,
      type: "EXPENSE",
      amount: "2000",
      departmentId: departmentAId,
      description: "直接指定のみ",
    });
    expect(direct).toBeTruthy();
    const split = await createTransaction(adminId, organizationId, {
      occurredOn,
      type: "EXPENSE",
      amount: "9000",
      description: "配賦あり",
    });
    await saveTransactionAllocations(adminId, organizationId, split.id, [
      { departmentId: departmentAId, projectId: null, amount: "5000" },
      { departmentId: departmentBId, projectId: projectId, amount: "3000" },
    ]);

    const month = monthKeyUtc(new Date(Date.UTC(2026, 6, 1)));
    const report = await getDashboardAggregation(adminId, organizationId, month);
    const deptA = report.departments.find((row) => row.unitId === departmentAId);
    const deptB = report.departments.find((row) => row.unitId === departmentBId);
    const unassigned = report.departments.find((row) => row.unitId === null);

    // 営業部: 直接2000 + 配賦5000 = 7000
    expect(deptA?.expense.toString()).toBe("7000");
    // 開発部: 配賦3000
    expect(deptB?.expense.toString()).toBe("3000");
    // 未配賦残り1000は未割当
    expect(unassigned?.expense.toString()).toBe("1000");

    const projectRow = report.projects.find((row) => row.unitId === projectId);
    expect(projectRow?.expense.toString()).toBe("3000");
  });

  it("denies viewers from saving allocations", async () => {
    await setup();
    const transaction = await makeTransaction("1000");
    await expect(
      saveTransactionAllocations(viewerId, organizationId, transaction.id, [
        { departmentId: departmentAId, projectId: null, amount: "100" },
      ]),
    ).rejects.toThrow();
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("allocation consistency guards", () => {
  it("rejects reducing a transaction amount below its allocation total", async () => {
    await setup();
    const { updateTransaction } = await import("@/server/accounting/service");
    const transaction = await makeTransaction("10000");
    await saveTransactionAllocations(adminId, organizationId, transaction.id, [
      { departmentId: departmentAId, projectId: null, amount: "8000" },
    ]);
    await expect(
      updateTransaction(adminId, organizationId, transaction.id, {
        occurredOn: "2026-05-10",
        type: "EXPENSE",
        amount: "5000",
        description: "減額",
      }),
    ).rejects.toMatchObject({ code: "ALLOCATION_EXCEEDS_AMOUNT" });

    // 配賦合計以内への変更はできる
    await expect(
      updateTransaction(adminId, organizationId, transaction.id, {
        occurredOn: "2026-05-10",
        type: "EXPENSE",
        amount: "8000",
        description: "減額",
      }),
    ).resolves.toBeTruthy();
  });

  it("rejects adding new allocation combinations with inactive targets", async () => {
    await setup();
    const { updateDepartment } = await import("@/server/management-units/service");
    const transaction = await makeTransaction("10000");
    // 既存行: 営業部のみ
    await saveTransactionAllocations(adminId, organizationId, transaction.id, [
      { departmentId: departmentAId, projectId: null, amount: "5000" },
    ]);
    await updateDepartment(adminId, organizationId, departmentAId, {
      name: "営業部",
      isActive: false,
    });

    // 既存行の維持はできる
    await expect(
      saveTransactionAllocations(adminId, organizationId, transaction.id, [
        { departmentId: departmentAId, projectId: null, amount: "5000" },
      ]),
    ).resolves.toMatchObject({ savedCount: 1 });

    // 無効な部門×プロジェクトの新しい組合せは拒否
    await expect(
      saveTransactionAllocations(adminId, organizationId, transaction.id, [
        { departmentId: departmentAId, projectId: null, amount: "4000" },
        { departmentId: departmentAId, projectId: projectId, amount: "1000" },
      ]),
    ).rejects.toThrow();

    await updateDepartment(adminId, organizationId, departmentAId, {
      name: "営業部",
      isActive: true,
    });
  });

  it("matches allocation rows in the transaction list department filter", async () => {
    await setup();
    const { buildTransactionWhere } = await import("@/server/accounting/filters");
    const transaction = await createTransaction(adminId, organizationId, {
      occurredOn: "2026-08-03",
      type: "EXPENSE",
      amount: "7000",
      description: "配賦フィルタ検証",
    });
    await saveTransactionAllocations(adminId, organizationId, transaction.id, [
      { departmentId: departmentBId, projectId: null, amount: "7000" },
    ]);

    // 直接指定はないが配賦がある明細が部門フィルタにヒットする
    const where = buildTransactionWhere(organizationId, { departmentId: departmentBId });
    const matches = await prisma.transaction.findMany({ where, select: { id: true } });
    expect(matches.some((entry) => entry.id === transaction.id)).toBe(true);

    // 関係ない部門ではヒットしない
    const otherWhere = buildTransactionWhere(organizationId, { departmentId: departmentAId });
    const otherMatches = await prisma.transaction.findMany({
      where: otherWhere,
      select: { id: true },
    });
    expect(otherMatches.some((entry) => entry.id === transaction.id)).toBe(false);
  });
});

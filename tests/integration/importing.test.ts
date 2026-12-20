import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createCategory, createTransaction } from "@/server/accounting/service";
import {
  cancelImportBatch,
  createImportBatch,
  executeImportBatch,
  validateImportBatch,
} from "@/server/importing/service";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let otherOrganizationId = "";
let adminId = "";
let editorId = "";
let viewerId = "";
let expenseCategoryId = "";
let incomeCategoryId = "";
const createdUserIds: string[] = [];

function csvBytes(content: string): Uint8Array {
  return new TextEncoder().encode(content);
}

function mapping(defaultCategoryId: string | null = null) {
  return {
    dateColumn: "0",
    typeColumn: "1",
    amountColumn: "2",
    categoryColumn: "3",
    descriptionColumn: "4",
    currencyColumn: "5",
    defaultCategoryId,
  };
}

async function createUser(label: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `import-${label}-${runId}-${randomUUID()}@example.com`,
      name: `Import ${label}`,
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
    prisma.organization.create({ data: { name: `Import ${runId}` } }),
    prisma.organization.create({ data: { name: `Import Other ${runId}` } }),
  ]);
  organizationId = organization.id;
  otherOrganizationId = otherOrganization.id;

  adminId = await createUser("admin");
  editorId = await createUser("editor");
  viewerId = await createUser("viewer");
  await createMembership(adminId, "ADMIN");
  await createMembership(editorId, "EDITOR");
  await createMembership(viewerId, "VIEWER");

  const expenseCategory = await createCategory(adminId, organizationId, {
    name: "交通費",
    type: "EXPENSE",
  });
  const incomeCategory = await createCategory(adminId, organizationId, {
    name: "売上",
    type: "INCOME",
  });
  expenseCategoryId = expenseCategory.id;
  incomeCategoryId = incomeCategory.id;
}

async function upload(content: string, fileName = "test.csv") {
  return createImportBatch(editorId, organizationId, {
    fileName,
    bytes: csvBytes(content),
    encoding: "utf-8",
    hasHeader: true,
  });
}

describe("CSV import service integration", () => {
  it("uploads a CSV batch with rows and an audit event", async () => {
    await setup();
    const batch = await upload("日付,収支区分,金額\n2026-12-01,支出,100\n");

    expect(batch.rowCount).toBe(1);
    const rows = await prisma.importRow.findMany({ where: { batchId: batch.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].rowNumber).toBe(2);
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: { action: "import.uploaded", entityType: "import_batch", entityId: batch.id },
    });
    expect(audit.organizationId).toBe(organizationId);
  });

  it("rejects empty, malformed, header-only, and over-limit CSV uploads", async () => {
    await setup();

    await expect(
      createImportBatch(editorId, organizationId, {
        fileName: "empty.csv",
        bytes: new Uint8Array(),
        encoding: "utf-8",
        hasHeader: true,
      }),
    ).rejects.toMatchObject({ code: "EMPTY_CSV" });
    await expect(upload('日付,金額\n"broken,100\n')).rejects.toMatchObject({
      code: "INVALID_CSV",
    });
    await expect(upload("日付,金額\n")).rejects.toMatchObject({ code: "EMPTY_CSV" });

    const tooManyRows = `日付,金額\n${Array.from({ length: 1001 }, () => "2026-12-01,100").join("\n")}`;
    await expect(upload(tooManyRows)).rejects.toMatchObject({ code: "CSV_TOO_MANY_ROWS" });
  });

  it("accepts CSV without a header and keeps the original row number", async () => {
    await setup();
    const batch = await createImportBatch(editorId, organizationId, {
      fileName: "no-header.csv",
      bytes: csvBytes("2026-12-01,支出,100\n"),
      encoding: "utf-8",
      hasHeader: false,
    });

    const row = await prisma.importRow.findFirstOrThrow({ where: { batchId: batch.id } });
    expect(row.rowNumber).toBe(1);
    expect(batch.headers).toEqual(["列1", "列2", "列3"]);
  });

  it("validates rows, records errors, and marks duplicate candidates without deleting them", async () => {
    await setup();
    const batch = await upload(`日付,収支区分,金額,分類,摘要,通貨
2026/12/01,支出,"1,200",交通費,電車,JPY
2026-12-01,支出,1200,交通費,電車,JPY
2026-13-01,支出,500,交通費,不正な日付,JPY
2026-12-02,支出,500,交通費,昼食,JPY
`);

    const result = await validateImportBatch(editorId, organizationId, batch.id, mapping());
    expect(result).toMatchObject({ validCount: 3, errorCount: 1, duplicateCount: 2 });

    const rows = await prisma.importRow.findMany({
      where: { batchId: batch.id },
      orderBy: { rowNumber: "asc" },
    });
    expect(rows[0].validationStatus).toBe("VALID");
    expect(rows[0].isDuplicateCandidate).toBe(true);
    expect(rows[1].isDuplicateCandidate).toBe(true);
    expect(rows[2].validationStatus).toBe("ERROR");
    expect(rows[2].errorMessage).toContain("存在する日付");
    expect(rows[3].validationStatus).toBe("VALID");
  });

  it("imports only valid non-duplicate rows and keeps source references", async () => {
    await setup();
    const batch = await upload(`日付,収支区分,金額,分類,摘要,通貨
2026/12/01,支出,"1,200",交通費,電車,JPY
2026-12-01,支出,1200,交通費,電車,JPY
2026-13-01,支出,500,交通費,不正な日付,JPY
2026-12-02,支出,500,交通費,昼食,JPY
`);
    await validateImportBatch(editorId, organizationId, batch.id, mapping());

    const result = await executeImportBatch(editorId, organizationId, batch.id, {
      includeDuplicates: false,
    });
    expect(result).toEqual({ importedCount: 1, skippedDuplicateCount: 2, errorCount: 1 });

    const transactions = await prisma.transaction.findMany({
      where: { organizationId, sourceImportBatchId: batch.id },
    });
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({
      amount: expect.any(Object),
      categoryId: expenseCategoryId,
      description: "昼食",
      sourceImportBatchId: batch.id,
    });
    expect(transactions[0].amount.toString()).toBe("500");
    expect(transactions[0].sourceImportRowId).toBeTruthy();

    const rows = await prisma.importRow.findMany({
      where: { batchId: batch.id },
      orderBy: { rowNumber: "asc" },
    });
    expect(rows[0].transactionId).toBeNull();
    expect(rows[1].transactionId).toBeNull();
    expect(rows[2].transactionId).toBeNull();
    expect(rows[3].transactionId).toBe(transactions[0].id);

    const storedBatch = await prisma.importBatch.findUniqueOrThrow({ where: { id: batch.id } });
    expect(storedBatch.status).toBe("IMPORTED");
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: { action: "import.completed", entityType: "import_batch", entityId: batch.id },
    });
    expect(audit.metadata).toMatchObject({ importedCount: 1, skippedDuplicateCount: 2 });

    await expect(
      executeImportBatch(editorId, organizationId, batch.id, { includeDuplicates: false }),
    ).rejects.toMatchObject({ code: "INVALID_IMPORT_STATE" });
  });

  it("can import duplicate candidates only when explicitly included", async () => {
    await setup();
    const batch = await upload(`日付,収支区分,金額,分類,摘要,通貨
2026-12-03,支出,800,交通費,同額乗車,JPY
2026-12-03,支出,800,交通費,同額乗車,JPY
`);
    await validateImportBatch(editorId, organizationId, batch.id, mapping());

    const result = await executeImportBatch(editorId, organizationId, batch.id, {
      includeDuplicates: true,
    });
    expect(result.importedCount).toBe(2);
    expect(result.skippedDuplicateCount).toBe(0);
    expect(
      await prisma.transaction.count({ where: { organizationId, sourceImportBatchId: batch.id } }),
    ).toBe(2);
  });

  it("detects duplicates against existing transactions", async () => {
    await setup();
    await createTransaction(editorId, organizationId, {
      type: "EXPENSE",
      occurredOn: "2026-12-04",
      amount: "900",
      currency: "JPY",
      categoryId: expenseCategoryId,
      description: "既存明細",
    });
    const batch = await upload(`日付,収支区分,金額,分類,摘要,通貨
2026-12-04,支出,900,交通費,既存明細,JPY
`);
    const result = await validateImportBatch(editorId, organizationId, batch.id, mapping());

    expect(result.duplicateCount).toBe(1);
    const row = await prisma.importRow.findFirstOrThrow({ where: { batchId: batch.id } });
    expect(row.duplicateOfTransactionId).toBeTruthy();
  });

  it("uses a default category when the CSV category cell is empty", async () => {
    await setup();
    const batch = await upload(`日付,収支区分,金額,分類,摘要,通貨
2026-12-05,収入,1000,,雑収入,JPY
`);
    await validateImportBatch(editorId, organizationId, batch.id, mapping(incomeCategoryId));
    await executeImportBatch(editorId, organizationId, batch.id, { includeDuplicates: false });

    const transaction = await prisma.transaction.findFirstOrThrow({
      where: { organizationId, sourceImportBatchId: batch.id },
    });
    expect(transaction.categoryId).toBe(incomeCategoryId);
  });

  it("rejects unknown categories and foreign currencies as row errors", async () => {
    await setup();
    const batch = await upload(`日付,収支区分,金額,分類,摘要,通貨
2026-12-05,支出,1000,不明分類,不明,JPY
2026-12-05,支出,1000,交通費,外貨,USD
`);
    const result = await validateImportBatch(editorId, organizationId, batch.id, mapping());

    expect(result.validCount).toBe(0);
    expect(result.errorCount).toBe(2);
    const rows = await prisma.importRow.findMany({
      where: { batchId: batch.id },
      orderBy: { rowNumber: "asc" },
    });
    expect(rows[0].errorMessage).toContain("分類「不明分類」が見つかりません");
    expect(rows[1].errorMessage).toContain("既定通貨JPY");
  });

  it("cancels an unimported batch and prevents execution", async () => {
    await setup();
    const batch = await upload("日付,収支区分,金額\n2026-12-01,支出,100\n");
    await cancelImportBatch(editorId, organizationId, batch.id);

    const stored = await prisma.importBatch.findUniqueOrThrow({ where: { id: batch.id } });
    expect(stored.status).toBe("CANCELLED");
    await expect(
      executeImportBatch(editorId, organizationId, batch.id, { includeDuplicates: false }),
    ).rejects.toMatchObject({ code: "INVALID_IMPORT_STATE" });
  });

  it("does not cancel a batch after import completion", async () => {
    await setup();
    const batch = await upload(`日付,収支区分,金額,分類,摘要,通貨
2026-12-07,支出,300,交通費,取消不可,JPY
`);
    await validateImportBatch(editorId, organizationId, batch.id, mapping());
    await executeImportBatch(editorId, organizationId, batch.id, { includeDuplicates: false });

    await expect(cancelImportBatch(editorId, organizationId, batch.id)).rejects.toMatchObject({
      code: "INVALID_IMPORT_STATE",
    });
    const stored = await prisma.importBatch.findUniqueOrThrow({ where: { id: batch.id } });
    expect(stored.status).toBe("IMPORTED");
  });

  it("rejects viewer operations and cross-organization batch access", async () => {
    await setup();
    const batch = await upload("日付,収支区分,金額\n2026-12-01,支出,100\n");

    await expect(
      validateImportBatch(viewerId, organizationId, batch.id, mapping()),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_ROLE" });
    const otherUser = await createUser("other-owner");
    await createMembership(otherUser, "OWNER", otherOrganizationId);
    await expect(
      validateImportBatch(otherUser, otherOrganizationId, batch.id, mapping()),
    ).rejects.toMatchObject({ code: "IMPORT_NOT_FOUND" });
  });

  it("revalidates at execution and rejects a batch whose default category became inactive", async () => {
    await setup();
    const temporaryCategory = await createCategory(adminId, organizationId, {
      name: `一時分類${runId.slice(0, 6)}`,
      type: "EXPENSE",
    });
    const batch = await upload(`日付,収支区分,金額,分類,摘要,通貨
2026-12-06,支出,700,,一時,JPY
`);
    await validateImportBatch(editorId, organizationId, batch.id, mapping(temporaryCategory.id));
    await prisma.category.update({
      where: { id: temporaryCategory.id },
      data: { isActive: false },
    });

    await expect(
      executeImportBatch(editorId, organizationId, batch.id, { includeDuplicates: false }),
    ).rejects.toMatchObject({ code: "CATEGORY_INACTIVE" });
    expect(
      await prisma.transaction.count({ where: { organizationId, sourceImportBatchId: batch.id } }),
    ).toBe(0);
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

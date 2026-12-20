import {
  ImportBatchStatus,
  ImportRowValidationStatus,
  Prisma,
  TransactionType,
} from "@prisma/client";
import type { ImportBatch } from "@prisma/client";
import { recordAuditEvent } from "@/server/audit";
import {
  AccountingInputError,
  formatDateValue,
  normalizeCurrencyInput,
  parseMoneyInput,
} from "@/server/accounting/validation";
import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";
import { decodeCsv, parseCsv, type CsvEncoding } from "./csv";
import {
  normalizeCsvDescription,
  normalizeImportMapping,
  parseCsvDateInput,
  parseCsvTransactionType,
  type ImportMapping,
  type ImportMappingInput,
} from "./validation";

type DbClient = Prisma.TransactionClient;

const maximumFileBytes = 1024 * 1024;
const maximumRows = 1000;
const maximumColumns = 50;

type EvaluatedRow = {
  id: string;
  rowNumber: number;
  occurredOn: Date | null;
  type: TransactionType | null;
  amount: Prisma.Decimal | null;
  currency: string | null;
  categoryId: string | null;
  categoryName: string | null;
  description: string | null;
  validationStatus: ImportRowValidationStatus;
  errorMessage: string | null;
  isDuplicateCandidate: boolean;
  duplicateOfTransactionId: string | null;
};

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

function asStringArray(value: Prisma.JsonValue): string[] {
  return Array.isArray(value) ? value.map((cell) => String(cell ?? "")) : [];
}

function cellValue(cells: string[], column: number | null): string {
  return column === null ? "" : (cells[column] ?? "").trim();
}

function validationMessage(error: unknown): string {
  if (error instanceof AccountingInputError) {
    return error.message;
  }
  throw error;
}

function duplicateKey(parts: {
  occurredOn: Date;
  type: TransactionType;
  amount: Prisma.Decimal;
  currency: string;
  categoryId: string | null;
  description: string | null;
}): string {
  return [
    formatDateValue(parts.occurredOn),
    parts.type,
    parts.amount.toFixed(4),
    parts.currency,
    parts.categoryId ?? "",
    parts.description ?? "",
  ].join("\u001f");
}

async function evaluateRows(
  client: DbClient,
  batch: ImportBatch,
  mapping: ImportMapping,
): Promise<{
  rows: EvaluatedRow[];
  validCount: number;
  errorCount: number;
  duplicateCount: number;
}> {
  const organization = await client.organization.findUnique({
    where: { id: batch.organizationId },
    select: { defaultCurrency: true },
  });
  if (!organization) {
    inputError("ORGANIZATION_NOT_FOUND", "組織が見つかりません。");
  }

  const [rows, categories] = await Promise.all([
    client.importRow.findMany({ where: { batchId: batch.id }, orderBy: { rowNumber: "asc" } }),
    client.category.findMany({ where: { organizationId: batch.organizationId } }),
  ]);
  const defaultCategory = mapping.defaultCategoryId
    ? categories.find((category) => category.id === mapping.defaultCategoryId)
    : null;
  if (mapping.defaultCategoryId && !defaultCategory) {
    inputError("CATEGORY_NOT_FOUND", "既定の分類が見つかりません。");
  }
  if (defaultCategory && !defaultCategory.isActive) {
    inputError("CATEGORY_INACTIVE", "既定の分類が無効化されています。");
  }

  const evaluated = rows.map((row) => {
    const cells = asStringArray(row.rawData);
    const errors: string[] = [];
    let occurredOn: Date | null = null;
    let type: TransactionType | null = null;
    let amount: Prisma.Decimal | null = null;
    let currency: string | null = null;
    let categoryId: string | null = null;
    let categoryName: string | null = null;
    let description: string | null = null;

    try {
      occurredOn = parseCsvDateInput(cellValue(cells, mapping.dateColumn));
    } catch (error) {
      errors.push(validationMessage(error));
    }
    try {
      type = parseCsvTransactionType(cellValue(cells, mapping.typeColumn));
    } catch (error) {
      errors.push(validationMessage(error));
    }
    try {
      amount = parseMoneyInput(cellValue(cells, mapping.amountColumn));
    } catch (error) {
      errors.push(validationMessage(error));
    }
    try {
      const rawCurrency = cellValue(cells, mapping.currencyColumn);
      currency = normalizeCurrencyInput(rawCurrency || organization.defaultCurrency);
      if (currency !== organization.defaultCurrency) {
        errors.push(`通貨は組織の既定通貨${organization.defaultCurrency}と一致させてください。`);
      }
    } catch (error) {
      errors.push(validationMessage(error));
    }
    try {
      description = normalizeCsvDescription(cellValue(cells, mapping.descriptionColumn));
    } catch (error) {
      errors.push(validationMessage(error));
    }

    const rawCategoryName = cellValue(cells, mapping.categoryColumn).replace(/\s+/g, " ");
    const displayCategoryName =
      rawCategoryName.length > 100 ? `${rawCategoryName.slice(0, 100)}…` : rawCategoryName;
    if (rawCategoryName) {
      categoryName = displayCategoryName;
      const sameNameCategories = categories.filter((category) => category.name === rawCategoryName);
      if (sameNameCategories.length === 0) {
        errors.push(`分類「${displayCategoryName}」が見つかりません。先に分類を登録してください。`);
      } else if (type) {
        const category = sameNameCategories.find((candidate) => candidate.type === type);
        if (!category) {
          errors.push(`分類「${displayCategoryName}」の収支区分が一致しません。`);
        } else if (!category.isActive) {
          errors.push(`分類「${displayCategoryName}」は無効化されています。`);
        } else {
          categoryId = category.id;
        }
      }
    } else if (defaultCategory) {
      categoryName = defaultCategory.name;
      if (type && defaultCategory.type !== type) {
        errors.push(`既定の分類「${defaultCategory.name}」の収支区分が一致しません。`);
      } else {
        categoryId = defaultCategory.id;
      }
    }

    return {
      id: row.id,
      rowNumber: row.rowNumber,
      occurredOn,
      type,
      amount,
      currency,
      categoryId,
      categoryName,
      description,
      validationStatus:
        errors.length === 0 ? ImportRowValidationStatus.VALID : ImportRowValidationStatus.ERROR,
      errorMessage: errors.length ? errors.join(" / ") : null,
      isDuplicateCandidate: false,
      duplicateOfTransactionId: null,
    } satisfies EvaluatedRow;
  });

  const validRows = evaluated.filter(
    (row) =>
      row.validationStatus === ImportRowValidationStatus.VALID &&
      row.occurredOn &&
      row.type &&
      row.amount &&
      row.currency,
  ) as Array<
    EvaluatedRow & {
      occurredOn: Date;
      type: TransactionType;
      amount: Prisma.Decimal;
      currency: string;
    }
  >;

  const fileKeyCounts = new Map<string, number>();
  for (const row of validRows) {
    const key = duplicateKey(row);
    fileKeyCounts.set(key, (fileKeyCounts.get(key) ?? 0) + 1);
  }

  const dates = [...new Set(validRows.map((row) => row.occurredOn.getTime()))].map(
    (time) => new Date(time),
  );
  const existingTransactions = dates.length
    ? await client.transaction.findMany({
        where: { organizationId: batch.organizationId, occurredOn: { in: dates } },
        select: {
          id: true,
          occurredOn: true,
          type: true,
          amount: true,
          currency: true,
          categoryId: true,
          description: true,
        },
      })
    : [];
  const existingByKey = new Map<string, string>();
  for (const transaction of existingTransactions) {
    const key = duplicateKey({
      occurredOn: transaction.occurredOn,
      type: transaction.type,
      amount: transaction.amount,
      currency: transaction.currency,
      categoryId: transaction.categoryId,
      description: transaction.description,
    });
    if (!existingByKey.has(key)) {
      existingByKey.set(key, transaction.id);
    }
  }

  for (const row of validRows) {
    const key = duplicateKey(row);
    const existingTransactionId = existingByKey.get(key) ?? null;
    row.isDuplicateCandidate = (fileKeyCounts.get(key) ?? 0) > 1 || existingTransactionId !== null;
    row.duplicateOfTransactionId = existingTransactionId;
  }

  return {
    rows: evaluated,
    validCount: validRows.length,
    errorCount: evaluated.length - validRows.length,
    duplicateCount: validRows.filter((row) => row.isDuplicateCandidate).length,
  };
}

async function persistEvaluatedRows(client: DbClient, rows: EvaluatedRow[]): Promise<void> {
  for (const row of rows) {
    await client.importRow.update({
      where: { id: row.id },
      data: {
        occurredOn: row.occurredOn,
        type: row.type,
        amount: row.amount,
        currency: row.currency,
        categoryId: row.categoryId,
        categoryName: row.categoryName,
        description: row.description,
        validationStatus: row.validationStatus,
        errorMessage: row.errorMessage,
        isDuplicateCandidate: row.isDuplicateCandidate,
        duplicateOfTransactionId: row.duplicateOfTransactionId,
        transactionId: null,
      },
    });
  }
}

function readStoredMapping(value: Prisma.JsonValue | null): ImportMapping {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    inputError("IMPORT_NOT_VALIDATED", "先にCSVの列対応と検証を実行してください。");
  }
  const mapping = value as Record<string, unknown>;
  const numberOrNull = (key: string): number | null =>
    typeof mapping[key] === "number" ? (mapping[key] as number) : null;
  const result = {
    dateColumn: numberOrNull("dateColumn"),
    amountColumn: numberOrNull("amountColumn"),
    typeColumn: numberOrNull("typeColumn"),
    categoryColumn: numberOrNull("categoryColumn"),
    descriptionColumn: numberOrNull("descriptionColumn"),
    currencyColumn: numberOrNull("currencyColumn"),
    defaultCategoryId:
      typeof mapping.defaultCategoryId === "string" ? mapping.defaultCategoryId : null,
  };
  if (result.dateColumn === null || result.amountColumn === null || result.typeColumn === null) {
    inputError("IMPORT_NOT_VALIDATED", "先にCSVの列対応と検証を実行してください。");
  }
  return result as ImportMapping;
}

function mappingToJson(mapping: ImportMapping): Prisma.InputJsonValue {
  return mapping as unknown as Prisma.InputJsonValue;
}

export async function createImportBatch(
  userId: string,
  organizationId: string,
  input: { fileName: string; bytes: Uint8Array; encoding: CsvEncoding; hasHeader: boolean },
): Promise<ImportBatch> {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  const fileName = input.fileName.trim() || "import.csv";
  if (fileName.length > 120) {
    inputError("INVALID_FILE_NAME", "ファイル名は120文字以内にしてください。");
  }
  if (input.bytes.byteLength === 0) {
    inputError("EMPTY_CSV", "CSVファイルが空です。");
  }
  if (input.bytes.byteLength > maximumFileBytes) {
    inputError("CSV_TOO_LARGE", "CSVファイルは1MB以内にしてください。");
  }

  let rows: string[][];
  try {
    rows = parseCsv(decodeCsv(input.bytes, input.encoding));
  } catch (error) {
    if (error instanceof Error) {
      inputError("INVALID_CSV", error.message);
    }
    throw error;
  }
  if (rows.length === 0) {
    inputError("EMPTY_CSV", "CSVに行がありません。");
  }

  const columnCount = Math.max(...rows.map((row) => row.length));
  if (columnCount > maximumColumns) {
    inputError("CSV_TOO_WIDE", "CSVは50列以内にしてください。");
  }
  const dataRows = input.hasHeader ? rows.slice(1) : rows;
  if (dataRows.length === 0) {
    inputError("EMPTY_CSV", "ヘッダー以外に取込対象の行がありません。");
  }
  if (dataRows.length > maximumRows) {
    inputError("CSV_TOO_MANY_ROWS", "CSVは1,000行以内にしてください。");
  }

  const headerCells = input.hasHeader ? rows[0] : [];
  const headers = Array.from({ length: columnCount }, (_, index) => {
    const header = headerCells[index]?.trim();
    return header || `列${index + 1}`;
  });

  return prisma.$transaction(async (tx) => {
    const batch = await tx.importBatch.create({
      data: {
        organizationId,
        fileName,
        hasHeader: input.hasHeader,
        headers: headers as Prisma.InputJsonValue,
        rowCount: dataRows.length,
        createdById: userId,
      },
    });
    await tx.importRow.createMany({
      data: dataRows.map((row, index) => ({
        batchId: batch.id,
        rowNumber: index + (input.hasHeader ? 2 : 1),
        rawData: row as Prisma.InputJsonValue,
      })),
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "import.uploaded",
        entityType: "import_batch",
        entityId: batch.id,
        metadata: { fileName, rowCount: dataRows.length, hasHeader: input.hasHeader },
      },
      tx,
    );
    return batch;
  });
}

export async function validateImportBatch(
  userId: string,
  organizationId: string,
  batchId: string,
  input: ImportMappingInput,
): Promise<{ validCount: number; errorCount: number; duplicateCount: number }> {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");

  return prisma.$transaction(
    async (tx) => {
      const batch = await tx.importBatch.findFirst({ where: { id: batchId, organizationId } });
      if (!batch) {
        inputError("IMPORT_NOT_FOUND", "取込バッチが見つかりません。");
      }
      if (
        batch.status !== ImportBatchStatus.UPLOADED &&
        batch.status !== ImportBatchStatus.VALIDATED
      ) {
        inputError("INVALID_IMPORT_STATE", "この取込バッチは再検証できません。");
      }

      const claimed = await tx.importBatch.updateMany({
        where: {
          id: batch.id,
          status: { in: [ImportBatchStatus.UPLOADED, ImportBatchStatus.VALIDATED] },
        },
        data: { status: ImportBatchStatus.IMPORTING },
      });
      if (claimed.count !== 1) {
        inputError("INVALID_IMPORT_STATE", "この取込バッチはすでに処理中または完了しています。");
      }

      const headers = asStringArray(batch.headers ?? []);
      const mapping = normalizeImportMapping(input, headers.length);
      const evaluation = await evaluateRows(tx, batch, mapping);
      await persistEvaluatedRows(tx, evaluation.rows);
      await tx.importBatch.update({
        where: { id: batch.id },
        data: {
          status: ImportBatchStatus.VALIDATED,
          mapping: mappingToJson(mapping),
          validCount: evaluation.validCount,
          errorCount: evaluation.errorCount,
          duplicateCount: evaluation.duplicateCount,
        },
      });
      await recordAuditEvent(
        {
          organizationId,
          actorUserId: userId,
          action: "import.validated",
          entityType: "import_batch",
          entityId: batch.id,
          metadata: {
            fileName: batch.fileName,
            rowCount: batch.rowCount,
            validCount: evaluation.validCount,
            errorCount: evaluation.errorCount,
            duplicateCount: evaluation.duplicateCount,
          },
        },
        tx,
      );

      return evaluation;
    },
    { timeout: 30000 },
  );
}

export async function executeImportBatch(
  userId: string,
  organizationId: string,
  batchId: string,
  options: { includeDuplicates: boolean },
): Promise<{ importedCount: number; skippedDuplicateCount: number; errorCount: number }> {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");

  return prisma.$transaction(
    async (tx) => {
      const batch = await tx.importBatch.findFirst({ where: { id: batchId, organizationId } });
      if (!batch) {
        inputError("IMPORT_NOT_FOUND", "取込バッチが見つかりません。");
      }
      if (
        batch.status !== ImportBatchStatus.UPLOADED &&
        batch.status !== ImportBatchStatus.VALIDATED
      ) {
        inputError("INVALID_IMPORT_STATE", "この取込バッチは実行できません。");
      }
      const claimed = await tx.importBatch.updateMany({
        where: {
          id: batch.id,
          status: { in: [ImportBatchStatus.UPLOADED, ImportBatchStatus.VALIDATED] },
        },
        data: { status: ImportBatchStatus.IMPORTING },
      });
      if (claimed.count !== 1) {
        inputError("INVALID_IMPORT_STATE", "この取込バッチはすでに処理中または完了しています。");
      }

      const mapping = readStoredMapping(batch.mapping);
      const evaluation = await evaluateRows(tx, batch, mapping);
      await persistEvaluatedRows(tx, evaluation.rows);
      const rowsToImport = evaluation.rows.filter(
        (row) =>
          row.validationStatus === ImportRowValidationStatus.VALID &&
          row.occurredOn &&
          row.type &&
          row.amount &&
          row.currency &&
          (options.includeDuplicates || !row.isDuplicateCandidate),
      ) as Array<
        EvaluatedRow & {
          occurredOn: Date;
          type: TransactionType;
          amount: Prisma.Decimal;
          currency: string;
        }
      >;
      if (rowsToImport.length === 0) {
        inputError(
          "NO_IMPORTABLE_ROWS",
          "取り込める行がありません。エラー行を修正するか、重複候補を含めるか選択してください。",
        );
      }

      let importedCount = 0;
      for (const row of rowsToImport) {
        const transaction = await tx.transaction.create({
          data: {
            organizationId,
            categoryId: row.categoryId,
            type: row.type,
            occurredOn: row.occurredOn,
            amount: row.amount,
            currency: row.currency,
            description: row.description,
            createdById: userId,
            sourceImportBatchId: batch.id,
            sourceImportRowId: row.id,
          },
        });
        await tx.importRow.update({
          where: { id: row.id },
          data: { transactionId: transaction.id },
        });
        importedCount += 1;
      }

      const duplicateValidCount = evaluation.rows.filter(
        (row) =>
          row.validationStatus === ImportRowValidationStatus.VALID && row.isDuplicateCandidate,
      ).length;
      const actualSkippedDuplicateCount = options.includeDuplicates ? 0 : duplicateValidCount;
      await tx.importBatch.update({
        where: { id: batch.id },
        data: {
          status: ImportBatchStatus.IMPORTED,
          validCount: evaluation.validCount,
          errorCount: evaluation.errorCount,
          duplicateCount: evaluation.duplicateCount,
          importedCount,
          skippedDuplicateCount: actualSkippedDuplicateCount,
          completedAt: new Date(),
        },
      });
      await recordAuditEvent(
        {
          organizationId,
          actorUserId: userId,
          action: "import.completed",
          entityType: "import_batch",
          entityId: batch.id,
          metadata: {
            fileName: batch.fileName,
            rowCount: batch.rowCount,
            validCount: evaluation.validCount,
            errorCount: evaluation.errorCount,
            duplicateCount: evaluation.duplicateCount,
            importedCount,
            skippedDuplicateCount: actualSkippedDuplicateCount,
            includeDuplicates: options.includeDuplicates,
          },
        },
        tx,
      );

      return {
        importedCount,
        skippedDuplicateCount: actualSkippedDuplicateCount,
        errorCount: evaluation.errorCount,
      };
    },
    { timeout: 30000 },
  );
}

export async function cancelImportBatch(
  userId: string,
  organizationId: string,
  batchId: string,
): Promise<void> {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");

  await prisma.$transaction(async (tx) => {
    const batch = await tx.importBatch.findFirst({ where: { id: batchId, organizationId } });
    if (!batch) {
      inputError("IMPORT_NOT_FOUND", "取込バッチが見つかりません。");
    }
    if (
      batch.status !== ImportBatchStatus.UPLOADED &&
      batch.status !== ImportBatchStatus.VALIDATED
    ) {
      inputError("INVALID_IMPORT_STATE", "この取込バッチは取消できません。");
    }

    const cancelled = await tx.importBatch.updateMany({
      where: {
        id: batch.id,
        status: { in: [ImportBatchStatus.UPLOADED, ImportBatchStatus.VALIDATED] },
      },
      data: { status: ImportBatchStatus.CANCELLED, completedAt: new Date() },
    });
    if (cancelled.count !== 1) {
      inputError("INVALID_IMPORT_STATE", "この取込バッチはすでに処理中または完了しています。");
    }
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "import.cancelled",
        entityType: "import_batch",
        entityId: batch.id,
        metadata: { fileName: batch.fileName, rowCount: batch.rowCount },
      },
      tx,
    );
  });
}

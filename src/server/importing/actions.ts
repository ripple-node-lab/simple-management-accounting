"use server";

import { redirect } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { AccountingInputError } from "@/server/accounting/validation";
import {
  cancelImportBatch,
  createImportBatch,
  executeImportBatch,
  validateImportBatch,
} from "@/server/importing/service";
import { OrganizationAccessError } from "@/server/rbac";

function requiredValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing form value: ${key}`);
  }

  return value.trim();
}

function optionalValue(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function withMessage(path: string, key: "error" | "success", message: string): never {
  redirect(`${path}?${key}=${encodeURIComponent(message)}`);
}

function handleActionError(error: unknown, path: string): never {
  if (error instanceof AccountingInputError) {
    withMessage(path, "error", error.message);
  }
  if (error instanceof OrganizationAccessError) {
    withMessage(path, "error", "この操作を実行する権限がありません。");
  }

  throw error;
}

async function requireUserId(organizationId: string): Promise<string> {
  const { session } = await requireOrganizationSession(organizationId);
  return session.user.id;
}

export async function uploadCsvImportAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const path = `/organizations/${organizationId}/imports`;
  const userId = await requireUserId(organizationId);
  let batchId = "";

  try {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      throw new AccountingInputError("EMPTY_CSV", "CSVファイルを選択してください。");
    }
    const encoding = formData.get("encoding") === "shift_jis" ? "shift_jis" : "utf-8";
    const batch = await createImportBatch(userId, organizationId, {
      fileName: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      encoding,
      hasHeader: formData.get("hasHeader") === "on",
    });
    batchId = batch.id;
  } catch (error) {
    handleActionError(error, path);
  }

  redirect(`/organizations/${organizationId}/imports/${batchId}`);
}

function mappingInput(formData: FormData) {
  return {
    dateColumn: requiredValue(formData, "dateColumn"),
    amountColumn: requiredValue(formData, "amountColumn"),
    typeColumn: requiredValue(formData, "typeColumn"),
    categoryColumn: optionalValue(formData, "categoryColumn"),
    descriptionColumn: optionalValue(formData, "descriptionColumn"),
    currencyColumn: optionalValue(formData, "currencyColumn"),
    defaultCategoryId: optionalValue(formData, "defaultCategoryId"),
  };
}

export async function validateCsvImportAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const batchId = requiredValue(formData, "batchId");
  const path = `/organizations/${organizationId}/imports/${batchId}`;
  const userId = await requireUserId(organizationId);

  let message = "";
  try {
    const result = await validateImportBatch(
      userId,
      organizationId,
      batchId,
      mappingInput(formData),
    );
    message = `検証しました。正常${result.validCount}件、エラー${result.errorCount}件、重複候補${result.duplicateCount}件です。`;
  } catch (error) {
    handleActionError(error, path);
  }

  withMessage(path, "success", message);
}

export async function executeCsvImportAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const batchId = requiredValue(formData, "batchId");
  const path = `/organizations/${organizationId}/imports/${batchId}`;
  const userId = await requireUserId(organizationId);

  let message = "";
  try {
    const result = await executeImportBatch(userId, organizationId, batchId, {
      includeDuplicates: formData.get("includeDuplicates") === "on",
    });
    message = `取り込みました。登録${result.importedCount}件、重複候補スキップ${result.skippedDuplicateCount}件、エラー${result.errorCount}件です。`;
  } catch (error) {
    handleActionError(error, path);
  }

  withMessage(path, "success", message);
}

export async function cancelCsvImportAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const batchId = requiredValue(formData, "batchId");
  const path = `/organizations/${organizationId}/imports/${batchId}`;
  const userId = await requireUserId(organizationId);

  try {
    await cancelImportBatch(userId, organizationId, batchId);
  } catch (error) {
    handleActionError(error, path);
  }

  withMessage(path, "success", "取込を取消しました。明細は登録されていません。");
}

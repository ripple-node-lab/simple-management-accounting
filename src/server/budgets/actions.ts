"use server";

import { redirect } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { createBudgetVersion, saveBudgetLines } from "@/server/budgets/service";
import { BudgetInputError, type BudgetLineInput } from "@/server/budgets/validation";
import { OrganizationAccessError } from "@/server/rbac";

function requiredValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing form value: ${key}`);
  }

  return value.trim();
}

function rawValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function optionalValue(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function withMessage(path: string, key: "error" | "success", message: string): never {
  redirect(`${path}?${key}=${encodeURIComponent(message)}`);
}

function handleActionError(error: unknown, path: string): never {
  if (error instanceof BudgetInputError) {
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

export async function createBudgetVersionAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const path = `/organizations/${organizationId}/budgets`;
  const userId = await requireUserId(organizationId);

  try {
    await createBudgetVersion(userId, organizationId, {
      fiscalYear: rawValue(formData, "fiscalYear"),
      name: rawValue(formData, "name"),
      kind: rawValue(formData, "kind"),
      copyFromBudgetId: optionalValue(formData, "copyFromBudgetId"),
    });
  } catch (error) {
    handleActionError(error, path);
  }

  withMessage(path, "success", "予算版を登録しました。");
}

export async function saveBudgetLinesAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const budgetId = requiredValue(formData, "budgetId");
  const path = `/organizations/${organizationId}/budgets/${budgetId}`;
  const userId = await requireUserId(organizationId);

  const lines: BudgetLineInput[] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("line.") || typeof value !== "string") {
      continue;
    }
    const [, categoryId, monthText] = key.split(".");
    lines.push({
      categoryId,
      month: Number(monthText),
      amount: value.trim() || "0",
    });
  }

  try {
    const result = await saveBudgetLines(
      userId,
      organizationId,
      budgetId,
      lines,
      optionalValue(formData, "linesVersion") ?? "",
    );
    if (result.savedCount === 0) {
      withMessage(path, "success", "変更はありませんでした。");
    }
    withMessage(path, "success", `予算を${result.savedCount}行保存しました。`);
  } catch (error) {
    handleActionError(error, path);
  }
}

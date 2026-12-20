"use server";

import { redirect } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { addOutcomeValuation, removeOutcomeValuation } from "@/server/outcomes/valuations";
import { AccountingInputError } from "@/server/accounting/validation";
import { OrganizationAccessError } from "@/server/rbac";

function rawValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function outcomePath(organizationId: string, outcomeId: string): string {
  return `/organizations/${organizationId}/outcomes/${outcomeId}`;
}

function withMessage(path: string, key: "error" | "success", message: string): never {
  redirect(`${path}?${key}=${encodeURIComponent(message)}`);
}

function handleError(error: unknown, path: string): never {
  if (error instanceof AccountingInputError) {
    withMessage(path, "error", error.message);
  }
  if (error instanceof OrganizationAccessError) {
    withMessage(path, "error", "この操作を実行する権限がありません。");
  }
  throw error;
}

export async function addOutcomeValuationAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const path = outcomePath(organizationId, outcomeId);
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await addOutcomeValuation(session.user.id, organizationId, outcomeId, {
      method: rawValue(formData, "method"),
      amount: rawValue(formData, "amount"),
      currency: rawValue(formData, "currency"),
      assumptions: rawValue(formData, "assumptions"),
      uncertainty: rawValue(formData, "uncertainty"),
      valuedOn: rawValue(formData, "valuedOn"),
    });
  } catch (error) {
    handleError(error, path);
  }
  withMessage(path, "success", "参考換算を登録しました。");
}

export async function removeOutcomeValuationAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const path = outcomePath(organizationId, outcomeId);
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await removeOutcomeValuation(
      session.user.id,
      organizationId,
      rawValue(formData, "valuationId"),
    );
  } catch (error) {
    handleError(error, path);
  }
  withMessage(path, "success", "参考換算を削除しました。");
}

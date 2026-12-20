"use server";

import { redirect } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { createScenario } from "@/server/forecasting/service";
import { AccountingInputError } from "@/server/accounting/validation";
import { OrganizationAccessError } from "@/server/rbac";

function rawValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function withMessage(path: string, key: "error" | "success", message: string): never {
  redirect(`${path}?${key}=${encodeURIComponent(message)}`);
}

export async function createScenarioAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const basePath = `/organizations/${organizationId}/forecasts`;
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await createScenario(session.user.id, organizationId, {
      name: rawValue(formData, "name"),
      method: rawValue(formData, "method"),
      lookbackMonths: rawValue(formData, "lookbackMonths"),
      note: rawValue(formData, "note"),
    });
    withMessage(basePath, "success", "シナリオを登録しました。");
  } catch (error) {
    if (error instanceof AccountingInputError) {
      withMessage(basePath, "error", error.message);
    }
    if (error instanceof OrganizationAccessError) {
      withMessage(basePath, "error", "この操作を実行する権限がありません。");
    }
    throw error;
  }
}

"use server";

import { redirect } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { updateAiSettings } from "@/server/ai/settings";
import { AccountingInputError } from "@/server/accounting/validation";
import { OrganizationAccessError } from "@/server/rbac";

function rawValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function settingsPath(organizationId: string): string {
  return `/organizations/${organizationId}/settings/ai`;
}

function withMessage(path: string, key: "error" | "success", message: string): never {
  redirect(`${path}?${key}=${encodeURIComponent(message)}`);
}

export async function updateAiSettingsAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const path = settingsPath(organizationId);
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await updateAiSettings(session.user.id, organizationId, {
      aiEnabled: rawValue(formData, "aiEnabled") === "on",
      dataScope: rawValue(formData, "dataScope") || "MINIMAL",
    });
  } catch (error) {
    if (error instanceof AccountingInputError) {
      withMessage(path, "error", error.message);
    }
    if (error instanceof OrganizationAccessError) {
      withMessage(path, "error", "この操作を実行する権限がありません。");
    }
    throw error;
  }
  withMessage(path, "success", "AI設定を保存しました。");
}

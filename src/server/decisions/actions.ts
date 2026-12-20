"use server";

import { redirect } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { addDecisionRecord } from "@/server/decisions/service";
import { AccountingInputError } from "@/server/accounting/validation";
import { OrganizationAccessError } from "@/server/rbac";

function rawValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function addDecisionRecordAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const path = `/organizations/${organizationId}/decisions`;
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await addDecisionRecord(session.user.id, organizationId, {
      title: rawValue(formData, "title"),
      decision: rawValue(formData, "decision"),
      rationale: rawValue(formData, "rationale"),
      referenceNote: rawValue(formData, "referenceNote"),
      outcomeId: rawValue(formData, "outcomeId"),
      decidedOn: rawValue(formData, "decidedOn"),
    });
  } catch (error) {
    if (error instanceof AccountingInputError) {
      redirect(`${path}?error=${encodeURIComponent(error.message)}`);
    }
    if (error instanceof OrganizationAccessError) {
      redirect(`${path}?error=${encodeURIComponent("この操作を実行する権限がありません。")}`);
    }
    throw error;
  }
  redirect(`${path}?success=${encodeURIComponent("判断を記録しました。")}`);
}

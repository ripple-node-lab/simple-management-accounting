"use server";

import { redirect } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import {
  addTrustDispute,
  addTrustEvent,
  removeTrustEvent,
  resolveTrustDispute,
} from "@/server/trust/service";
import { AccountingInputError } from "@/server/accounting/validation";
import { OrganizationAccessError } from "@/server/rbac";

function rawValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function trustPath(organizationId: string): string {
  return `/organizations/${organizationId}/trust`;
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

export async function addTrustEventAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const path = trustPath(organizationId);
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await addTrustEvent(session.user.id, organizationId, {
      subjectUserId: rawValue(formData, "subjectUserId"),
      category: rawValue(formData, "category"),
      rationale: rawValue(formData, "rationale"),
      certainty: rawValue(formData, "certainty"),
      occurredOn: rawValue(formData, "occurredOn"),
      outcomeId: rawValue(formData, "outcomeId"),
    });
  } catch (error) {
    handleError(error, path);
  }
  withMessage(path, "success", "信用イベントを記録しました。");
}

export async function removeTrustEventAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const path = trustPath(organizationId);
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await removeTrustEvent(session.user.id, organizationId, rawValue(formData, "eventId"));
  } catch (error) {
    handleError(error, path);
  }
  withMessage(path, "success", "信用イベントを削除しました。");
}


export async function addTrustDisputeAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const path = trustPath(organizationId);
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await addTrustDispute(
      session.user.id,
      organizationId,
      rawValue(formData, "trustEventId"),
      rawValue(formData, "reason"),
    );
  } catch (error) {
    handleError(error, path);
  }
  withMessage(path, "success", "異議を申し立てました。");
}

export async function resolveTrustDisputeAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const path = trustPath(organizationId);
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await resolveTrustDispute(session.user.id, organizationId, rawValue(formData, "disputeId"), {
      status: rawValue(formData, "status"),
      resolutionNote: rawValue(formData, "resolutionNote"),
    });
  } catch (error) {
    handleError(error, path);
  }
  withMessage(path, "success", "異議を更新しました。");
}

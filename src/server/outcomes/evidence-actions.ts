"use server";

import { redirect } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import {
  addOutcomeEvidence,
  addOutcomeLink,
  removeOutcomeEvidence,
  removeOutcomeLink,
} from "@/server/outcomes/evidences";
import { AccountingInputError } from "@/server/accounting/validation";
import { OrganizationAccessError } from "@/server/rbac";

function rawValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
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

export async function addOutcomeEvidenceAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const basePath = `/organizations/${organizationId}/outcomes/${outcomeId}`;
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await addOutcomeEvidence(session.user.id, organizationId, outcomeId, {
      kind: rawValue(formData, "kind"),
      content: rawValue(formData, "content"),
      url: rawValue(formData, "url"),
      recordedOn: rawValue(formData, "recordedOn"),
    });
    withMessage(basePath, "success", "証拠を登録しました。");
  } catch (error) {
    handleError(error, basePath);
  }
}

export async function removeOutcomeEvidenceAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const basePath = `/organizations/${organizationId}/outcomes/${outcomeId}`;
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await removeOutcomeEvidence(session.user.id, organizationId, rawValue(formData, "evidenceId"));
    withMessage(basePath, "success", "証拠を削除しました。");
  } catch (error) {
    handleError(error, basePath);
  }
}

export async function addOutcomeLinkAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const basePath = `/organizations/${organizationId}/outcomes/${outcomeId}`;
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await addOutcomeLink(session.user.id, organizationId, outcomeId, {
      relation: rawValue(formData, "relation"),
      departmentId: rawValue(formData, "departmentId"),
      projectId: rawValue(formData, "projectId"),
      note: rawValue(formData, "note"),
    });
    withMessage(basePath, "success", "関係を登録しました。");
  } catch (error) {
    handleError(error, basePath);
  }
}

export async function removeOutcomeLinkAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const basePath = `/organizations/${organizationId}/outcomes/${outcomeId}`;
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await removeOutcomeLink(session.user.id, organizationId, rawValue(formData, "linkId"));
    withMessage(basePath, "success", "関係を削除しました。");
  } catch (error) {
    handleError(error, basePath);
  }
}

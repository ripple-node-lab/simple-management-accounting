"use server";

import { redirect } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import {
  createOutcome,
  inactivateOutcome,
  transitionOutcomeStatus,
  updateOutcome,
} from "@/server/outcomes/service";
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

export async function createOutcomeAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const basePath = `/organizations/${organizationId}/outcomes`;
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await createOutcome(session.user.id, organizationId, {
      title: rawValue(formData, "title"),
      description: rawValue(formData, "description"),
      kind: rawValue(formData, "kind"),
      originDepartmentId: rawValue(formData, "originDepartmentId"),
      originProjectId: rawValue(formData, "originProjectId"),
      startedOn: rawValue(formData, "startedOn"),
      completedOn: rawValue(formData, "completedOn"),
    });
    withMessage(basePath, "success", "成果を登録しました。");
  } catch (error) {
    handleError(error, basePath);
  }
}

export async function updateOutcomeAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const basePath = `/organizations/${organizationId}/outcomes/${outcomeId}`;
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await updateOutcome(session.user.id, organizationId, outcomeId, {
      title: rawValue(formData, "title"),
      description: rawValue(formData, "description"),
      kind: rawValue(formData, "kind"),
      originDepartmentId: rawValue(formData, "originDepartmentId"),
      originProjectId: rawValue(formData, "originProjectId"),
      startedOn: rawValue(formData, "startedOn"),
      completedOn: rawValue(formData, "completedOn"),
    });
    withMessage(basePath, "success", "成果を更新しました。");
  } catch (error) {
    handleError(error, basePath);
  }
}

export async function transitionOutcomeStatusAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const basePath = `/organizations/${organizationId}/outcomes/${outcomeId}`;
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await transitionOutcomeStatus(
      session.user.id,
      organizationId,
      outcomeId,
      rawValue(formData, "status"),
    );
    withMessage(basePath, "success", "状態を更新しました。");
  } catch (error) {
    handleError(error, basePath);
  }
}

export async function inactivateOutcomeAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const basePath = `/organizations/${organizationId}/outcomes`;
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await inactivateOutcome(session.user.id, organizationId, outcomeId);
    withMessage(basePath, "success", "成果を無効化しました。");
  } catch (error) {
    handleError(error, basePath);
  }
}

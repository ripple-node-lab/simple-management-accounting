"use server";

import { redirect } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import {
  addOutcomeEvaluation,
  addOutcomeMetric,
  removeOutcomeEvaluation,
  removeOutcomeMetric,
} from "@/server/outcomes/evaluations";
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

export async function addOutcomeMetricAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const path = outcomePath(organizationId, outcomeId);
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await addOutcomeMetric(session.user.id, organizationId, outcomeId, {
      name: rawValue(formData, "name"),
      unit: rawValue(formData, "unit"),
      period: rawValue(formData, "period"),
      value: rawValue(formData, "value"),
      note: rawValue(formData, "note"),
    });
  } catch (error) {
    handleError(error, path);
  }
  withMessage(path, "success", "定量指標を登録しました。");
}

export async function removeOutcomeMetricAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const path = outcomePath(organizationId, outcomeId);
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await removeOutcomeMetric(session.user.id, organizationId, rawValue(formData, "metricId"));
  } catch (error) {
    handleError(error, path);
  }
  withMessage(path, "success", "定量指標を削除しました。");
}

export async function addOutcomeEvaluationAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const path = outcomePath(organizationId, outcomeId);
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await addOutcomeEvaluation(session.user.id, organizationId, outcomeId, {
      axis: rawValue(formData, "axis"),
      rating: rawValue(formData, "rating"),
      rationale: rawValue(formData, "rationale"),
      evaluatedOn: rawValue(formData, "evaluatedOn"),
      evaluatorKind: rawValue(formData, "evaluatorKind"),
      evaluatorName: rawValue(formData, "evaluatorName"),
    });
  } catch (error) {
    handleError(error, path);
  }
  withMessage(path, "success", "定性評価を登録しました。");
}

export async function removeOutcomeEvaluationAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const outcomeId = rawValue(formData, "outcomeId");
  const path = outcomePath(organizationId, outcomeId);
  try {
    const { session } = await requireOrganizationSession(organizationId);
    await removeOutcomeEvaluation(
      session.user.id,
      organizationId,
      rawValue(formData, "evaluationId"),
    );
  } catch (error) {
    handleError(error, path);
  }
  withMessage(path, "success", "定性評価を削除しました。");
}

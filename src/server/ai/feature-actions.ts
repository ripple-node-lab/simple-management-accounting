"use server";

import { requireOrganizationSession } from "@/server/auth/organization";
import {
  detectMonthlyAnomalies,
  explainMonthlyVariance,
  suggestCategoryForTransaction,
  type CategorySuggestion,
} from "@/server/ai/features";
import { getAiSettings } from "@/server/ai/settings";
import { isAiConfigured, AiError } from "@/server/ai/client";
import { AccountingInputError } from "@/server/accounting/validation";
import { OrganizationAccessError } from "@/server/rbac";

type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

function toErrorMessage(error: unknown): string {
  if (error instanceof AccountingInputError || error instanceof AiError) {
    return error.message;
  }
  if (error instanceof OrganizationAccessError) {
    return "この操作を実行する権限がありません。";
  }
  return "AI要求に失敗しました。しばらくしてから再度お試しください。";
}

export type AiAvailability = {
  enabled: boolean;
  configured: boolean;
};

// AI補助ボタンの表示可否を画面が判断するための状態取得（外部送信は行わない）
export async function getAiAvailabilityAction(organizationId: string): Promise<AiAvailability> {
  try {
    const { session } = await requireOrganizationSession(organizationId);
    const settings = await getAiSettings(session.user.id, organizationId);
    return { enabled: settings.aiEnabled, configured: isAiConfigured() };
  } catch {
    return { enabled: false, configured: false };
  }
}

export async function suggestCategoryAction(
  organizationId: string,
  memo: string,
  type: string,
): Promise<ActionResult<{ suggestions: CategorySuggestion[]; rawContent: string | null }>> {
  try {
    const { session } = await requireOrganizationSession(organizationId);
    const data = await suggestCategoryForTransaction(session.user.id, organizationId, {
      memo,
      type,
    });
    return { ok: true, data };
  } catch (error) {
    if (
      error instanceof AccountingInputError ||
      error instanceof AiError ||
      error instanceof OrganizationAccessError
    ) {
      return { ok: false, error: toErrorMessage(error) };
    }
    throw error;
  }
}

export async function explainVarianceAction(
  organizationId: string,
  month: string,
): Promise<ActionResult<{ explanation: string }>> {
  try {
    const { session } = await requireOrganizationSession(organizationId);
    const data = await explainMonthlyVariance(session.user.id, organizationId, month);
    return { ok: true, data };
  } catch (error) {
    if (
      error instanceof AccountingInputError ||
      error instanceof AiError ||
      error instanceof OrganizationAccessError
    ) {
      return { ok: false, error: toErrorMessage(error) };
    }
    throw error;
  }
}

export async function detectAnomaliesAction(
  organizationId: string,
  month: string,
): Promise<ActionResult<{ anomalies: string }>> {
  try {
    const { session } = await requireOrganizationSession(organizationId);
    const data = await detectMonthlyAnomalies(session.user.id, organizationId, month);
    return { ok: true, data };
  } catch (error) {
    if (
      error instanceof AccountingInputError ||
      error instanceof AiError ||
      error instanceof OrganizationAccessError
    ) {
      return { ok: false, error: toErrorMessage(error) };
    }
    throw error;
  }
}

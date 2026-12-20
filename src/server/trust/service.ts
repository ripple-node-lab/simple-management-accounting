import type { TrustCategory, TrustCertainty, EvaluatorKind } from "@prisma/client";
import { recordAuditEvent } from "@/server/audit";
import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";
import { AccountingInputError } from "@/server/accounting/validation";

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

export const trustCategoryLabels: Record<TrustCategory, string> = {
  EXECUTION: "実行",
  EXPERTISE: "専門性",
  JUDGMENT: "判断",
  COOPERATION: "協力",
  VERIFICATION: "検証",
};

export const trustCertaintyLabels: Record<TrustCertainty, string> = {
  LOW: "低",
  MEDIUM: "中",
  HIGH: "高",
};

export const trustEvaluatorKindLabels: Record<EvaluatorKind, string> = {
  SELF: "自己評価",
  THIRD_PARTY: "第三者評価",
};

// 信用イベントは根拠・確実性・評価者種別つきの記録であり、
// 予算・権限・給与への自動連動や投票・採決には利用しない（構想書）。
export async function addTrustEvent(
  userId: string,
  organizationId: string,
  input: {
    subjectUserId: string;
    category: string;
    rationale: string;
    certainty: string;
    occurredOn: string;
    outcomeId?: string;
  },
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  if (
    !["EXECUTION", "EXPERTISE", "JUDGMENT", "COOPERATION", "VERIFICATION"].includes(input.category)
  ) {
    inputError("INVALID_CATEGORY", "種類を選択してください。");
  }
  if (!["LOW", "MEDIUM", "HIGH"].includes(input.certainty)) {
    inputError("INVALID_CERTAINTY", "確実性を選択してください。");
  }
  const rationale = input.rationale.trim();
  if (!rationale) {
    inputError("INVALID_RATIONALE", "根拠を入力してください。");
  }
  if (rationale.length > 500) {
    inputError("INVALID_RATIONALE", "根拠は500文字以内にしてください。");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.occurredOn.trim())) {
    inputError("INVALID_DATE", "発生日はYYYY-MM-DD形式で入力してください。");
  }
  const occurredOn = new Date(`${input.occurredOn.trim()}T00:00:00.000Z`);
  if (Number.isNaN(occurredOn.getTime())) {
    inputError("INVALID_DATE", "発生日が不正です。");
  }
  return prisma.$transaction(async (tx) => {
    const subject = await tx.membership.findFirst({
      where: { userId: input.subjectUserId, organizationId },
      select: { userId: true },
    });
    if (!subject) {
      inputError("INVALID_SUBJECT", "対象ユーザーは組織のメンバーから選択してください。");
    }
    const outcomeId = input.outcomeId?.trim() || null;
    if (outcomeId) {
      const outcome = await tx.outcome.findFirst({
        where: { id: outcomeId, organizationId },
        select: { id: true },
      });
      if (!outcome) {
        inputError("INVALID_OUTCOME", "根拠とする成果が見つかりません。");
      }
    }
    const evaluatorKind: EvaluatorKind = input.subjectUserId === userId ? "SELF" : "THIRD_PARTY";
    const event = await tx.trustEvent.create({
      data: {
        organizationId,
        subjectUserId: input.subjectUserId,
        evaluatorId: userId,
        evaluatorKind,
        category: input.category as TrustCategory,
        rationale,
        certainty: input.certainty as TrustCertainty,
        occurredOn,
        outcomeId,
      },
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "trust_event.created",
        entityType: "trust_event",
        entityId: event.id,
        metadata: {
          after: {
            subjectUserId: event.subjectUserId,
            category: event.category,
            certainty: event.certainty,
            evaluatorKind: event.evaluatorKind,
            occurredOn: event.occurredOn.toISOString().slice(0, 10),
            outcomeId: event.outcomeId,
          },
        },
      },
      tx,
    );
    return event;
  });
}

export async function removeTrustEvent(userId: string, organizationId: string, eventId: string) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  return prisma.$transaction(async (tx) => {
    const event = await tx.trustEvent.findFirst({
      where: { id: eventId, organizationId },
    });
    if (!event) {
      inputError("NOT_FOUND", "信用イベントが見つかりません。");
    }
    if (event.evaluatorId !== userId) {
      const membership = await tx.membership.findFirst({
        where: { userId, organizationId },
        select: { role: true },
      });
      if (!membership || !["ADMIN", "OWNER"].includes(membership.role)) {
        inputError("FORBIDDEN", "自分が記録したイベントのみ削除できます。");
      }
    }
    await tx.trustEvent.delete({ where: { id: event.id } });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "trust_event.deleted",
        entityType: "trust_event",
        entityId: event.id,
        metadata: {
          before: {
            subjectUserId: event.subjectUserId,
            evaluatorId: event.evaluatorId,
            outcomeId: event.outcomeId,
            category: event.category,
            rationale: event.rationale,
            certainty: event.certainty,
            evaluatorKind: event.evaluatorKind,
            occurredOn: event.occurredOn.toISOString().slice(0, 10),
          },
        },
      },
      tx,
    );
  });
}

export async function listTrustEvents(userId: string, organizationId: string) {
  await requireOrganizationAccess(userId, organizationId, "VIEWER");
  return prisma.trustEvent.findMany({
    where: { organizationId },
    orderBy: { occurredOn: "desc" },
    include: {
      subject: { select: { email: true, name: true } },
      evaluator: { select: { email: true } },
      outcome: { select: { id: true, title: true } },
    },
  });
}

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
    // 未解決の異議申し立てがあるイベントは削除できない（先に解決か取り下げを行う。
    // 連鎖削除すると申立者の未解決の異議が記録者の判断だけで消えてしまう）
    const openDisputes = await tx.trustDispute.count({
      where: { trustEventId: event.id, status: "OPEN" },
    });
    if (openDisputes > 0) {
      inputError(
        "OPEN_DISPUTES_EXIST",
        "未解決の異議申し立てがあるため削除できません。先に異議を解決または取り下げてください。",
      );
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
      subject: { select: { id: true, email: true, name: true } },
      evaluator: { select: { email: true } },
      outcome: { select: { id: true, title: true } },
      disputes: {
        orderBy: { createdAt: "asc" },
        include: { createdBy: { select: { email: true } } },
      },
    },
  });
}

// ---- 異議申し立て（PR-19） ----

export type TrustDisputeStatusLabel = "申し立て中" | "解決済み" | "取り下げ";

export const trustDisputeStatusLabels: Record<string, TrustDisputeStatusLabel> = {
  OPEN: "申し立て中",
  RESOLVED: "解決済み",
  WITHDRAWN: "取り下げ",
};

export async function addTrustDispute(
  userId: string,
  organizationId: string,
  trustEventId: string,
  reason: string,
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  const trimmed = reason.trim();
  if (!trimmed) {
    inputError("INVALID_REASON", "異議の理由を入力してください。");
  }
  if (trimmed.length > 500) {
    inputError("INVALID_REASON", "理由は500文字以内にしてください。");
  }
  return prisma.$transaction(async (tx) => {
    const event = await tx.trustEvent.findFirst({
      where: { id: trustEventId, organizationId },
      select: { id: true },
    });
    if (!event) {
      inputError("NOT_FOUND", "信用イベントが見つかりません。");
    }
    const duplicate = await tx.trustDispute.findFirst({
      where: { trustEventId, createdById: userId, status: "OPEN" },
    });
    if (duplicate) {
      inputError("DUPLICATE_DISPUTE", "このイベントへの異議はすでに申し立てています。");
    }
    const dispute = await tx.trustDispute.create({
      data: {
        organizationId,
        trustEventId,
        reason: trimmed,
        createdById: userId,
      },
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "trust_dispute.created",
        entityType: "trust_dispute",
        entityId: dispute.id,
        metadata: { after: { trustEventId, reason: trimmed } },
      },
      tx,
    );
    return dispute;
  });
}

export async function resolveTrustDispute(
  userId: string,
  organizationId: string,
  disputeId: string,
  input: { status: string; resolutionNote?: string },
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  if (!["RESOLVED", "WITHDRAWN"].includes(input.status)) {
    inputError("INVALID_STATUS", "解決または取り下げを選択してください。");
  }
  const note = input.resolutionNote?.trim() || null;
  if (note && note.length > 500) {
    inputError("INVALID_NOTE", "対応メモは500文字以内にしてください。");
  }
  if (input.status === "RESOLVED" && !note) {
    inputError("INVALID_NOTE", "解決時は対応メモを入力してください。");
  }
  return prisma.$transaction(async (tx) => {
    const dispute = await tx.trustDispute.findFirst({
      where: { id: disputeId, organizationId },
    });
    if (!dispute) {
      inputError("NOT_FOUND", "異議申し立てが見つかりません。");
    }
    if (dispute.status !== "OPEN") {
      inputError("ALREADY_CLOSED", "この異議はすでに終了しています。");
    }
    // 取り下げは申立者本人のみ、解決はEDITOR以上（双方の合意形成は運用で行う）
    if (input.status === "WITHDRAWN" && dispute.createdById !== userId) {
      inputError("FORBIDDEN", "取り下げは申立者本人のみ実行できます。");
    }
    // 解決と取り下げが同時に行われた場合に後着で上書きされないよう、OPENの場合のみ更新する条件付き更新にする
    const closeResult = await tx.trustDispute.updateMany({
      where: { id: dispute.id, status: "OPEN" },
      data: {
        status: input.status as "RESOLVED" | "WITHDRAWN",
        resolutionNote: note,
        resolvedAt: new Date(),
      },
    });
    if (closeResult.count === 0) {
      inputError("ALREADY_CLOSED", "この異議はすでに終了しています。");
    }
    const updated = await tx.trustDispute.findUniqueOrThrow({ where: { id: dispute.id } });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "trust_dispute.closed",
        entityType: "trust_dispute",
        entityId: dispute.id,
        metadata: {
          before: { status: dispute.status },
          after: { status: updated.status, resolutionNote: note },
        },
      },
      tx,
    );
    return updated;
  });
}

// 信用プロフィール: スコア化せず、種類×評価者種別の件数のみを集計する
export async function getTrustProfile(
  userId: string,
  organizationId: string,
  subjectUserId: string,
) {
  await requireOrganizationAccess(userId, organizationId, "VIEWER");
  const events = await prisma.trustEvent.findMany({
    where: { organizationId, subjectUserId },
    orderBy: { occurredOn: "desc" },
    include: {
      evaluator: { select: { email: true } },
      outcome: { select: { id: true, title: true } },
      disputes: {
        orderBy: { createdAt: "desc" },
        include: { createdBy: { select: { email: true } } },
      },
    },
  });
  const subject = await prisma.user.findUnique({
    where: { id: subjectUserId },
    select: { email: true, name: true },
  });
  const counts: Record<string, { SELF: number; THIRD_PARTY: number }> = {};
  for (const category of ["EXECUTION", "EXPERTISE", "JUDGMENT", "COOPERATION", "VERIFICATION"]) {
    counts[category] = { SELF: 0, THIRD_PARTY: 0 };
  }
  for (const event of events) {
    counts[event.category][event.evaluatorKind] += 1;
  }
  return { events, counts, subject };
}

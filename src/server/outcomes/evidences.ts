import { Prisma } from "@prisma/client";
import type { OutcomeEvidenceKind, OutcomeLinkRelation } from "@prisma/client";
import { recordAuditEvent } from "@/server/audit";
import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";
import { AccountingInputError } from "@/server/accounting/validation";

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

export const evidenceKindLabels: Record<OutcomeEvidenceKind, string> = {
  LINK: "リンク",
  DOCUMENT: "文書メモ",
  MEASUREMENT: "数値記録",
};

export const linkRelationLabels: Record<OutcomeLinkRelation, string> = {
  USED_BY: "利用先",
  PROPAGATED_TO: "波及先",
};

function normalizeDate(value: string | undefined): Date {
  if (!value?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    inputError("INVALID_DATE", "記録日はYYYY-MM-DD形式で入力してください。");
  }
  const date = new Date(`${value.trim()}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    inputError("INVALID_DATE", "記録日が不正です。");
  }
  return date;
}

async function requireOutcome(
  tx: Prisma.TransactionClient,
  organizationId: string,
  outcomeId: string,
) {
  const outcome = await tx.outcome.findFirst({
    where: { id: outcomeId, organizationId },
    select: { id: true, isActive: true },
  });
  if (!outcome) {
    inputError("NOT_FOUND", "成果が見つかりません。");
  }
  if (!outcome.isActive) {
    inputError("INACTIVE_OUTCOME", "無効化された成果には追加できません。");
  }
  return outcome;
}

export async function addOutcomeEvidence(
  userId: string,
  organizationId: string,
  outcomeId: string,
  input: { kind: string; content: string; url?: string; recordedOn: string },
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  if (!["LINK", "DOCUMENT", "MEASUREMENT"].includes(input.kind)) {
    inputError("INVALID_KIND", "証拠の種類を選択してください。");
  }
  const content = input.content.trim();
  if (!content) {
    inputError("INVALID_CONTENT", "証拠の内容を入力してください。");
  }
  if (content.length > 500) {
    inputError("INVALID_CONTENT", "内容は500文字以内にしてください。");
  }
  let url = input.url?.trim() || null;
  if (url) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      inputError("INVALID_URL", "URLの形式が不正です。");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      inputError("INVALID_URL", "URLはhttpまたはhttpsで入力してください。");
    }
    // ブラウザで相対パスとして解釈されないよう正規化して保存する
    // （例: "https:example.com/x" はそのままだとアプリ内パスに遷移する）
    url = parsed.href;
  }
  if (input.kind === "LINK" && !url) {
    inputError("INVALID_URL", "リンクの場合はURLを入力してください。");
  }
  const recordedOn = normalizeDate(input.recordedOn);
  return prisma.$transaction(async (tx) => {
    await requireOutcome(tx, organizationId, outcomeId);
    const evidence = await tx.outcomeEvidence.create({
      data: {
        outcomeId,
        kind: input.kind as OutcomeEvidenceKind,
        content,
        url,
        recordedOn,
        createdById: userId,
      },
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome_evidence.created",
        entityType: "outcome_evidence",
        entityId: evidence.id,
        metadata: {
          after: {
            outcomeId,
            kind: evidence.kind,
            content: evidence.content,
            url: evidence.url,
            recordedOn: evidence.recordedOn.toISOString().slice(0, 10),
          },
        },
      },
      tx,
    );
    return evidence;
  });
}

export async function removeOutcomeEvidence(
  userId: string,
  organizationId: string,
  evidenceId: string,
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  return prisma.$transaction(async (tx) => {
    const evidence = await tx.outcomeEvidence.findFirst({
      where: { id: evidenceId, outcome: { organizationId } },
      include: { outcome: { select: { isActive: true } } },
    });
    if (!evidence) {
      inputError("NOT_FOUND", "証拠が見つかりません。");
    }
    await tx.outcomeEvidence.delete({ where: { id: evidence.id } });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome_evidence.deleted",
        entityType: "outcome_evidence",
        entityId: evidence.id,
        metadata: {
          before: {
            outcomeId: evidence.outcomeId,
            kind: evidence.kind,
            content: evidence.content,
            url: evidence.url,
            recordedOn: evidence.recordedOn.toISOString().slice(0, 10),
          },
        },
      },
      tx,
    );
  });
}

export async function addOutcomeLink(
  userId: string,
  organizationId: string,
  outcomeId: string,
  input: { relation: string; departmentId?: string; projectId?: string; note?: string },
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  if (!["USED_BY", "PROPAGATED_TO"].includes(input.relation)) {
    inputError("INVALID_RELATION", "関係の種類を選択してください。");
  }
  const departmentId = input.departmentId?.trim() || null;
  const projectId = input.projectId?.trim() || null;
  if ((departmentId ? 1 : 0) + (projectId ? 1 : 0) !== 1) {
    inputError("INVALID_TARGET", "部門またはプロジェクトのどちらか一方を選択してください。");
  }
  return prisma.$transaction(async (tx) => {
    await requireOutcome(tx, organizationId, outcomeId);
    if (departmentId) {
      const department = await tx.department.findFirst({
        where: { id: departmentId, organizationId },
        select: { id: true },
      });
      if (!department) {
        inputError("INVALID_DEPARTMENT", "部門が見つかりません。");
      }
    }
    if (projectId) {
      const project = await tx.project.findFirst({
        where: { id: projectId, organizationId },
        select: { id: true },
      });
      if (!project) {
        inputError("INVALID_PROJECT", "プロジェクトが見つかりません。");
      }
    }
    const duplicate = await tx.outcomeLink.findFirst({
      where: {
        outcomeId,
        departmentId,
        projectId,
        relation: input.relation as OutcomeLinkRelation,
      },
    });
    if (duplicate) {
      inputError("DUPLICATE_LINK", "同じ関係がすでに登録されています。");
    }
    let link;
    try {
      link = await tx.outcomeLink.create({
        data: {
          outcomeId,
          departmentId,
          projectId,
          relation: input.relation as OutcomeLinkRelation,
          note: input.note?.trim() ? input.note.trim().slice(0, 200) : null,
        },
      });
    } catch (error) {
      // 並行登録で部分一意インデックスに衝突した場合も重複として扱う
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        inputError("DUPLICATE_LINK", "同じ関係がすでに登録されています。");
      }
      throw error;
    }
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome_link.created",
        entityType: "outcome_link",
        entityId: link.id,
        metadata: {
          after: { outcomeId, departmentId, projectId, relation: link.relation, note: link.note },
        },
      },
      tx,
    );
    return link;
  });
}

export async function removeOutcomeLink(userId: string, organizationId: string, linkId: string) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  return prisma.$transaction(async (tx) => {
    const link = await tx.outcomeLink.findFirst({
      where: { id: linkId, outcome: { organizationId } },
    });
    if (!link) {
      inputError("NOT_FOUND", "関係が見つかりません。");
    }
    await tx.outcomeLink.delete({ where: { id: link.id } });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome_link.deleted",
        entityType: "outcome_link",
        entityId: link.id,
        metadata: {
          before: {
            outcomeId: link.outcomeId,
            departmentId: link.departmentId,
            projectId: link.projectId,
            relation: link.relation,
            note: link.note,
          },
        },
      },
      tx,
    );
  });
}

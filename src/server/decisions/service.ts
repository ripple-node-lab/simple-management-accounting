import { recordAuditEvent } from "@/server/audit";
import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";
import { AccountingInputError } from "@/server/accounting/validation";

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

// 判断記録: 予実・採算・成果・信用などの情報を参照した利用者の判断を根拠つきで残す。
// 判断そのものは利用者に委ねられ、システムは自動で決定しない（構想書）。
export async function addDecisionRecord(
  userId: string,
  organizationId: string,
  input: {
    title: string;
    decision: string;
    rationale: string;
    referenceNote?: string;
    outcomeId?: string;
    decidedOn: string;
  },
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  // ブラウザのmaxLengthは改行を1文字として数えるが送信時はCRLF2文字になるため、
  // 画面の上限内で入力された内容が拒否されないようLFに正規化してから検証・保存する
  const normalizeNewlines = (value: string) => value.replace(/\r\n/g, "\n");
  const title = normalizeNewlines(input.title).trim();
  if (!title || title.length > 100) {
    inputError("INVALID_TITLE", "タイトルを100文字以内で入力してください。");
  }
  const decision = normalizeNewlines(input.decision).trim();
  if (!decision || decision.length > 1000) {
    inputError("INVALID_DECISION", "判断の内容を1000文字以内で入力してください。");
  }
  const rationale = normalizeNewlines(input.rationale).trim();
  if (!rationale || rationale.length > 1000) {
    inputError("INVALID_RATIONALE", "根拠を1000文字以内で入力してください。");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.decidedOn.trim())) {
    inputError("INVALID_DATE", "判断日はYYYY-MM-DD形式で入力してください。");
  }
  const decidedOn = new Date(`${input.decidedOn.trim()}T00:00:00.000Z`);
  if (Number.isNaN(decidedOn.getTime())) {
    inputError("INVALID_DATE", "判断日が不正です。");
  }
  const referenceNoteRaw = input.referenceNote ? normalizeNewlines(input.referenceNote).trim() : "";
  const referenceNote = referenceNoteRaw ? referenceNoteRaw.slice(0, 500) : null;
  return prisma.$transaction(async (tx) => {
    const outcomeId = input.outcomeId?.trim() || null;
    if (outcomeId) {
      const outcome = await tx.outcome.findFirst({
        where: { id: outcomeId, organizationId },
        select: { id: true },
      });
      if (!outcome) {
        inputError("INVALID_OUTCOME", "関連する成果が見つかりません。");
      }
    }
    const record = await tx.decisionRecord.create({
      data: {
        organizationId,
        title,
        decision,
        rationale,
        referenceNote,
        outcomeId,
        decidedOn,
        decidedById: userId,
      },
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "decision_record.created",
        entityType: "decision_record",
        entityId: record.id,
        metadata: {
          after: { title, decidedOn: decidedOn.toISOString().slice(0, 10), outcomeId },
        },
      },
      tx,
    );
    return record;
  });
}

export async function listDecisionRecords(userId: string, organizationId: string) {
  await requireOrganizationAccess(userId, organizationId, "VIEWER");
  return prisma.decisionRecord.findMany({
    where: { organizationId },
    orderBy: { decidedOn: "desc" },
    include: {
      decidedBy: { select: { email: true, name: true } },
      outcome: { select: { id: true, title: true } },
    },
  });
}

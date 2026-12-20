import { Prisma } from "@prisma/client";
import type { EvaluationAxis, EvaluationRating, EvaluatorKind } from "@prisma/client";
import { recordAuditEvent } from "@/server/audit";
import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";
import { AccountingInputError } from "@/server/accounting/validation";

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

export const evaluationAxisLabels: Record<EvaluationAxis, string> = {
  ORIGINALITY: "独自性",
  REUSABILITY: "再利用可能性",
  STRATEGIC_IMPORTANCE: "戦略的重要性",
  OTHER: "その他",
};

export const evaluationRatingLabels: Record<EvaluationRating, string> = {
  LOW: "低",
  MEDIUM: "中",
  HIGH: "高",
};

export const evaluatorKindLabels: Record<EvaluatorKind, string> = {
  SELF: "自己評価",
  THIRD_PARTY: "第三者評価",
};

function normalizeDate(value: string | undefined, label: string): Date {
  if (!value?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    inputError("INVALID_DATE", `${label}はYYYY-MM-DD形式で入力してください。`);
  }
  const date = new Date(`${value.trim()}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    inputError("INVALID_DATE", `${label}が不正です。`);
  }
  return date;
}

async function requireActiveOutcome(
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

// 定量指標の値は金額ではないため、桁区切りコンマの除去やゼロ拒否を行わない専用の検証を使う。
// （金額用パーサでは "1,5" が 15 に化け、実測値 0 が登録できなかった）
function parseMetricValue(value: string): Prisma.Decimal {
  const normalized = value
    .trim()
    .replace(/[０-９]/g, (character) => String(character.charCodeAt(0) - 0xff10))
    .replace(/．/g, ".");
  if (!/^-?\d+(\.\d{1,4})?$/.test(normalized)) {
    inputError(
      "INVALID_VALUE",
      "値は小数第4位までの数値で入力してください（桁区切りコンマは使えません）。",
    );
  }
  // Decimal(19,4) に収まるよう整数部15桁までに制限し、DBエラーではなく入力エラーにする
  const integerDigits = normalized
    .replace(/^-/, "")
    .split(".")[0]
    .replace(/^0+(?=\d)/, "");
  if (integerDigits.length > 15) {
    inputError("INVALID_VALUE", "値は整数部15桁以内で入力してください。");
  }
  return new Prisma.Decimal(normalized);
}

export async function addOutcomeMetric(
  userId: string,
  organizationId: string,
  outcomeId: string,
  input: { name: string; unit: string; period: string; value: string; note?: string },
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  const name = input.name.trim();
  if (!name || name.length > 50) {
    inputError("INVALID_NAME", "指標名を50文字以内で入力してください。");
  }
  const unit = input.unit.trim();
  if (!unit || unit.length > 20) {
    inputError("INVALID_UNIT", "単位を20文字以内で入力してください。");
  }
  if (!/^\d{4}-\d{2}$/.test(input.period.trim())) {
    inputError("INVALID_PERIOD", "対象月はYYYY-MM形式で入力してください。");
  }
  const value = parseMetricValue(input.value);
  const period = input.period.trim();
  return prisma.$transaction(async (tx) => {
    await requireActiveOutcome(tx, organizationId, outcomeId);
    const duplicate = await tx.outcomeMetric.findFirst({
      where: { outcomeId, name, unit, period },
    });
    if (duplicate) {
      inputError("DUPLICATE_METRIC", "同じ指標・単位・月の記録がすでにあります。");
    }
    const metric = await tx.outcomeMetric.create({
      data: {
        outcomeId,
        name,
        unit,
        period,
        value,
        note: input.note?.trim() ? input.note.trim().slice(0, 200) : null,
        createdById: userId,
      },
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome_metric.created",
        entityType: "outcome_metric",
        entityId: metric.id,
        metadata: {
          after: { outcomeId, name, unit, period, value: value.toString() },
        },
      },
      tx,
    );
    return metric;
  });
}

export async function removeOutcomeMetric(
  userId: string,
  organizationId: string,
  metricId: string,
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  return prisma.$transaction(async (tx) => {
    const metric = await tx.outcomeMetric.findFirst({
      where: { id: metricId, outcome: { organizationId } },
      include: { outcome: { select: { isActive: true } } },
    });
    if (!metric) {
      inputError("NOT_FOUND", "指標が見つかりません。");
    }
    if (!metric.outcome.isActive) {
      inputError("INACTIVE_OUTCOME", "無効化された成果の記録は削除できません。");
    }
    await tx.outcomeMetric.delete({ where: { id: metric.id } });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome_metric.deleted",
        entityType: "outcome_metric",
        entityId: metric.id,
        metadata: {
          before: {
            outcomeId: metric.outcomeId,
            name: metric.name,
            unit: metric.unit,
            period: metric.period,
            value: metric.value.toString(),
            note: metric.note,
          },
        },
      },
      tx,
    );
  });
}

export async function addOutcomeEvaluation(
  userId: string,
  organizationId: string,
  outcomeId: string,
  input: {
    axis: string;
    rating: string;
    rationale: string;
    evaluatedOn: string;
    evaluatorKind: string;
    evaluatorName?: string;
  },
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  if (!["ORIGINALITY", "REUSABILITY", "STRATEGIC_IMPORTANCE", "OTHER"].includes(input.axis)) {
    inputError("INVALID_AXIS", "評価軸を選択してください。");
  }
  if (!["LOW", "MEDIUM", "HIGH"].includes(input.rating)) {
    inputError("INVALID_RATING", "評価を選択してください。");
  }
  if (!["SELF", "THIRD_PARTY"].includes(input.evaluatorKind)) {
    inputError("INVALID_EVALUATOR_KIND", "評価者の種別を選択してください。");
  }
  const rationale = input.rationale.trim();
  if (!rationale) {
    inputError("INVALID_RATIONALE", "評価の根拠を入力してください。");
  }
  if (rationale.length > 500) {
    inputError("INVALID_RATIONALE", "根拠は500文字以内にしてください。");
  }
  const evaluatedOn = normalizeDate(input.evaluatedOn, "評価日");
  // 第三者評価では実際の評価者を記録する（入力担当者と評価者は別）（自己評価では記録者自身なので不要）
  const evaluatorName = input.evaluatorName?.trim() || null;
  if (input.evaluatorKind === "THIRD_PARTY" && !evaluatorName) {
    inputError("INVALID_EVALUATOR_NAME", "第三者評価の場合は評価者の名前を入力してください。");
  }
  if (evaluatorName && evaluatorName.length > 100) {
    inputError("INVALID_EVALUATOR_NAME", "評価者の名前は100文字以内にしてください。");
  }
  return prisma.$transaction(async (tx) => {
    await requireActiveOutcome(tx, organizationId, outcomeId);
    const evaluation = await tx.outcomeEvaluation.create({
      data: {
        outcomeId,
        axis: input.axis as EvaluationAxis,
        rating: input.rating as EvaluationRating,
        rationale,
        evaluatedOn,
        evaluatorId: userId,
        evaluatorKind: input.evaluatorKind as EvaluatorKind,
        evaluatorName: input.evaluatorKind === "THIRD_PARTY" ? evaluatorName : null,
      },
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome_evaluation.created",
        entityType: "outcome_evaluation",
        entityId: evaluation.id,
        metadata: {
          after: {
            outcomeId,
            axis: evaluation.axis,
            rating: evaluation.rating,
            evaluatorKind: evaluation.evaluatorKind,
            evaluatorName: evaluation.evaluatorName,
            evaluatedOn: evaluation.evaluatedOn.toISOString().slice(0, 10),
          },
        },
      },
      tx,
    );
    return evaluation;
  });
}

export async function removeOutcomeEvaluation(
  userId: string,
  organizationId: string,
  evaluationId: string,
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  return prisma.$transaction(async (tx) => {
    const evaluation = await tx.outcomeEvaluation.findFirst({
      where: { id: evaluationId, outcome: { organizationId } },
      include: { outcome: { select: { isActive: true } } },
    });
    if (!evaluation) {
      inputError("NOT_FOUND", "評価が見つかりません。");
    }
    if (!evaluation.outcome.isActive) {
      inputError("INACTIVE_OUTCOME", "無効化された成果の記録は削除できません。");
    }
    await tx.outcomeEvaluation.delete({ where: { id: evaluation.id } });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome_evaluation.deleted",
        entityType: "outcome_evaluation",
        entityId: evaluation.id,
        metadata: {
          before: {
            outcomeId: evaluation.outcomeId,
            axis: evaluation.axis,
            rating: evaluation.rating,
            rationale: evaluation.rationale,
            evaluatedOn: evaluation.evaluatedOn.toISOString().slice(0, 10),
            evaluatorKind: evaluation.evaluatorKind,
            evaluatorName: evaluation.evaluatorName,
          },
        },
      },
      tx,
    );
  });
}

// 評価を四半期（会計年度開始月に依存しない暦四半期）へグループ化する
export function quarterKeyOf(date: Date): string {
  const year = date.getUTCFullYear();
  const quarter = Math.floor(date.getUTCMonth() / 3) + 1;
  return `${year}Q${quarter}`;
}

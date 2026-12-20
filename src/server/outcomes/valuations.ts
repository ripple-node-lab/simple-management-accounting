import { Prisma } from "@prisma/client";
import type { ValuationMethod, ValuationUncertainty } from "@prisma/client";
import { recordAuditEvent } from "@/server/audit";
import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";
import { AccountingInputError, normalizeDecimalInput } from "@/server/accounting/validation";

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

export const valuationMethodLabels: Record<ValuationMethod, string> = {
  COST_SAVING: "コスト削減換算",
  MARKET_PRICE: "市場価格参照",
  REPLACEMENT_COST: "代替コスト換算",
  OTHER: "その他",
};

export const valuationUncertaintyLabels: Record<ValuationUncertainty, string> = {
  LOW: "不確実性: 低",
  MEDIUM: "不確実性: 中",
  HIGH: "不確実性: 高",
};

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

// 参考換算: 前提・方法・不確実性を明示した参考値であり、確定の金銭価値ではない。
// 収支・予算・採算などの金銭集計には一切混入させない。
export async function addOutcomeValuation(
  userId: string,
  organizationId: string,
  outcomeId: string,
  input: {
    method: string;
    amount: string;
    currency?: string;
    assumptions: string;
    uncertainty: string;
    valuedOn: string;
  },
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  if (!["COST_SAVING", "MARKET_PRICE", "REPLACEMENT_COST", "OTHER"].includes(input.method)) {
    inputError("INVALID_METHOD", "換算方法を選択してください。");
  }
  if (!["LOW", "MEDIUM", "HIGH"].includes(input.uncertainty)) {
    inputError("INVALID_UNCERTAINTY", "不確実性を選択してください。");
  }
  const assumptions = input.assumptions.trim();
  if (!assumptions) {
    inputError("INVALID_ASSUMPTIONS", "換算の前提を入力してください。");
  }
  if (assumptions.length > 500) {
    inputError("INVALID_ASSUMPTIONS", "前提は500文字以内にしてください。");
  }
  // 換算結果は0になりうる（取引の金額パーサは0を拒否するため専用に検証する）
  const normalizedAmount = normalizeDecimalInput(input.amount);
  if (!/^-?\d+(\.\d{1,4})?$/.test(normalizedAmount)) {
    inputError("INVALID_AMOUNT", "換算額は小数第4位までの数値で入力してください。");
  }
  const amount = new Prisma.Decimal(normalizedAmount);
  if (amount.isNegative()) {
    inputError("INVALID_AMOUNT", "換算額は0以上で入力してください。");
  }
  if (amount.gt(new Prisma.Decimal("999999999999999.9999"))) {
    inputError("AMOUNT_TOO_LARGE", "換算額が大きすぎます。");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.valuedOn.trim())) {
    inputError("INVALID_DATE", "換算日はYYYY-MM-DD形式で入力してください。");
  }
  const valuedOn = new Date(`${input.valuedOn.trim()}T00:00:00.000Z`);
  if (Number.isNaN(valuedOn.getTime())) {
    inputError("INVALID_DATE", "換算日が不正です。");
  }
  const currency = input.currency?.trim() ? input.currency.trim().slice(0, 3).toUpperCase() : "JPY";
  return prisma.$transaction(async (tx) => {
    await requireActiveOutcome(tx, organizationId, outcomeId);
    const valuation = await tx.outcomeValuation.create({
      data: {
        outcomeId,
        method: input.method as ValuationMethod,
        amount,
        currency,
        assumptions,
        uncertainty: input.uncertainty as ValuationUncertainty,
        valuedOn,
        createdById: userId,
      },
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome_valuation.created",
        entityType: "outcome_valuation",
        entityId: valuation.id,
        metadata: {
          after: {
            outcomeId,
            method: valuation.method,
            amount: amount.toString(),
            currency,
            uncertainty: valuation.uncertainty,
            valuedOn: valuation.valuedOn.toISOString().slice(0, 10),
          },
        },
      },
      tx,
    );
    return valuation;
  });
}

export async function removeOutcomeValuation(
  userId: string,
  organizationId: string,
  valuationId: string,
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  return prisma.$transaction(async (tx) => {
    const valuation = await tx.outcomeValuation.findFirst({
      where: { id: valuationId, outcome: { organizationId } },
      include: { outcome: { select: { isActive: true } } },
    });
    if (!valuation) {
      inputError("NOT_FOUND", "参考換算が見つかりません。");
    }
    if (!valuation.outcome.isActive) {
      inputError("INACTIVE_OUTCOME", "無効化された成果の記録は削除できません。");
    }
    await tx.outcomeValuation.delete({ where: { id: valuation.id } });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome_valuation.deleted",
        entityType: "outcome_valuation",
        entityId: valuation.id,
        metadata: {
          before: {
            outcomeId: valuation.outcomeId,
            method: valuation.method,
            amount: valuation.amount.toString(),
            currency: valuation.currency,
            uncertainty: valuation.uncertainty,
            valuedOn: valuation.valuedOn.toISOString().slice(0, 10),
            assumptions: valuation.assumptions,
          },
        },
      },
      tx,
    );
  });
}

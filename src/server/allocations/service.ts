import { Prisma } from "@prisma/client";
import { AccountingInputError } from "@/server/accounting/validation";
import { parseMoneyInput } from "@/server/accounting/validation";
import { resolveDepartment, resolveProject } from "@/server/management-units/service";
import { recordAuditEvent } from "@/server/audit";
import { requireOrganizationAccess } from "@/server/rbac";
import { prisma } from "@/server/db/prisma";

export type AllocationInput = {
  departmentId: string | null;
  projectId: string | null;
  amount: string;
};

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

function pairKey(input: { departmentId: string | null; projectId: string | null }): string {
  return `${input.departmentId ?? ""}/${input.projectId ?? ""}`;
}

export function normalizeAllocationInputs(inputs: AllocationInput[]): {
  departmentId: string | null;
  projectId: string | null;
  amount: Prisma.Decimal;
}[] {
  const seenPairs = new Set<string>();
  return inputs.map((input) => {
    if (!input.departmentId && !input.projectId) {
      inputError(
        "ALLOCATION_TARGET_REQUIRED",
        "配賦先として部門またはプロジェクトのどちらかを選択してください。",
      );
    }
    const key = pairKey(input);
    if (seenPairs.has(key)) {
      inputError(
        "DUPLICATE_ALLOCATION_TARGET",
        "同じ部門・プロジェクトの組合せの配賦行が重複しています。金額を1行にまとめてください。",
      );
    }
    seenPairs.add(key);
    let amount: Prisma.Decimal;
    try {
      amount = parseMoneyInput(input.amount);
    } catch {
      inputError(
        "INVALID_AMOUNT",
        "配賦額は0より大きい数値（小数点以下4桁まで）で入力してください。",
      );
    }
    if (!amount.isPositive() || amount.isZero()) {
      inputError("INVALID_AMOUNT", "配賦額は0より大きい金額にしてください。");
    }
    return { departmentId: input.departmentId, projectId: input.projectId, amount };
  });
}

export async function saveTransactionAllocations(
  userId: string,
  organizationId: string,
  transactionId: string,
  inputs: AllocationInput[],
): Promise<{ savedCount: number; unallocated: Prisma.Decimal }> {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  const normalized = normalizeAllocationInputs(inputs);

  return prisma.$transaction(async (tx) => {
    // 同じ明細への同時保存を直列化するため、親明細の行ロックを先に取る。
    // これがないと双方が相手の配賦行を削除しないままinsertし、合計が明細金額を超えうる。
    await tx.$executeRaw`SELECT id FROM "Transaction" WHERE id = ${transactionId} AND "organizationId" = ${organizationId} FOR UPDATE`;
    const transaction = await tx.transaction.findFirst({
      where: { id: transactionId, organizationId },
      include: { allocations: true },
    });
    if (!transaction) {
      inputError("TRANSACTION_NOT_FOUND", "対象の明細が見つかりません。");
    }

    const existingPairs = new Set(
      transaction.allocations.map(
        (allocation) => `${allocation.departmentId ?? ""}/${allocation.projectId ?? ""}`,
      ),
    );
    for (const input of normalized) {
      const pair = `${input.departmentId ?? ""}/${input.projectId ?? ""}`;
      // 無効化済みの配賦先は既存行の維持のみ許可し、新しい組合せへの追加は拒否する
      const isExistingPair = existingPairs.has(pair);
      if (input.departmentId) {
        await resolveDepartment(tx, organizationId, input.departmentId, {
          allowInactive: isExistingPair,
        });
      }
      if (input.projectId) {
        await resolveProject(tx, organizationId, input.projectId, {
          allowInactive: isExistingPair,
        });
      }
    }

    const transactionAmount = new Prisma.Decimal(transaction.amount.toString());
    const total = normalized.reduce((sum, input) => sum.plus(input.amount), new Prisma.Decimal(0));
    if (total.greaterThan(transactionAmount)) {
      inputError(
        "ALLOCATION_EXCEEDS_AMOUNT",
        `配賦額の合計が明細金額を超えています。明細金額以内に収めてください。`,
      );
    }

    const before = transaction.allocations.map((allocation) => ({
      departmentId: allocation.departmentId,
      projectId: allocation.projectId,
      amount: allocation.amount.toString(),
    }));
    const after = normalized.map((input) => ({
      departmentId: input.departmentId,
      projectId: input.projectId,
      amount: input.amount.toString(),
    }));
    const unchanged =
      before.length === after.length &&
      before.every((entry) =>
        after.some(
          (candidate) =>
            candidate.departmentId === entry.departmentId &&
            candidate.projectId === entry.projectId &&
            candidate.amount === entry.amount,
        ),
      );

    if (!unchanged) {
      await tx.transactionAllocation.deleteMany({ where: { transactionId: transaction.id } });
      if (normalized.length > 0) {
        await tx.transactionAllocation.createMany({
          data: normalized.map((input) => ({
            organizationId,
            transactionId: transaction.id,
            departmentId: input.departmentId,
            projectId: input.projectId,
            amount: input.amount,
          })),
        });
      }
      await recordAuditEvent(
        {
          organizationId,
          actorUserId: userId,
          action: "transaction.allocations_updated",
          entityType: "transaction",
          entityId: transaction.id,
          metadata: { before, after },
        },
        tx,
      );
    }

    return { savedCount: normalized.length, unallocated: transactionAmount.minus(total) };
  });
}

export async function listTransactionAllocations(organizationId: string, transactionId: string) {
  return prisma.transactionAllocation.findMany({
    where: { organizationId, transactionId },
    include: { department: true, project: true },
    orderBy: { createdAt: "asc" },
  });
}

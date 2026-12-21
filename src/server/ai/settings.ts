import type { AiDataScope } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { recordAuditEvent } from "@/server/audit";
import { requireOrganizationAccess } from "@/server/rbac";
import { AccountingInputError } from "@/server/accounting/validation";
import { AiError } from "@/server/ai/client";

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

export const aiDataScopeLabels: Record<AiDataScope, string> = {
  MINIMAL: "最小（集計値のみ）",
  STANDARD: "標準（自由記述を含む）",
};

export async function getAiSettings(userId: string, organizationId: string) {
  await requireOrganizationAccess(userId, organizationId, "VIEWER");
  const settings = await prisma.organizationAiSettings.findUnique({
    where: { organizationId },
  });
  return {
    aiEnabled: settings?.aiEnabled ?? false,
    dataScope: (settings?.dataScope ?? "MINIMAL") as AiDataScope,
  };
}

export async function updateAiSettings(
  userId: string,
  organizationId: string,
  input: { aiEnabled: boolean; dataScope: string },
) {
  await requireOrganizationAccess(userId, organizationId, "ADMIN");
  if (!["MINIMAL", "STANDARD"].includes(input.dataScope)) {
    inputError("INVALID_SCOPE", "送信範囲を選択してください。");
  }
  return prisma.$transaction(async (tx) => {
    // 同時保存で両方が同じ旧設定を「変更前」として記録する競合を防ぐため、組織行をロックして直列化する
    await tx.$executeRaw`SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR UPDATE`;
    const before = await tx.organizationAiSettings.findUnique({ where: { organizationId } });
    const settings = await tx.organizationAiSettings.upsert({
      where: { organizationId },
      create: {
        organizationId,
        aiEnabled: input.aiEnabled,
        dataScope: input.dataScope as AiDataScope,
      },
      update: {
        aiEnabled: input.aiEnabled,
        dataScope: input.dataScope as AiDataScope,
      },
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "ai_settings.updated",
        entityType: "organization_ai_settings",
        entityId: settings.id,
        metadata: {
          before: before ? { aiEnabled: before.aiEnabled, dataScope: before.dataScope } : null,
          after: { aiEnabled: settings.aiEnabled, dataScope: settings.dataScope },
        },
      },
      tx,
    );
    return settings;
  });
}

// AI機能の利用前に必ずこの検査を通す。無効な組織では外部送信を一切行わない
export async function requireAiEnabled(
  userId: string,
  organizationId: string,
): Promise<{ dataScope: AiDataScope }> {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  const settings = await prisma.organizationAiSettings.findUnique({
    where: { organizationId },
  });
  if (!settings?.aiEnabled) {
    throw new AiError(
      "AI_DISABLED",
      "この組織ではAI機能が無効です。AI設定で有効化すると利用できます。",
    );
  }
  return { dataScope: settings.dataScope };
}

import { Prisma } from "@prisma/client";
import type { Outcome } from "@prisma/client";
import { recordAuditEvent } from "@/server/audit";
import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";
import { AccountingInputError, formatDateValue } from "@/server/accounting/validation";
import {
  normalizeOutcomeInput,
  normalizeOutcomeStatus,
  type OutcomeInput,
} from "@/server/outcomes/validation";

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

function outcomeSnapshot(outcome: Outcome): Prisma.InputJsonValue {
  return {
    title: outcome.title,
    description: outcome.description,
    kind: outcome.kind,
    status: outcome.status,
    originDepartmentId: outcome.originDepartmentId,
    originProjectId: outcome.originProjectId,
    startedOn: outcome.startedOn ? formatDateValue(outcome.startedOn) : null,
    completedOn: outcome.completedOn ? formatDateValue(outcome.completedOn) : null,
    isActive: outcome.isActive,
  };
}

async function validateOrigin(
  tx: Prisma.TransactionClient,
  organizationId: string,
  originDepartmentId: string | null,
  originProjectId: string | null,
  current?: { originDepartmentId: string | null; originProjectId: string | null },
): Promise<void> {
  if (originDepartmentId) {
    const department = await tx.department.findFirst({
      where: { id: originDepartmentId, organizationId },
      select: { isActive: true },
    });
    if (!department) {
      inputError("INVALID_DEPARTMENT", "発生元の部門が見つかりません。");
    }
    // 既存のひも付けは維持できる。新規に無効な部門を指定する場合だけ拒否する
    const unchangedDepartment = current?.originDepartmentId === originDepartmentId;
    if (!department.isActive && !unchangedDepartment) {
      inputError("INACTIVE_DEPARTMENT", "無効化された部門は発生元に指定できません。");
    }
  }
  if (originProjectId) {
    const project = await tx.project.findFirst({
      where: { id: originProjectId, organizationId },
      select: { isActive: true },
    });
    if (!project) {
      inputError("INVALID_PROJECT", "発生元のプロジェクトが見つかりません。");
    }
    const unchangedProject = current?.originProjectId === originProjectId;
    if (!project.isActive && !unchangedProject) {
      inputError("INACTIVE_PROJECT", "無効化されたプロジェクトは発生元に指定できません。");
    }
  }
}

export async function createOutcome(userId: string, organizationId: string, input: OutcomeInput) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  const normalized = normalizeOutcomeInput(input);
  return prisma.$transaction(async (tx) => {
    await validateOrigin(
      tx,
      organizationId,
      normalized.originDepartmentId,
      normalized.originProjectId,
    );
    const outcome = await tx.outcome.create({
      data: {
        organizationId,
        title: normalized.title,
        description: normalized.description,
        kind: normalized.kind,
        originDepartmentId: normalized.originDepartmentId,
        originProjectId: normalized.originProjectId,
        startedOn: normalized.startedOn,
        completedOn: normalized.completedOn,
        createdById: userId,
      },
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome.created",
        entityType: "outcome",
        entityId: outcome.id,
        metadata: { after: outcomeSnapshot(outcome) },
      },
      tx,
    );
    return outcome;
  });
}

export async function updateOutcome(
  userId: string,
  organizationId: string,
  outcomeId: string,
  input: OutcomeInput,
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  const normalized = normalizeOutcomeInput(input);
  return prisma.$transaction(async (tx) => {
    const before = await tx.outcome.findFirst({ where: { id: outcomeId, organizationId } });
    if (!before) {
      inputError("NOT_FOUND", "成果が見つかりません。");
    }
    await validateOrigin(
      tx,
      organizationId,
      normalized.originDepartmentId,
      normalized.originProjectId,
      {
        originDepartmentId: before.originDepartmentId,
        originProjectId: before.originProjectId,
      },
    );
    const outcome = await tx.outcome.update({
      where: { id: before.id },
      data: {
        title: normalized.title,
        description: normalized.description,
        kind: normalized.kind,
        originDepartmentId: normalized.originDepartmentId,
        originProjectId: normalized.originProjectId,
        startedOn: normalized.startedOn,
        completedOn: normalized.completedOn,
      },
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome.updated",
        entityType: "outcome",
        entityId: outcome.id,
        metadata: { before: outcomeSnapshot(before), after: outcomeSnapshot(outcome) },
      },
      tx,
    );
    return outcome;
  });
}

export async function transitionOutcomeStatus(
  userId: string,
  organizationId: string,
  outcomeId: string,
  statusValue: string,
) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  const status = normalizeOutcomeStatus(statusValue);
  return prisma.$transaction(async (tx) => {
    const before = await tx.outcome.findFirst({ where: { id: outcomeId, organizationId } });
    if (!before) {
      inputError("NOT_FOUND", "成果が見つかりません。");
    }
    if (!before.isActive) {
      inputError("INACTIVE_OUTCOME", "無効化された成果の状態は変更できません。");
    }
    if (before.status === status) {
      return before;
    }
    // 読み取り後に無効化が確定していても書き込まないよう、条件付きで更新する
    const updated = await tx.outcome.updateMany({
      where: { id: before.id, isActive: true, status: before.status },
      data: { status },
    });
    if (updated.count === 0) {
      inputError("INACTIVE_OUTCOME", "無効化された成果の状態は変更できません。");
    }
    const outcome = await tx.outcome.findUniqueOrThrow({ where: { id: before.id } });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome.status_changed",
        entityType: "outcome",
        entityId: outcome.id,
        metadata: {
          before: { status: before.status },
          after: { status: outcome.status },
        },
      },
      tx,
    );
    return outcome;
  });
}

export async function inactivateOutcome(userId: string, organizationId: string, outcomeId: string) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  return prisma.$transaction(async (tx) => {
    const before = await tx.outcome.findFirst({ where: { id: outcomeId, organizationId } });
    if (!before) {
      inputError("NOT_FOUND", "成果が見つかりません。");
    }
    if (!before.isActive) {
      return before;
    }
    const outcome = await tx.outcome.update({
      where: { id: before.id },
      data: { isActive: false },
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "outcome.inactivated",
        entityType: "outcome",
        entityId: outcome.id,
        metadata: { before: outcomeSnapshot(before), after: outcomeSnapshot(outcome) },
      },
      tx,
    );
    return outcome;
  });
}

export async function listOutcomes(userId: string, organizationId: string) {
  await requireOrganizationAccess(userId, organizationId, "VIEWER");
  return prisma.outcome.findMany({
    where: { organizationId },
    orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
    include: {
      originDepartment: { select: { name: true } },
      originProject: { select: { name: true } },
    },
  });
}

export async function getOutcome(userId: string, organizationId: string, outcomeId: string) {
  await requireOrganizationAccess(userId, organizationId, "VIEWER");
  const outcome = await prisma.outcome.findFirst({
    where: { id: outcomeId, organizationId },
    include: {
      originDepartment: { select: { name: true } },
      originProject: { select: { name: true } },
      createdBy: { select: { email: true } },
      evidences: {
        orderBy: { recordedOn: "desc" },
        include: { createdBy: { select: { email: true } } },
      },
      links: {
        orderBy: { createdAt: "asc" },
        include: {
          department: { select: { name: true } },
          project: { select: { name: true } },
        },
      },
      metrics: {
        orderBy: [{ name: "asc" }, { period: "asc" }],
      },
      evaluations: {
        orderBy: { evaluatedOn: "desc" },
        include: { evaluator: { select: { email: true } } },
      },
      valuations: {
        orderBy: { valuedOn: "desc" },
      },
    },
  });
  if (!outcome) {
    inputError("NOT_FOUND", "成果が見つかりません。");
  }
  return outcome;
}

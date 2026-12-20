import type { AuditEvent, Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";

type AuditClient = Pick<PrismaClient, "auditEvent">;
type AuditAccessClient = Pick<PrismaClient, "auditEvent" | "membership">;

export type AuditEventInput = {
  organizationId: string;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue;
};

export async function recordAuditEvent(
  input: AuditEventInput,
  client: AuditClient = prisma,
): Promise<AuditEvent> {
  if (!input.action.trim() || !input.entityType.trim()) {
    throw new Error("Audit action and entityType must be non-empty");
  }

  return client.auditEvent.create({
    data: {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      metadata: input.metadata,
    },
  });
}

export async function listAuditEventsForOrganization(
  userId: string,
  organizationId: string,
  limit = 50,
  client: AuditAccessClient = prisma,
): Promise<AuditEvent[]> {
  await requireOrganizationAccess(userId, organizationId, "ADMIN", client);
  const normalizedLimit = Number.isFinite(limit) ? Math.trunc(limit) : 50;
  const take = Math.min(Math.max(normalizedLimit, 1), 100);

  return client.auditEvent.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    take,
  });
}

import { PrismaClient, type Role as PrismaRole } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { listAuditEventsForOrganization, recordAuditEvent } from "@/server/audit";
import { OrganizationAccessError, requireOrganizationAccess } from "@/server/rbac";
import type { Role } from "@/server/rbac/roles";

const prisma = new PrismaClient();
const runId = randomUUID();
const createdUserIds: string[] = [];
let organizationId = "";
let otherOrganizationId = "";
let ownerId = "";

const roleOrder = ["VIEWER", "EDITOR", "ADMIN", "OWNER"] as const;
const roleCases: Array<{ role: PrismaRole; minimum: Role; allowed: boolean }> = roleOrder.flatMap(
  (role) =>
    roleOrder.map((minimum) => ({
      role,
      minimum,
      allowed: roleOrder.indexOf(role) >= roleOrder.indexOf(minimum),
    })),
);

async function createUser(role: string): Promise<{ id: string; email: string }> {
  const email = `${role}-${runId}-${randomUUID()}@example.com`;

  return prisma.user.create({
    data: {
      email,
      name: `Integration ${role}`,
    },
    select: { id: true, email: true },
  });
}

describe("organization RBAC and audit integration", () => {
  async function setup() {
    if (organizationId) {
      return;
    }

    const organization = await prisma.organization.create({
      data: {
        name: `RBAC Integration ${runId}`,
        defaultCurrency: "JPY",
      },
    });
    const otherOrganization = await prisma.organization.create({
      data: {
        name: `RBAC Other ${runId}`,
        defaultCurrency: "JPY",
      },
    });
    organizationId = organization.id;
    otherOrganizationId = otherOrganization.id;

    const owner = await createUser("owner");
    ownerId = owner.id;
    createdUserIds.push(owner.id);

    await prisma.membership.create({
      data: {
        userId: owner.id,
        organizationId,
        role: "OWNER",
      },
    });
  }

  it.each(roleCases)(
    "allows $role for minimum $minimum: $allowed",
    async ({ role, minimum, allowed }) => {
      await setup();
      const user = await createUser(role.toLowerCase());
      createdUserIds.push(user.id);

      await prisma.membership.create({
        data: {
          userId: user.id,
          organizationId,
          role,
        },
      });

      const access = requireOrganizationAccess(user.id, organizationId, minimum, prisma);

      if (allowed) {
        await expect(access).resolves.toMatchObject({ userId: user.id, organizationId, role });
      } else {
        await expect(access).rejects.toMatchObject({ code: "INSUFFICIENT_ROLE" });
      }
    },
  );

  it("rejects a user who belongs only to another organization", async () => {
    await setup();
    const outsider = await createUser("outsider");
    createdUserIds.push(outsider.id);

    await prisma.membership.create({
      data: {
        userId: outsider.id,
        organizationId: otherOrganizationId,
        role: "OWNER",
      },
    });

    await expect(
      requireOrganizationAccess(outsider.id, organizationId, "VIEWER", prisma),
    ).rejects.toMatchObject({ code: "NOT_MEMBER" });
  });

  it("records audit events inside the organization boundary", async () => {
    await setup();

    const event = await recordAuditEvent(
      {
        organizationId,
        actorUserId: ownerId,
        action: "integration.tested",
        entityType: "organization",
        entityId: organizationId,
        metadata: { runId },
      },
      prisma,
    );

    expect(event.organizationId).toBe(organizationId);
    expect(event.actorUserId).toBe(ownerId);
    expect(event.metadata).toEqual({ runId });

    const visibleEvents = await prisma.auditEvent.findMany({
      where: { organizationId, action: "integration.tested" },
    });
    const otherOrgEvents = await prisma.auditEvent.findMany({
      where: { organizationId: otherOrganizationId, action: "integration.tested" },
    });

    expect(visibleEvents.some((item) => item.id === event.id)).toBe(true);
    expect(otherOrgEvents).toEqual([]);

    const authorizedEvents = await listAuditEventsForOrganization(
      ownerId,
      organizationId,
      50,
      prisma,
    );
    expect(authorizedEvents.some((item) => item.id === event.id)).toBe(true);

    const editor = await createUser("audit-editor");
    createdUserIds.push(editor.id);
    await prisma.membership.create({
      data: { userId: editor.id, organizationId, role: "EDITOR" },
    });
    await expect(
      listAuditEventsForOrganization(editor.id, organizationId, 50, prisma),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_ROLE" });

    const otherOwner = await createUser("audit-other-owner");
    createdUserIds.push(otherOwner.id);
    await prisma.membership.create({
      data: { userId: otherOwner.id, organizationId: otherOrganizationId, role: "OWNER" },
    });
    await expect(
      listAuditEventsForOrganization(otherOwner.id, organizationId, 50, prisma),
    ).rejects.toMatchObject({ code: "NOT_MEMBER" });
  });

  it("rejects audit events without an action or entity type", async () => {
    await setup();

    await expect(
      recordAuditEvent(
        {
          organizationId,
          actorUserId: ownerId,
          action: " ",
          entityType: "organization",
        },
        prisma,
      ),
    ).rejects.toThrow("Audit action and entityType must be non-empty");
  });

  it("throws a typed access error for insufficient roles", async () => {
    await setup();
    const viewer = await createUser("typed-viewer");
    createdUserIds.push(viewer.id);

    await prisma.membership.create({
      data: { userId: viewer.id, organizationId, role: "VIEWER" },
    });

    const result = await requireOrganizationAccess(
      viewer.id,
      organizationId,
      "ADMIN",
      prisma,
    ).catch((error: unknown) => error);

    expect(result).toBeInstanceOf(OrganizationAccessError);
    expect((result as OrganizationAccessError).code).toBe("INSUFFICIENT_ROLE");
  });
});

afterAll(async () => {
  if (organizationId || otherOrganizationId) {
    await prisma.organization.deleteMany({
      where: { id: { in: [organizationId, otherOrganizationId].filter(Boolean) } },
    });
  }

  if (createdUserIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }

  await prisma.$disconnect();
});

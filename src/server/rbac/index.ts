import type { Membership, PrismaClient } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { hasMinimumRole, type Role } from "./roles";

export class OrganizationAccessError extends Error {
  constructor(
    message: string,
    readonly code: "NOT_MEMBER" | "INSUFFICIENT_ROLE",
  ) {
    super(message);
    this.name = "OrganizationAccessError";
  }
}

type MembershipClient = Pick<PrismaClient, "membership">;

export async function requireOrganizationAccess(
  userId: string,
  organizationId: string,
  minimumRole: Role = "VIEWER",
  client: MembershipClient = prisma,
): Promise<Membership> {
  const membership = await client.membership.findUnique({
    where: {
      userId_organizationId: {
        userId,
        organizationId,
      },
    },
  });

  if (!membership) {
    throw new OrganizationAccessError("User is not a member of this organization", "NOT_MEMBER");
  }

  if (!hasMinimumRole(membership.role, minimumRole)) {
    throw new OrganizationAccessError(
      "User role is insufficient for this operation",
      "INSUFFICIENT_ROLE",
    );
  }

  return membership;
}

export async function listOrganizationMemberships(
  userId: string,
  client: MembershipClient = prisma,
): Promise<Membership[]> {
  return client.membership.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
}

import type { Session } from "next-auth";
import type { Membership } from "@prisma/client";
import { auth } from "@/auth";
import { requireOrganizationAccess } from "@/server/rbac";
import type { Role } from "@/server/rbac/roles";

export class AuthenticationRequiredError extends Error {
  constructor() {
    super("Authentication is required");
    this.name = "AuthenticationRequiredError";
  }
}

export type OrganizationContext = {
  session: Session;
  membership: Membership;
};

export async function requireOrganizationSession(
  organizationId: string,
  minimumRole: Role = "VIEWER",
): Promise<OrganizationContext> {
  const session = await auth();
  const userId = session?.user?.id;

  if (!userId) {
    throw new AuthenticationRequiredError();
  }

  const membership = await requireOrganizationAccess(userId, organizationId, minimumRole);

  return { session, membership };
}

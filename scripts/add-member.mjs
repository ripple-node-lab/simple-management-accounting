import { PrismaClient } from "@prisma/client";

if (!process.env.DATABASE_URL) {
  try {
    process.loadEnvFile(".env");
  } catch {
    // Prisma reports the missing DATABASE_URL when no environment file exists.
  }
}

const usage = `Usage:
  node scripts/add-member.mjs --organization-id <id> --email user@example.com --role OWNER|ADMIN|EDITOR|VIEWER

The user must already exist. In production, have the user sign in once through OIDC before running this script.
`;

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 2) {
    const argument = argv[index];
    if (!argument?.startsWith("--")) {
      throw new Error(`Unexpected argument: ${argument ?? "(missing)"}`);
    }
    const key = argument.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for ${argument}`);
    }
    options[key] = value;
  }
  return options;
}

const roles = new Set(["OWNER", "ADMIN", "EDITOR", "VIEWER"]);

try {
  const options = parseArgs(process.argv.slice(2));
  const organizationId = options.organizationId?.trim();
  const email = options.email?.trim().toLowerCase();
  const role = options.role?.trim().toUpperCase();

  if (!organizationId || !email || !role) {
    throw new Error("Missing required --organization-id, --email, or --role");
  }
  if (!roles.has(role)) {
    throw new Error("--role must be OWNER, ADMIN, EDITOR, or VIEWER");
  }

  const prisma = new PrismaClient();
  try {
    const [organization, user] = await Promise.all([
      prisma.organization.findUnique({ where: { id: organizationId } }),
      prisma.user.findUnique({ where: { email } }),
    ]);
    if (!organization) {
      throw new Error(`Organization not found: ${organizationId}`);
    }
    if (!user) {
      throw new Error(`User not found: ${email}. Have the user sign in once before setup.`);
    }

    const membership = await prisma.$transaction(async (tx) => {
      const existingMembership = await tx.membership.findUnique({
        where: {
          userId_organizationId: {
            userId: user.id,
            organizationId,
          },
        },
      });
      if (existingMembership?.role === "OWNER" && role !== "OWNER") {
        const ownerCount = await tx.membership.count({
          where: { organizationId, role: "OWNER" },
        });
        if (ownerCount <= 1) {
          throw new Error("Cannot demote the last OWNER. Grant OWNER to another user first.");
        }
      }

      const saved = await tx.membership.upsert({
        where: {
          userId_organizationId: {
            userId: user.id,
            organizationId,
          },
        },
        update: { role },
        create: { userId: user.id, organizationId, role },
      });
      await tx.auditEvent.create({
        data: {
          organizationId,
          action: "membership.upserted",
          entityType: "membership",
          entityId: saved.id,
          metadata: {
            source: "scripts/add-member.mjs",
            userEmail: email,
            role,
          },
        },
      });
      return saved;
    });

    process.stdout.write(
      `Granted ${role} on ${organization.name} to ${email} (${membership.id})\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n\n${usage}`);
  process.exitCode = 1;
}

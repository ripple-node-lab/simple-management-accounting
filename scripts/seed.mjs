import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEVELOPMENT_SEED !== "true") {
  throw new Error("Development seed is disabled in production");
}

const prisma = new PrismaClient();
const password = process.env.SEED_USER_PASSWORD ?? "development-only-password";

const users = [
  { email: "owner@example.com", name: "開発オーナー", role: "OWNER" },
  { email: "admin@example.com", name: "開発管理者", role: "ADMIN" },
  { email: "editor@example.com", name: "開発編集者", role: "EDITOR" },
  { email: "viewer@example.com", name: "開発閲覧者", role: "VIEWER" },
];

try {
  const organization = await prisma.organization.upsert({
    where: { id: "development-organization" },
    update: { name: "開発株式会社" },
    create: {
      id: "development-organization",
      name: "開発株式会社",
      defaultCurrency: "JPY",
      fiscalYearStartMonth: 4,
    },
  });

  const passwordHash = await bcrypt.hash(password, 12);

  for (const seedUser of users) {
    const user = await prisma.user.upsert({
      where: { email: seedUser.email },
      update: { name: seedUser.name, passwordHash },
      create: {
        email: seedUser.email,
        name: seedUser.name,
        passwordHash,
      },
    });

    await prisma.membership.upsert({
      where: {
        userId_organizationId: {
          userId: user.id,
          organizationId: organization.id,
        },
      },
      update: { role: seedUser.role },
      create: {
        userId: user.id,
        organizationId: organization.id,
        role: seedUser.role,
      },
    });
  }

  const existingAuditEvent = await prisma.auditEvent.findFirst({
    where: {
      organizationId: organization.id,
      action: "organization.seeded",
      entityType: "organization",
      entityId: organization.id,
    },
  });

  if (!existingAuditEvent) {
    await prisma.auditEvent.create({
      data: {
        organizationId: organization.id,
        action: "organization.seeded",
        entityType: "organization",
        entityId: organization.id,
        metadata: { source: "scripts/seed.mjs" },
      },
    });
  }

  process.stdout.write(`Seeded organization ${organization.name} with ${users.length} users\n`);
} finally {
  await prisma.$disconnect();
}

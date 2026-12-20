import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

if (!process.env.DATABASE_URL) {
  try {
    process.loadEnvFile(".env");
  } catch {
    // Prisma reports the missing DATABASE_URL below when no environment file exists.
  }
}

function usesLoopbackDatabase() {
  try {
    const hostname = new URL(process.env.DATABASE_URL ?? "").hostname;
    return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname);
  } catch {
    return false;
  }
}

if (
  (process.env.NODE_ENV === "production" || !usesLoopbackDatabase()) &&
  process.env.ALLOW_DEVELOPMENT_SEED !== "true"
) {
  throw new Error("Development seed is disabled outside local development databases");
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
  const usersByEmail = new Map();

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
    usersByEmail.set(user.email, user);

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

  const categories = [
    { id: "seed-category-sales", name: "売上", type: "INCOME", sortOrder: 10 },
    { id: "seed-category-transport", name: "交通費", type: "EXPENSE", sortOrder: 10 },
    { id: "seed-category-supplies", name: "消耗品費", type: "EXPENSE", sortOrder: 20 },
  ];

  for (const category of categories) {
    await prisma.category.upsert({
      where: { id: category.id },
      update: {
        name: category.name,
        type: category.type,
        sortOrder: category.sortOrder,
        isActive: true,
      },
      create: {
        ...category,
        organizationId: organization.id,
      },
    });
  }

  const owner = usersByEmail.get("owner@example.com");
  const transactions = [
    {
      id: "seed-transaction-sales-20261205",
      type: "INCOME",
      occurredOn: new Date("2026-12-05T00:00:00.000Z"),
      amount: "300000",
      currency: "JPY",
      categoryId: "seed-category-sales",
      description: "12月分サービス売上",
    },
    {
      id: "seed-transaction-transport-20261210",
      type: "EXPENSE",
      occurredOn: new Date("2026-12-10T00:00:00.000Z"),
      amount: "12500",
      currency: "JPY",
      categoryId: "seed-category-transport",
      description: "営業訪問の交通費",
    },
    {
      id: "seed-transaction-uncategorized-20261215",
      type: "EXPENSE",
      occurredOn: new Date("2026-12-15T00:00:00.000Z"),
      amount: "3200",
      currency: "JPY",
      categoryId: null,
      description: "未分類の少額支出",
    },
  ];

  for (const transaction of transactions) {
    await prisma.transaction.upsert({
      where: { id: transaction.id },
      update: {
        type: transaction.type,
        occurredOn: transaction.occurredOn,
        amount: transaction.amount,
        categoryId: transaction.categoryId,
        description: transaction.description,
      },
      create: {
        ...transaction,
        organizationId: organization.id,
        createdById: owner?.id,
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

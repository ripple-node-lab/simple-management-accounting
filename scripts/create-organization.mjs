import { PrismaClient } from "@prisma/client";

if (!process.env.DATABASE_URL) {
  try {
    process.loadEnvFile(".env");
  } catch {
    // Prisma reports the missing DATABASE_URL when no environment file exists.
  }
}

const usage = `Usage:
  node scripts/create-organization.mjs --name "株式会社例" --owner-email owner@example.com [options]

Options:
  --currency JPY                    ISO 4217 currency code (default: JPY)
  --fiscal-year-start-month 4       Fiscal year start month, 1-12 (default: 4)
  --with-default-categories         Create a small Japanese starter category set

The owner user must already exist. In production, have the owner sign in once through OIDC before running this script.
`;

function parseArgs(argv) {
  const options = { withDefaultCategories: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--with-default-categories") {
      options.withDefaultCategories = true;
      continue;
    }
    if (!argument.startsWith("--")) {
      throw new Error(`Unexpected argument: ${argument}`);
    }
    const key = argument.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for ${argument}`);
    }
    options[key] = value;
    index += 1;
  }
  return options;
}

const defaultCategories = [
  { name: "売上", type: "INCOME", sortOrder: 10 },
  { name: "その他収入", type: "INCOME", sortOrder: 20 },
  { name: "仕入・原価", type: "EXPENSE", sortOrder: 10 },
  { name: "人件費", type: "EXPENSE", sortOrder: 20 },
  { name: "交通費", type: "EXPENSE", sortOrder: 30 },
  { name: "通信費", type: "EXPENSE", sortOrder: 40 },
  { name: "消耗品費", type: "EXPENSE", sortOrder: 50 },
  { name: "その他支出", type: "EXPENSE", sortOrder: 60 },
];

try {
  const options = parseArgs(process.argv.slice(2));
  const name = options.name?.trim().replace(/\s+/g, " ");
  const ownerEmail = options.ownerEmail?.trim().toLowerCase();
  const currency = (options.currency ?? "JPY").trim().toUpperCase();
  const fiscalYearStartMonth = Number(options.fiscalYearStartMonth ?? "4");

  if (!name || !ownerEmail) {
    throw new Error("Missing required --name or --owner-email");
  }
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new Error("--currency must be an ISO 4217 three-letter code");
  }
  if (
    !Number.isInteger(fiscalYearStartMonth) ||
    fiscalYearStartMonth < 1 ||
    fiscalYearStartMonth > 12
  ) {
    throw new Error("--fiscal-year-start-month must be an integer between 1 and 12");
  }

  const prisma = new PrismaClient();
  try {
    const owner = await prisma.user.findUnique({ where: { email: ownerEmail } });
    if (!owner) {
      throw new Error(`User not found: ${ownerEmail}. Have the owner sign in once before setup.`);
    }

    const existing = await prisma.organization.findFirst({ where: { name } });
    if (existing) {
      throw new Error(`Organization already exists with this name: ${name}`);
    }

    const organization = await prisma.$transaction(async (tx) => {
      const created = await tx.organization.create({
        data: { name, defaultCurrency: currency, fiscalYearStartMonth },
      });
      await tx.membership.create({
        data: { userId: owner.id, organizationId: created.id, role: "OWNER" },
      });
      await tx.auditEvent.create({
        data: {
          organizationId: created.id,
          actorUserId: owner.id,
          action: "organization.created",
          entityType: "organization",
          entityId: created.id,
          metadata: {
            source: "scripts/create-organization.mjs",
            defaultCurrency: currency,
            fiscalYearStartMonth,
          },
        },
      });

      if (options.withDefaultCategories) {
        await tx.category.createMany({
          data: defaultCategories.map((category) => ({
            ...category,
            organizationId: created.id,
          })),
        });
        await tx.auditEvent.create({
          data: {
            organizationId: created.id,
            actorUserId: owner.id,
            action: "organization.default_categories_created",
            entityType: "organization",
            entityId: created.id,
            metadata: {
              source: "scripts/create-organization.mjs",
              categories: defaultCategories.map((category) => category.name),
            },
          },
        });
      }

      return created;
    });

    process.stdout.write(
      `Created organization ${organization.name} (${organization.id}) with owner ${ownerEmail}\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n\n${usage}`);
  process.exitCode = 1;
}

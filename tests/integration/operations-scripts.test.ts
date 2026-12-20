import { PrismaClient } from "@prisma/client";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const prisma = new PrismaClient();
const runId = randomUUID();
const createdUserIds: string[] = [];
const createdOrganizationIds: string[] = [];

async function runScript(
  script: string,
  args: string[],
  envOverrides: Record<string, string> = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const result = await execFileAsync("node", [script, ...args], {
      cwd: process.cwd(),
      env: { ...process.env, ...envOverrides },
    });
    return { code: 0, stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    const failure = error as { code?: number; stdout?: string; stderr?: string };
    return {
      code: failure.code ?? 1,
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
    };
  }
}

async function createUser(label: string): Promise<{ id: string; email: string }> {
  const email = `operations-${label}-${runId}@example.com`;
  const user = await prisma.user.create({ data: { email, name: `Operations ${label}` } });
  createdUserIds.push(user.id);
  return { id: user.id, email };
}

describe("operations scripts integration", () => {
  it("creates an organization, default categories, owner membership, and audit events", async () => {
    const owner = await createUser("owner");
    const organizationName = `Operations Test ${runId}`;

    const result = await runScript("scripts/create-organization.mjs", [
      "--name",
      organizationName,
      "--owner-email",
      owner.email,
      "--with-default-categories",
    ]);

    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Created organization");
    const organization = await prisma.organization.findFirstOrThrow({
      where: { name: organizationName },
      include: { memberships: true, categories: true, auditEvents: true },
    });
    createdOrganizationIds.push(organization.id);
    expect(organization.memberships).toHaveLength(1);
    expect(organization.memberships[0].role).toBe("OWNER");
    expect(organization.categories.map((category) => category.name)).toContain("売上");
    expect(organization.auditEvents.map((event) => event.action)).toEqual(
      expect.arrayContaining(["organization.created", "organization.default_categories_created"]),
    );
  });

  it("adds a member with a validated role and records an audit event", async () => {
    const owner = await createUser("member-owner");
    const member = await createUser("member");
    const organization = await prisma.organization.create({
      data: { name: `Operations Member ${runId}` },
    });
    createdOrganizationIds.push(organization.id);
    await prisma.membership.create({
      data: { organizationId: organization.id, userId: owner.id, role: "OWNER" },
    });

    const result = await runScript("scripts/add-member.mjs", [
      "--organization-id",
      organization.id,
      "--email",
      member.email,
      "--role",
      "viewer",
    ]);

    expect(result.code).toBe(0);
    const membership = await prisma.membership.findUniqueOrThrow({
      where: {
        userId_organizationId: {
          userId: member.id,
          organizationId: organization.id,
        },
      },
    });
    expect(membership.role).toBe("VIEWER");
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: { organizationId: organization.id, action: "membership.upserted" },
    });
    expect(audit.metadata).toMatchObject({ userEmail: member.email, role: "VIEWER" });
  });

  it("prevents demoting the last owner", async () => {
    const owner = await createUser("last-owner");
    const organization = await prisma.organization.create({
      data: { name: `Operations Owner ${runId}` },
    });
    createdOrganizationIds.push(organization.id);
    await prisma.membership.create({
      data: { organizationId: organization.id, userId: owner.id, role: "OWNER" },
    });

    const result = await runScript("scripts/add-member.mjs", [
      "--organization-id",
      organization.id,
      "--email",
      owner.email,
      "--role",
      "VIEWER",
    ]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Cannot demote the last OWNER");
    const membership = await prisma.membership.findUniqueOrThrow({
      where: {
        userId_organizationId: {
          userId: owner.id,
          organizationId: organization.id,
        },
      },
    });
    expect(membership.role).toBe("OWNER");
  });

  it("rejects invalid organization bootstrap arguments before writing", async () => {
    const owner = await createUser("bootstrap-validation");
    const organizationName = `Operations Validation ${runId}`;
    const createResult = await runScript("scripts/create-organization.mjs", [
      "--name",
      organizationName,
      "--owner-email",
      owner.email,
    ]);
    expect(createResult.code).toBe(0);
    const organization = await prisma.organization.findFirstOrThrow({
      where: { name: organizationName },
    });
    createdOrganizationIds.push(organization.id);

    const cases = [
      {
        args: [
          "--name",
          `Invalid Currency ${runId}`,
          "--owner-email",
          owner.email,
          "--currency",
          "JP",
        ],
        message: "--currency must be",
      },
      {
        args: [
          "--name",
          `Invalid Month ${runId}`,
          "--owner-email",
          owner.email,
          "--fiscal-year-start-month",
          "13",
        ],
        message: "--fiscal-year-start-month must be",
      },
      {
        args: ["--name", organizationName, "--owner-email", owner.email],
        message: "Organization already exists",
      },
    ];

    for (const testCase of cases) {
      const result = await runScript("scripts/create-organization.mjs", testCase.args);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain(testCase.message);
    }
  });

  it("rejects the development seed for non-loopback databases before connecting", async () => {
    const result = await runScript("scripts/seed.mjs", [], {
      DATABASE_URL: "postgresql://app:secret@db.example.com:5432/production",
    });

    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      "Development seed is disabled outside local development databases",
    );
  });

  it("rejects missing users and invalid roles without writes", async () => {
    const organization = await prisma.organization.create({
      data: { name: `Operations Invalid ${runId}` },
    });
    createdOrganizationIds.push(organization.id);

    const missingUser = await runScript("scripts/add-member.mjs", [
      "--organization-id",
      organization.id,
      "--email",
      `missing-${runId}@example.com`,
      "--role",
      "VIEWER",
    ]);
    expect(missingUser.code).toBe(1);
    expect(missingUser.stderr).toContain("User not found");

    const invalidRole = await runScript("scripts/add-member.mjs", [
      "--organization-id",
      organization.id,
      "--email",
      `missing-${runId}@example.com`,
      "--role",
      "SUPERUSER",
    ]);
    expect(invalidRole.code).toBe(1);
    expect(invalidRole.stderr).toContain("--role must be");
    expect(await prisma.membership.count({ where: { organizationId: organization.id } })).toBe(0);
  });
});

afterAll(async () => {
  for (const organizationId of createdOrganizationIds) {
    await prisma.organization.deleteMany({ where: { id: organizationId } });
  }
  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
  await prisma.$disconnect();
});

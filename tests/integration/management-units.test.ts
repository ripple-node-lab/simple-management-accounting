import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createTransaction, updateTransaction } from "@/server/accounting/service";
import {
  createDepartment,
  createProject,
  updateDepartment,
  updateProject,
} from "@/server/management-units/service";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let otherOrganizationId = "";
let adminId = "";
let editorId = "";
let viewerId = "";
const createdUserIds: string[] = [];

async function createUser(label: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `units-${label}-${runId}-${randomUUID()}@example.com`,
      name: `Units ${label}`,
    },
  });
  createdUserIds.push(user.id);
  return user.id;
}

async function createMembership(userId: string, role: Role, orgId = organizationId): Promise<void> {
  await prisma.membership.create({
    data: { userId, organizationId: orgId, role },
  });
}

async function setup() {
  if (organizationId) {
    return;
  }

  const [organization, otherOrganization] = await Promise.all([
    prisma.organization.create({ data: { name: `Units ${runId}` } }),
    prisma.organization.create({ data: { name: `Units Other ${runId}` } }),
  ]);
  organizationId = organization.id;
  otherOrganizationId = otherOrganization.id;

  adminId = await createUser("admin");
  editorId = await createUser("editor");
  viewerId = await createUser("viewer");
  await createMembership(adminId, "ADMIN");
  await createMembership(editorId, "EDITOR");
  await createMembership(viewerId, "VIEWER");
}

const baseTransaction = {
  type: "EXPENSE",
  occurredOn: "2026-12-10",
  amount: "1000",
  currency: "JPY",
};

describe("management units integration", () => {
  it("creates departments and projects with audit events", async () => {
    await setup();

    const department = await createDepartment(adminId, organizationId, {
      name: "営業部",
      sortOrder: "10",
    });
    const project = await createProject(adminId, organizationId, {
      name: "新サービス開発",
      startOn: "2026-04-01",
      endOn: "2027-03-31",
    });

    const events = await prisma.auditEvent.findMany({
      where: { organizationId, entityId: { in: [department.id, project.id] } },
    });
    expect(events.map((event) => event.action).sort()).toEqual([
      "department.created",
      "project.created",
    ]);
  });

  it("rejects department creation for editor and viewer roles", async () => {
    await setup();

    await expect(
      createDepartment(editorId, organizationId, { name: "編集者部門" }),
    ).rejects.toThrow();
    await expect(
      createDepartment(viewerId, organizationId, { name: "閲覧者部門" }),
    ).rejects.toThrow();
  });

  it("rejects duplicate names within an organization but allows them across organizations", async () => {
    await setup();
    await createDepartment(adminId, organizationId, { name: "重複部門" });

    await expect(
      createDepartment(adminId, organizationId, { name: "重複部門" }),
    ).rejects.toMatchObject({ code: "DUPLICATE_DEPARTMENT" });
    await expect(
      createProject(adminId, organizationId, { name: "重複部門" }),
    ).resolves.toBeTruthy();

    const otherAdmin = await createUser("other-admin");
    await createMembership(otherAdmin, "ADMIN", otherOrganizationId);
    await expect(
      createDepartment(otherAdmin, otherOrganizationId, { name: "重複部門" }),
    ).resolves.toBeTruthy();
  });

  it("assigns department and project to transactions and records them in audit metadata", async () => {
    await setup();
    const department = await createDepartment(adminId, organizationId, { name: "配賦部門" });
    const project = await createProject(adminId, organizationId, { name: "配賦PJ" });

    const transaction = await createTransaction(editorId, organizationId, {
      ...baseTransaction,
      departmentId: department.id,
      projectId: project.id,
    });

    expect(transaction.departmentId).toBe(department.id);
    expect(transaction.projectId).toBe(project.id);

    const event = await prisma.auditEvent.findFirstOrThrow({
      where: { entityType: "transaction", entityId: transaction.id, action: "transaction.created" },
    });
    const metadata = event.metadata as { after: { departmentId: string; projectId: string } };
    expect(metadata.after.departmentId).toBe(department.id);
    expect(metadata.after.projectId).toBe(project.id);
  });

  it("rejects assignments to units of another organization", async () => {
    await setup();
    const otherAdmin = await createUser("xorg-admin");
    await createMembership(otherAdmin, "ADMIN", otherOrganizationId);
    const foreignDepartment = await createDepartment(otherAdmin, otherOrganizationId, {
      name: "他組織部門",
    });

    await expect(
      createTransaction(editorId, organizationId, {
        ...baseTransaction,
        departmentId: foreignDepartment.id,
      }),
    ).rejects.toMatchObject({ code: "DEPARTMENT_NOT_FOUND" });
  });

  it("rejects new assignment to inactive units but keeps existing assignment on edit", async () => {
    await setup();
    const department = await createDepartment(adminId, organizationId, { name: "休眠部門" });
    const project = await createProject(adminId, organizationId, { name: "休眠PJ" });
    const transaction = await createTransaction(editorId, organizationId, {
      ...baseTransaction,
      departmentId: department.id,
      projectId: project.id,
    });

    await updateDepartment(adminId, organizationId, department.id, {
      name: "休眠部門",
      isActive: false,
    });
    await updateProject(adminId, organizationId, project.id, {
      name: "休眠PJ",
      isActive: false,
    });

    await expect(
      createTransaction(editorId, organizationId, {
        ...baseTransaction,
        departmentId: department.id,
      }),
    ).rejects.toMatchObject({ code: "DEPARTMENT_INACTIVE" });
    await expect(
      createTransaction(editorId, organizationId, {
        ...baseTransaction,
        projectId: project.id,
      }),
    ).rejects.toMatchObject({ code: "PROJECT_INACTIVE" });

    const updated = await updateTransaction(editorId, organizationId, transaction.id, {
      ...baseTransaction,
      amount: "1500",
      departmentId: department.id,
      projectId: project.id,
    });
    expect(updated.departmentId).toBe(department.id);

    await expect(
      updateTransaction(editorId, organizationId, transaction.id, {
        ...baseTransaction,
        departmentId: null,
        projectId: project.id,
      }),
    ).resolves.toMatchObject({ departmentId: null, projectId: project.id });
  });

  it("rejects switching an assignment to a different inactive unit", async () => {
    await setup();
    const active = await createDepartment(adminId, organizationId, { name: "稼働部門" });
    const inactive = await createDepartment(adminId, organizationId, { name: "停止部門" });
    await updateDepartment(adminId, organizationId, inactive.id, {
      name: "停止部門",
      isActive: false,
    });
    const transaction = await createTransaction(editorId, organizationId, {
      ...baseTransaction,
      departmentId: active.id,
    });

    await expect(
      updateTransaction(editorId, organizationId, transaction.id, {
        ...baseTransaction,
        departmentId: inactive.id,
      }),
    ).rejects.toMatchObject({ code: "DEPARTMENT_INACTIVE" });
  });

  it("records activation and deactivation audit actions", async () => {
    await setup();
    const project = await createProject(adminId, organizationId, { name: "監査PJ" });
    await updateProject(adminId, organizationId, project.id, {
      name: "監査PJ",
      isActive: false,
    });
    await updateProject(adminId, organizationId, project.id, {
      name: "監査PJ",
      isActive: true,
    });

    const events = await prisma.auditEvent.findMany({
      where: { entityType: "project", entityId: project.id },
    });
    expect(events.map((event) => event.action).sort()).toEqual([
      "project.activated",
      "project.created",
      "project.deactivated",
    ]);
  });

  it("validates project period ordering", async () => {
    await setup();

    await expect(
      createProject(adminId, organizationId, {
        name: "逆転PJ",
        startOn: "2026-05-01",
        endOn: "2026-04-01",
      }),
    ).rejects.toMatchObject({ code: "INVALID_PERIOD" });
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

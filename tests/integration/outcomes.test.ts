import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  createOutcome,
  getOutcome,
  inactivateOutcome,
  listOutcomes,
  transitionOutcomeStatus,
  updateOutcome,
} from "@/server/outcomes/service";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let otherOrganizationId = "";
let editorId = "";
let viewerId = "";
let departmentId = "";
let projectId = "";
const createdUserIds: string[] = [];

async function setup() {
  if (organizationId) {
    return;
  }
  const organization = await prisma.organization.create({ data: { name: `Outcomes ${runId}` } });
  organizationId = organization.id;
  const other = await prisma.organization.create({ data: { name: `OutcomesOther ${runId}` } });
  otherOrganizationId = other.id;
  const editor = await prisma.user.create({
    data: { email: `outcomes-editor-${runId}@example.com`, name: "Outcomes Editor" },
  });
  const viewer = await prisma.user.create({
    data: { email: `outcomes-viewer-${runId}@example.com`, name: "Outcomes Viewer" },
  });
  createdUserIds.push(editor.id, viewer.id);
  editorId = editor.id;
  viewerId = viewer.id;
  await prisma.membership.createMany({
    data: [
      { userId: editorId, organizationId, role: "EDITOR" as Role },
      { userId: viewerId, organizationId, role: "VIEWER" as Role },
    ],
  });
  const department = await prisma.department.create({
    data: { organizationId, name: `開発部-${runId}` },
  });
  departmentId = department.id;
  const project = await prisma.project.create({
    data: { organizationId, name: `新規事業-${runId}` },
  });
  projectId = project.id;
}

describe("outcomes", () => {
  it("creates an outcome with audit event and default PROPOSED status", async () => {
    await setup();
    const outcome = await createOutcome(editorId, organizationId, {
      title: "検証済みライブラリ",
      kind: "SOFTWARE",
      originDepartmentId: departmentId,
      originProjectId: projectId,
      startedOn: "2026-04-01",
    });
    expect(outcome.status).toBe("PROPOSED");
    expect(outcome.originDepartmentId).toBe(departmentId);
    const events = await prisma.auditEvent.findMany({
      where: { entityType: "outcome", entityId: outcome.id, action: "outcome.created" },
    });
    expect(events).toHaveLength(1);
  });

  it("rejects invalid origin references and cross-organization access", async () => {
    await setup();
    await expect(
      createOutcome(editorId, organizationId, {
        title: "x",
        kind: "SOFTWARE",
        originDepartmentId: "missing",
      }),
    ).rejects.toMatchObject({ code: "INVALID_DEPARTMENT" });
    const otherDept = await prisma.department.create({
      data: { organizationId: otherOrganizationId, name: `他組織-${runId}` },
    });
    await expect(
      createOutcome(editorId, organizationId, {
        title: "x",
        kind: "SOFTWARE",
        originDepartmentId: otherDept.id,
      }),
    ).rejects.toMatchObject({ code: "INVALID_DEPARTMENT" });
    await expect(
      createOutcome(viewerId, organizationId, { title: "x", kind: "SOFTWARE" }),
    ).rejects.toThrow();
  });

  it("rejects inactive departments as origin", async () => {
    await setup();
    const inactive = await prisma.department.create({
      data: { organizationId, name: `無効-${runId}`, isActive: false },
    });
    await expect(
      createOutcome(editorId, organizationId, {
        title: "x",
        kind: "SOFTWARE",
        originDepartmentId: inactive.id,
      }),
    ).rejects.toMatchObject({ code: "INACTIVE_DEPARTMENT" });
  });

  it("tracks status transitions in audit events", async () => {
    await setup();
    const outcome = await createOutcome(editorId, organizationId, {
      title: "状態遷移テスト",
      kind: "TECHNOLOGY",
    });
    await transitionOutcomeStatus(editorId, organizationId, outcome.id, "IN_PROGRESS");
    const final = await transitionOutcomeStatus(editorId, organizationId, outcome.id, "VERIFIED");
    expect(final.status).toBe("VERIFIED");
    const events = await prisma.auditEvent.findMany({
      where: { entityType: "outcome", entityId: outcome.id, action: "outcome.status_changed" },
      orderBy: { createdAt: "asc" },
    });
    expect(events).toHaveLength(2);
    expect(events[1].metadata).toMatchObject({
      before: { status: "IN_PROGRESS" },
      after: { status: "VERIFIED" },
    });
    // 同じ状態への遷移は監査を記録しない
    await transitionOutcomeStatus(editorId, organizationId, outcome.id, "VERIFIED");
    const after = await prisma.auditEvent.count({
      where: { entityType: "outcome", entityId: outcome.id, action: "outcome.status_changed" },
    });
    expect(after).toBe(2);
  });

  it("updates outcomes with before/after audit metadata", async () => {
    await setup();
    const outcome = await createOutcome(editorId, organizationId, {
      title: "更新前",
      kind: "KNOWLEDGE",
    });
    const updated = await updateOutcome(editorId, organizationId, outcome.id, {
      title: "更新後",
      kind: "CAPABILITY",
      description: "説明",
    });
    expect(updated.title).toBe("更新後");
    const events = await prisma.auditEvent.findMany({
      where: { entityType: "outcome", entityId: outcome.id, action: "outcome.updated" },
    });
    expect(events).toHaveLength(1);
    expect(events[0].metadata).toMatchObject({
      before: expect.objectContaining({ title: "更新前" }),
      after: expect.objectContaining({ title: "更新後", kind: "CAPABILITY" }),
    });
  });

  it("retains an inactivated origin when updating other fields", async () => {
    await setup();
    const department = await prisma.department.create({
      data: { organizationId, name: `後で無効-${runId}` },
    });
    const outcome = await createOutcome(editorId, organizationId, {
      title: "発生元維持テスト",
      kind: "TECHNOLOGY",
      originDepartmentId: department.id,
    });
    // 発生元の部門を無効化する
    await prisma.department.update({ where: { id: department.id }, data: { isActive: false } });
    // タイトルだけ変更しても発生元は消えない
    const updated = await updateOutcome(editorId, organizationId, outcome.id, {
      title: "発生元維持テスト改",
      kind: "TECHNOLOGY",
      originDepartmentId: department.id,
    });
    expect(updated.originDepartmentId).toBe(department.id);
    // 別の無効な部門への新規付替は拒否する
    const otherInactive = await prisma.department.create({
      data: { organizationId, name: `別無効-${runId}`, isActive: false },
    });
    await expect(
      updateOutcome(editorId, organizationId, outcome.id, {
        title: "発生元維持テスト改",
        kind: "TECHNOLOGY",
        originDepartmentId: otherInactive.id,
      }),
    ).rejects.toMatchObject({ code: "INACTIVE_DEPARTMENT" });
  });

  it("inactivates without deleting and blocks status changes", async () => {
    await setup();
    const outcome = await createOutcome(editorId, organizationId, {
      title: "無効化テスト",
      kind: "IP",
    });
    await inactivateOutcome(editorId, organizationId, outcome.id);
    const stored = await prisma.outcome.findUnique({ where: { id: outcome.id } });
    expect(stored).toBeTruthy();
    expect(stored?.isActive).toBe(false);
    await expect(
      transitionOutcomeStatus(editorId, organizationId, outcome.id, "IN_PROGRESS"),
    ).rejects.toMatchObject({ code: "INACTIVE_OUTCOME" });
  });

  it("scopes visibility by organization", async () => {
    await setup();
    const outcome = await createOutcome(editorId, organizationId, {
      title: "組織分離テスト",
      kind: "PRODUCTIVITY",
    });
    const outsider = await prisma.user.create({
      data: { email: `outcomes-outsider-${runId}@example.com` },
    });
    createdUserIds.push(outsider.id);
    await prisma.membership.create({
      data: { userId: outsider.id, organizationId: otherOrganizationId, role: "EDITOR" as Role },
    });
    await expect(getOutcome(outsider.id, organizationId, outcome.id)).rejects.toThrow();
    const list = await listOutcomes(viewerId, organizationId);
    expect(list.some((entry) => entry.id === outcome.id)).toBe(true);
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createOutcome, inactivateOutcome } from "@/server/outcomes/service";
import {
  addOutcomeEvidence,
  addOutcomeLink,
  removeOutcomeEvidence,
  removeOutcomeLink,
} from "@/server/outcomes/evidences";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let editorId = "";
let outcomeId = "";
let departmentId = "";
let projectId = "";
const createdUserIds: string[] = [];

async function setup() {
  if (organizationId) {
    return;
  }
  const organization = await prisma.organization.create({ data: { name: `Evidence ${runId}` } });
  organizationId = organization.id;
  const editor = await prisma.user.create({
    data: { email: `evidence-editor-${runId}@example.com`, name: "Evidence Editor" },
  });
  createdUserIds.push(editor.id);
  editorId = editor.id;
  await prisma.membership.create({
    data: { userId: editorId, organizationId, role: "EDITOR" as Role },
  });
  const department = await prisma.department.create({
    data: { organizationId, name: `営業部-${runId}` },
  });
  departmentId = department.id;
  const project = await prisma.project.create({
    data: { organizationId, name: `拡販-${runId}` },
  });
  projectId = project.id;
  const outcome = await createOutcome(editorId, organizationId, {
    title: "証拠テスト成果",
    kind: "KNOWLEDGE",
  });
  outcomeId = outcome.id;
}

describe("outcome evidences", () => {
  it("adds evidence with audit event", async () => {
    await setup();
    const evidence = await addOutcomeEvidence(editorId, organizationId, outcomeId, {
      kind: "MEASUREMENT",
      content: "3チームで利用",
      recordedOn: "2026-06-15",
    });
    expect(evidence.kind).toBe("MEASUREMENT");
    const events = await prisma.auditEvent.findMany({
      where: {
        entityType: "outcome_evidence",
        entityId: evidence.id,
        action: "outcome_evidence.created",
      },
    });
    expect(events).toHaveLength(1);
  });

  it("validates evidence input", async () => {
    await setup();
    await expect(
      addOutcomeEvidence(editorId, organizationId, outcomeId, {
        kind: "LINK",
        content: "リンクなし",
        recordedOn: "2026-06-15",
      }),
    ).rejects.toMatchObject({ code: "INVALID_URL" });
    await expect(
      addOutcomeEvidence(editorId, organizationId, outcomeId, {
        kind: "DOCUMENT",
        content: "  ",
        recordedOn: "2026-06-15",
      }),
    ).rejects.toMatchObject({ code: "INVALID_CONTENT" });
    await expect(
      addOutcomeEvidence(editorId, organizationId, outcomeId, {
        kind: "DOCUMENT",
        content: "x",
        url: "javascript:alert(1)",
        recordedOn: "2026-06-15",
      }),
    ).rejects.toMatchObject({ code: "INVALID_URL" });
    await expect(
      addOutcomeEvidence(editorId, organizationId, outcomeId, {
        kind: "DOCUMENT",
        content: "x",
        recordedOn: "15/06/2026",
      }),
    ).rejects.toMatchObject({ code: "INVALID_DATE" });
  });

  it("removes evidence with before snapshot in audit", async () => {
    await setup();
    const evidence = await addOutcomeEvidence(editorId, organizationId, outcomeId, {
      kind: "LINK",
      content: "公開記事",
      url: "https://example.com/article",
      recordedOn: "2026-06-16",
    });
    await removeOutcomeEvidence(editorId, organizationId, evidence.id);
    expect(await prisma.outcomeEvidence.findUnique({ where: { id: evidence.id } })).toBeNull();
    const events = await prisma.auditEvent.findMany({
      where: {
        entityType: "outcome_evidence",
        entityId: evidence.id,
        action: "outcome_evidence.deleted",
      },
    });
    expect(events).toHaveLength(1);
    expect(events[0].metadata).toMatchObject({
      before: expect.objectContaining({ content: "公開記事" }),
    });
  });

  it("rejects evidence on inactive outcomes", async () => {
    await setup();
    const outcome = await createOutcome(editorId, organizationId, {
      title: "無効化用",
      kind: "KNOWLEDGE",
    });
    await inactivateOutcome(editorId, organizationId, outcome.id);
    await expect(
      addOutcomeEvidence(editorId, organizationId, outcome.id, {
        kind: "DOCUMENT",
        content: "x",
        recordedOn: "2026-06-15",
      }),
    ).rejects.toMatchObject({ code: "INACTIVE_OUTCOME" });
  });
});

describe("outcome links", () => {
  it("adds used-by and propagated-to links", async () => {
    await setup();
    const used = await addOutcomeLink(editorId, organizationId, outcomeId, {
      relation: "USED_BY",
      departmentId,
    });
    expect(used.relation).toBe("USED_BY");
    const propagated = await addOutcomeLink(editorId, organizationId, outcomeId, {
      relation: "PROPAGATED_TO",
      projectId,
      note: "横展開",
    });
    expect(propagated.projectId).toBe(projectId);
  });

  it("rejects duplicates and invalid targets", async () => {
    await setup();
    await expect(
      addOutcomeLink(editorId, organizationId, outcomeId, { relation: "USED_BY", departmentId }),
    ).rejects.toMatchObject({ code: "DUPLICATE_LINK" });
    await expect(
      addOutcomeLink(editorId, organizationId, outcomeId, { relation: "USED_BY" }),
    ).rejects.toMatchObject({ code: "INVALID_TARGET" });
    await expect(
      addOutcomeLink(editorId, organizationId, outcomeId, {
        relation: "USED_BY",
        departmentId,
        projectId,
      }),
    ).rejects.toMatchObject({ code: "INVALID_TARGET" });
    await expect(
      addOutcomeLink(editorId, organizationId, outcomeId, {
        relation: "USED_BY",
        departmentId: "missing",
      }),
    ).rejects.toMatchObject({ code: "INVALID_DEPARTMENT" });
  });

  it("removes links with audit", async () => {
    await setup();
    const link = await prisma.outcomeLink.findFirst({
      where: { outcomeId, relation: "USED_BY", departmentId },
    });
    expect(link).toBeTruthy();
    await removeOutcomeLink(editorId, organizationId, link!.id);
    expect(await prisma.outcomeLink.findUnique({ where: { id: link!.id } })).toBeNull();
    const events = await prisma.auditEvent.findMany({
      where: { entityType: "outcome_link", entityId: link!.id, action: "outcome_link.deleted" },
    });
    expect(events).toHaveLength(1);
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { addTrustEvent, listTrustEvents, removeTrustEvent } from "@/server/trust/service";
import { createOutcome } from "@/server/outcomes/service";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let editorId = "";
let viewerId = "";
let adminId = "";
const createdUserIds: string[] = [];

async function setup() {
  if (organizationId) {
    return;
  }
  const organization = await prisma.organization.create({
    data: { name: `Trust ${runId}` },
  });
  organizationId = organization.id;
  const editor = await prisma.user.create({
    data: { email: `trust-editor-${runId}@example.com`, name: "Editor" },
  });
  const viewer = await prisma.user.create({
    data: { email: `trust-viewer-${runId}@example.com`, name: "Viewer" },
  });
  const admin = await prisma.user.create({
    data: { email: `trust-admin-${runId}@example.com`, name: "Admin" },
  });
  createdUserIds.push(editor.id, viewer.id, admin.id);
  editorId = editor.id;
  viewerId = viewer.id;
  adminId = admin.id;
  await prisma.membership.createMany({
    data: [
      { userId: editorId, organizationId, role: "EDITOR" as Role },
      { userId: viewerId, organizationId, role: "VIEWER" as Role },
      { userId: adminId, organizationId, role: "ADMIN" as Role },
    ],
  });
}

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { name: { contains: runId } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
});

function baseInput(subjectUserId: string) {
  return {
    subjectUserId,
    category: "EXECUTION",
    rationale: "納期どおり交付した",
    certainty: "HIGH",
    occurredOn: "2026-06-15",
  };
}

describe("trust events", () => {
  it("self evaluation is marked SELF when subject is the recorder", async () => {
    await setup();
    const event = await addTrustEvent(editorId, organizationId, baseInput(editorId));
    expect(event.evaluatorKind).toBe("SELF");
  });

  it("third-party evaluation is marked THIRD_PARTY when subject differs", async () => {
    await setup();
    const event = await addTrustEvent(editorId, organizationId, baseInput(viewerId));
    expect(event.evaluatorKind).toBe("THIRD_PARTY");
  });

  it("rejects empty rationale, invalid category, and non-member subject", async () => {
    await setup();
    await expect(
      addTrustEvent(editorId, organizationId, { ...baseInput(editorId), rationale: " " }),
    ).rejects.toMatchObject({ code: "INVALID_RATIONALE" });
    await expect(
      addTrustEvent(editorId, organizationId, { ...baseInput(editorId), category: "CHARISMA" }),
    ).rejects.toMatchObject({ code: "INVALID_CATEGORY" });
    await expect(
      addTrustEvent(editorId, organizationId, baseInput(randomUUID())),
    ).rejects.toMatchObject({ code: "INVALID_SUBJECT" });
  });

  it("viewer cannot record events but can list them", async () => {
    await setup();
    await expect(addTrustEvent(viewerId, organizationId, baseInput(viewerId))).rejects.toThrow();
    await addTrustEvent(editorId, organizationId, baseInput(editorId));
    const events = await listTrustEvents(viewerId, organizationId);
    expect(events.length).toBeGreaterThan(0);
  });

  it("can link an outcome as evidence basis", async () => {
    await setup();
    const outcome = await createOutcome(editorId, organizationId, {
      title: "根拠の成果",
      kind: "TECHNOLOGY",
    });
    const event = await addTrustEvent(editorId, organizationId, {
      ...baseInput(editorId),
      outcomeId: outcome.id,
    });
    expect(event.outcomeId).toBe(outcome.id);
  });

  it("rejects outcome from another organization", async () => {
    await setup();
    const otherOrg = await prisma.organization.create({ data: { name: `TrustOther ${runId}` } });
    const otherOutcome = await prisma.outcome.create({
      data: { organizationId: otherOrg.id, title: "x", kind: "TECHNOLOGY" },
    });
    await expect(
      addTrustEvent(editorId, organizationId, {
        ...baseInput(editorId),
        outcomeId: otherOutcome.id,
      }),
    ).rejects.toMatchObject({ code: "INVALID_OUTCOME" });
    await prisma.outcome.delete({ where: { id: otherOutcome.id } });
    await prisma.organization.delete({ where: { id: otherOrg.id } });
  });

  it("only the recorder or an admin can delete an event", async () => {
    await setup();
    const event = await addTrustEvent(editorId, organizationId, baseInput(editorId));
    // 他のエディターではなくviewerはそもそも編集権限なし
    await expect(removeTrustEvent(viewerId, organizationId, event.id)).rejects.toThrow();
    // 記録者本人は削除できる
    await removeTrustEvent(editorId, organizationId, event.id);
    expect(await prisma.trustEvent.findUnique({ where: { id: event.id } })).toBeNull();
  });

  it("admin can delete another user's event and audit keeps before snapshot", async () => {
    await setup();
    const event = await addTrustEvent(editorId, organizationId, baseInput(editorId));
    await removeTrustEvent(adminId, organizationId, event.id);
    const audits = await prisma.auditEvent.findMany({
      where: { entityType: "trust_event", entityId: event.id, action: "trust_event.deleted" },
    });
    expect(audits).toHaveLength(1);
    const before = (
      audits[0].metadata as {
        before: { rationale: string; evaluatorId: string; outcomeId: string | null };
      }
    ).before;
    expect(before.rationale).toBe("納期どおり交付した");
    expect(before.evaluatorId).toBe(editorId);
    expect(before).toHaveProperty("outcomeId");
  });

  it("creation writes audit event", async () => {
    await setup();
    const event = await addTrustEvent(editorId, organizationId, baseInput(editorId));
    const audits = await prisma.auditEvent.findMany({
      where: { entityType: "trust_event", entityId: event.id, action: "trust_event.created" },
    });
    expect(audits).toHaveLength(1);
  });
});

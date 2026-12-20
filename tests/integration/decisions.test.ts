import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { addDecisionRecord, listDecisionRecords } from "@/server/decisions/service";
import { createOutcome } from "@/server/outcomes/service";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let editorId = "";
let viewerId = "";
const createdUserIds: string[] = [];

async function setup() {
  if (organizationId) {
    return;
  }
  const organization = await prisma.organization.create({
    data: { name: `Decisions ${runId}` },
  });
  organizationId = organization.id;
  const editor = await prisma.user.create({
    data: { email: `dec-editor-${runId}@example.com`, name: "Editor" },
  });
  const viewer = await prisma.user.create({
    data: { email: `dec-viewer-${runId}@example.com`, name: "Viewer" },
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
}

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { name: { contains: runId } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
});

function baseInput() {
  return {
    title: "来期の予算配分",
    decision: "開発部門の配分を現状維持とする",
    rationale: "検証済みの技術成果が来期の収入に寄与する見込みのため",
    referenceNote: "2026年上期の予実比較と成果台帳",
    decidedOn: "2026-06-30",
  };
}

describe("decision records", () => {
  it("editor records a decision with audit event", async () => {
    await setup();
    const record = await addDecisionRecord(editorId, organizationId, baseInput());
    expect(record.title).toBe("来期の予算配分");
    const audits = await prisma.auditEvent.findMany({
      where: { entityType: "decision_record", entityId: record.id },
    });
    expect(audits).toHaveLength(1);
  });

  it("rejects empty decision, empty rationale, invalid date", async () => {
    await setup();
    await expect(
      addDecisionRecord(editorId, organizationId, { ...baseInput(), decision: " " }),
    ).rejects.toMatchObject({ code: "INVALID_DECISION" });
    await expect(
      addDecisionRecord(editorId, organizationId, { ...baseInput(), rationale: "" }),
    ).rejects.toMatchObject({ code: "INVALID_RATIONALE" });
    await expect(
      addDecisionRecord(editorId, organizationId, { ...baseInput(), decidedOn: "2026/06/30" }),
    ).rejects.toMatchObject({ code: "INVALID_DATE" });
  });

  it("links an outcome in the same organization only", async () => {
    await setup();
    const outcome = await createOutcome(editorId, organizationId, {
      title: "参照する成果",
      kind: "TECHNOLOGY",
    });
    const record = await addDecisionRecord(editorId, organizationId, {
      ...baseInput(),
      outcomeId: outcome.id,
    });
    expect(record.outcomeId).toBe(outcome.id);
    await expect(
      addDecisionRecord(editorId, organizationId, { ...baseInput(), outcomeId: randomUUID() }),
    ).rejects.toMatchObject({ code: "INVALID_OUTCOME" });
  });

  it("viewer can list but cannot record", async () => {
    await setup();
    await expect(addDecisionRecord(viewerId, organizationId, baseInput())).rejects.toThrow();
    await addDecisionRecord(editorId, organizationId, baseInput());
    const records = await listDecisionRecords(viewerId, organizationId);
    expect(records.length).toBeGreaterThan(0);
    expect(records[0].decidedBy?.email).toContain("dec-editor");
  });
  it("normalizes CRLF newlines so browser maxLength input is not rejected", async () => {
    await setup();
    // 改行込み1000文字（LF換算）が CRLF 送信でも登録できる
    const body = "あ".repeat(990) + "\r\n" + "い".repeat(9);
    expect(body.length).toBeGreaterThan(1000); // CRLFのままなら1000超
    const record = await addDecisionRecord(editorId, organizationId, {
      title: "改行テスト",
      decision: body,
      rationale: "複数行の根拠",
      decidedOn: "2026-06-30",
    });
    expect(record.decision.length).toBeLessThanOrEqual(1000);
    expect(record.decision).not.toContain("\r");
  });
});

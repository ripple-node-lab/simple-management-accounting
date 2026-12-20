import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  addTrustDispute,
  addTrustEvent,
  getTrustProfile,
  removeTrustEvent,
  resolveTrustDispute,
} from "@/server/trust/service";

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
    data: { name: `Dispute ${runId}` },
  });
  organizationId = organization.id;
  const editor = await prisma.user.create({
    data: { email: `disp-editor-${runId}@example.com`, name: "Editor" },
  });
  const viewer = await prisma.user.create({
    data: { email: `disp-viewer-${runId}@example.com`, name: "Viewer" },
  });
  const admin = await prisma.user.create({
    data: { email: `disp-admin-${runId}@example.com`, name: "Admin" },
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

async function newEvent(subjectUserId: string): Promise<string> {
  const event = await addTrustEvent(editorId, organizationId, {
    subjectUserId,
    category: "EXPERTISE",
    rationale: "専門知識で解決",
    certainty: "MEDIUM",
    occurredOn: "2026-06-15",
  });
  return event.id;
}

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { name: { contains: runId } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
});

describe("trust disputes", () => {
  it("editor files a dispute with audit event", async () => {
    await setup();
    const eventId = await newEvent(editorId);
    const dispute = await addTrustDispute(editorId, organizationId, eventId, "根拠が不正確");
    expect(dispute.status).toBe("OPEN");
    const audits = await prisma.auditEvent.findMany({
      where: { entityType: "trust_dispute", entityId: dispute.id },
    });
    expect(audits).toHaveLength(1);
  });

  it("rejects empty reason and duplicate open dispute by same user", async () => {
    await setup();
    const eventId = await newEvent(editorId);
    await expect(addTrustDispute(editorId, organizationId, eventId, " ")).rejects.toMatchObject({
      code: "INVALID_REASON",
    });
    await addTrustDispute(editorId, organizationId, eventId, "異議1");
    await expect(addTrustDispute(editorId, organizationId, eventId, "異議2")).rejects.toMatchObject(
      { code: "DUPLICATE_DISPUTE" },
    );
    // 別ユーザーは申し立てできる
    const other = await addTrustDispute(adminId, organizationId, eventId, "別ユーザーの異議");
    expect(other.status).toBe("OPEN");
  });

  it("resolve requires note; withdraw restricted to filer", async () => {
    await setup();
    const eventId = await newEvent(editorId);
    const dispute = await addTrustDispute(editorId, organizationId, eventId, "再検証してほしい");
    await expect(
      resolveTrustDispute(adminId, organizationId, dispute.id, { status: "RESOLVED" }),
    ).rejects.toMatchObject({ code: "INVALID_NOTE" });
    // 他人は取り下げできない
    await expect(
      resolveTrustDispute(adminId, organizationId, dispute.id, { status: "WITHDRAWN" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // 本人は取り下げできる
    const withdrawn = await resolveTrustDispute(editorId, organizationId, dispute.id, {
      status: "WITHDRAWN",
    });
    expect(withdrawn.status).toBe("WITHDRAWN");
    // 終了済みは再操作不可
    await expect(
      resolveTrustDispute(editorId, organizationId, dispute.id, { status: "WITHDRAWN" }),
    ).rejects.toMatchObject({ code: "ALREADY_CLOSED" });
  });

  it("resolution with note succeeds and writes audit", async () => {
    await setup();
    const eventId = await newEvent(editorId);
    const dispute = await addTrustDispute(editorId, organizationId, eventId, "確認依頼");
    const resolved = await resolveTrustDispute(adminId, organizationId, dispute.id, {
      status: "RESOLVED",
      resolutionNote: "再検証のうえ記録を修正した",
    });
    expect(resolved.status).toBe("RESOLVED");
    const audits = await prisma.auditEvent.findMany({
      where: { entityType: "trust_dispute", entityId: dispute.id, action: "trust_dispute.closed" },
    });
    expect(audits).toHaveLength(1);
  });

  it("viewer cannot file disputes", async () => {
    await setup();
    const eventId = await newEvent(editorId);
    await expect(
      addTrustDispute(viewerId, organizationId, eventId, "viewerの異議"),
    ).rejects.toThrow();
  });

  it("cannot delete trust event while open dispute exists, can after resolving", async () => {
    await setup();
    const eventId = await newEvent(editorId);
    const dispute = await addTrustDispute(adminId, organizationId, eventId, "評価が不当");
    await expect(removeTrustEvent(editorId, organizationId, eventId)).rejects.toMatchObject({
      code: "OPEN_DISPUTES_EXIST",
    });
    expect(await prisma.trustEvent.findUnique({ where: { id: eventId } })).not.toBeNull();
    // 異議を解決すれば削除できる
    await resolveTrustDispute(editorId, organizationId, dispute.id, {
      status: "RESOLVED",
      resolutionNote: "根拠を確認し説明済み",
    });
    await removeTrustEvent(editorId, organizationId, eventId);
    expect(await prisma.trustEvent.findUnique({ where: { id: eventId } })).toBeNull();
  });

  it("profile separates self and third-party counts without scoring", async () => {
    await setup();
    await addTrustEvent(editorId, organizationId, {
      subjectUserId: editorId,
      category: "EXECUTION",
      rationale: "自己申告",
      certainty: "LOW",
      occurredOn: "2026-06-01",
    });
    await addTrustEvent(adminId, organizationId, {
      subjectUserId: editorId,
      category: "EXECUTION",
      rationale: "第三者からの評価",
      certainty: "HIGH",
      occurredOn: "2026-06-02",
    });
    const profile = await getTrustProfile(viewerId, organizationId, editorId);
    expect(profile.counts.EXECUTION.SELF).toBe(1);
    expect(profile.counts.EXECUTION.THIRD_PARTY).toBe(1);
    // スコア・合計値は提供しない
    expect("score" in profile.counts).toBe(false);
    expect("total" in profile.counts).toBe(false);
  });
});

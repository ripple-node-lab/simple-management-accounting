import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { getAiSettings, requireAiEnabled, updateAiSettings } from "@/server/ai/settings";
import { requestAiCompletion, setAiFetcherForTest } from "@/server/ai/client";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let adminId = "";
let editorId = "";
let viewerId = "";
const createdUserIds: string[] = [];

async function setup() {
  if (organizationId) {
    return;
  }
  const organization = await prisma.organization.create({
    data: { name: `AiOrg ${runId}` },
  });
  organizationId = organization.id;
  const admin = await prisma.user.create({
    data: { email: `ai-admin-${runId}@example.com`, name: "Admin" },
  });
  const editor = await prisma.user.create({
    data: { email: `ai-editor-${runId}@example.com`, name: "Editor" },
  });
  const viewer = await prisma.user.create({
    data: { email: `ai-viewer-${runId}@example.com`, name: "Viewer" },
  });
  createdUserIds.push(admin.id, editor.id, viewer.id);
  adminId = admin.id;
  editorId = editor.id;
  viewerId = viewer.id;
  await prisma.membership.createMany({
    data: [
      { userId: adminId, organizationId, role: "ADMIN" as Role },
      { userId: editorId, organizationId, role: "EDITOR" as Role },
      { userId: viewerId, organizationId, role: "VIEWER" as Role },
    ],
  });
}

afterEach(() => {
  setAiFetcherForTest(null);
});

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { name: { contains: runId } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
});

describe("ai settings", () => {
  it("defaults to disabled and MINIMAL scope when no row exists", async () => {
    await setup();
    const settings = await getAiSettings(viewerId, organizationId);
    expect(settings.aiEnabled).toBe(false);
    expect(settings.dataScope).toBe("MINIMAL");
  });

  it("admin can enable and set scope with audit event", async () => {
    await setup();
    const settings = await updateAiSettings(adminId, organizationId, {
      aiEnabled: true,
      dataScope: "STANDARD",
    });
    expect(settings.aiEnabled).toBe(true);
    expect(settings.dataScope).toBe("STANDARD");
    const audits = await prisma.auditEvent.findMany({
      where: { organizationId, action: "ai_settings.updated" },
    });
    expect(audits).toHaveLength(1);
    const metadata = audits[0].metadata as { before: unknown; after: { aiEnabled: boolean } };
    expect(metadata.before).toBeNull();
    expect(metadata.after.aiEnabled).toBe(true);
    // 無効化への再更新も記録される（beforeに前回値が入る）
    await updateAiSettings(adminId, organizationId, { aiEnabled: false, dataScope: "MINIMAL" });
    const auditsAfter = await prisma.auditEvent.findMany({
      where: { organizationId, action: "ai_settings.updated" },
      orderBy: { createdAt: "asc" },
    });
    expect(auditsAfter).toHaveLength(2);
    const second = auditsAfter[1].metadata as { before: { aiEnabled: boolean; dataScope: string } };
    expect(second.before).toEqual({ aiEnabled: true, dataScope: "STANDARD" });
  });

  it("non-admin cannot update settings; non-member cannot read", async () => {
    await setup();
    await expect(
      updateAiSettings(editorId, organizationId, { aiEnabled: true, dataScope: "MINIMAL" }),
    ).rejects.toThrow();
    const outsider = await prisma.user.create({
      data: { email: `ai-outsider-${runId}@example.com` },
    });
    createdUserIds.push(outsider.id);
    await expect(getAiSettings(outsider.id, organizationId)).rejects.toThrow();
  });

  it("rejects invalid scope value", async () => {
    await setup();
    await expect(
      updateAiSettings(adminId, organizationId, { aiEnabled: true, dataScope: "FULL" }),
    ).rejects.toMatchObject({ code: "INVALID_SCOPE" });
  });

  it("requireAiEnabled rejects when disabled and passes with scope when enabled", async () => {
    await setup();
    await expect(requireAiEnabled(editorId, organizationId)).rejects.toMatchObject({
      code: "AI_DISABLED",
    });
    await updateAiSettings(adminId, organizationId, { aiEnabled: true, dataScope: "MINIMAL" });
    const result = await requireAiEnabled(editorId, organizationId);
    expect(result.dataScope).toBe("MINIMAL");
    // viewerはEDITOR未満なのでAI機能を利用できない
    await expect(requireAiEnabled(viewerId, organizationId)).rejects.toThrow();
  });
});

describe("requestAiCompletion", () => {
  it("MINIMAL scope excludes freeText from the payload sent to the provider", async () => {
    await setup();
    await updateAiSettings(adminId, organizationId, { aiEnabled: true, dataScope: "MINIMAL" });
    let capturedMessages: { role: string; content: string }[] = [];
    setAiFetcherForTest(async ({ messages }) => {
      capturedMessages = messages;
      return "推定結果";
    });
    process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || "test-key";
    const result = await requestAiCompletion({
      organizationId,
      actorUserId: editorId,
      feature: "category_suggestion",
      scope: "MINIMAL",
      payload: {
        aggregates: { amount: "10000", type: "EXPENSE" },
        freeText: { memo: "秘密の摘要A社" },
      },
      systemPrompt: "system",
      userInstruction: "分類を推定してください",
      targetPeriod: "2026-12",
    });
    expect(result.content).toBe("推定結果");
    const sent = JSON.stringify(capturedMessages);
    expect(sent).toContain("10000");
    expect(sent).not.toContain("秘密の摘要");
    expect(result.payloadSent.memo).toBeUndefined();
  });

  it("STANDARD scope includes freeText and writes audit with hash and categories", async () => {
    await setup();
    let capturedMessages: { role: string; content: string }[] = [];
    setAiFetcherForTest(async ({ messages }) => {
      capturedMessages = messages;
      return "ok";
    });
    await requestAiCompletion({
      organizationId,
      actorUserId: editorId,
      feature: "anomaly_detection",
      scope: "STANDARD",
      payload: {
        aggregates: { count: 3 },
        freeText: { memo: "摘要テキスト" },
      },
      systemPrompt: "system",
      userInstruction: "異常値を指摘してください",
      targetPeriod: "2026-12",
    });
    expect(JSON.stringify(capturedMessages)).toContain("摘要テキスト");
    const audits = await prisma.auditEvent.findMany({
      where: { organizationId, action: "ai.requested", actorUserId: editorId },
      orderBy: { createdAt: "desc" },
    });
    expect(audits.length).toBeGreaterThanOrEqual(1);
    const metadata = audits[0].metadata as {
      feature: string;
      scope: string;
      dataCategories: string[];
      inputHash: string;
      model: string;
      promptVersion: number;
      targetPeriod: string;
    };
    expect(metadata.feature).toBe("anomaly_detection");
    expect(metadata.scope).toBe("STANDARD");
    expect(metadata.dataCategories).toContain("freeText:memo");
    expect(metadata.inputHash).toMatch(/^[0-9a-f]{64}$/);
    expect(metadata.promptVersion).toBe(1);
    expect(metadata.targetPeriod).toBe("2026-12");
    expect(metadata.model.length).toBeGreaterThan(0);
  });

  it("MINIMAL audit records freeText exclusion instead of keys", async () => {
    await setup();
    setAiFetcherForTest(async () => "ok");
    await requestAiCompletion({
      organizationId,
      actorUserId: editorId,
      feature: "variance_explanation",
      scope: "MINIMAL",
      payload: { aggregates: { diff: "5000" }, freeText: { memo: "非送信" } },
      systemPrompt: "s",
      userInstruction: "u",
    });
    const audits = await prisma.auditEvent.findMany({
      where: { organizationId, action: "ai.requested", entityType: "ai_request" },
      orderBy: { createdAt: "desc" },
    });
    const metadata = audits[0].metadata as { dataCategories: string[] };
    expect(metadata.dataCategories).toContain("freeText:excluded-by-scope");
    expect(metadata.dataCategories.join()).not.toContain("freeText:memo");
  });
});

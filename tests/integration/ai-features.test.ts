import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { setAiFetcherForTest } from "@/server/ai/client";
import {
  detectMonthlyAnomalies,
  explainMonthlyVariance,
  suggestCategoryForTransaction,
} from "@/server/ai/features";
import { createCategory, createTransaction } from "@/server/accounting/service";

process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || "test-key";

const prisma = new PrismaClient();
const runId = randomUUID();
const createdUserIds: string[] = [];

async function createUser(label: string): Promise<string> {
  const user = await prisma.user.create({
    data: { email: `aifeature-${label}-${runId}-${randomUUID()}@example.com`, name: label },
  });
  createdUserIds.push(user.id);
  return user.id;
}

async function setupEnabledOrg(label: string, scope: "MINIMAL" | "STANDARD" = "STANDARD") {
  const organization = await prisma.organization.create({
    data: { name: `AiFeature ${label} ${runId}` },
  });
  const ownerId = await createUser(`${label}-owner`);
  await prisma.membership.create({
    data: { userId: ownerId, organizationId: organization.id, role: "OWNER" as Role },
  });
  await prisma.organizationAiSettings.create({
    data: { organizationId: organization.id, aiEnabled: true, dataScope: scope },
  });
  return { ownerId, organizationId: organization.id };
}

afterEach(() => {
  setAiFetcherForTest(null);
});

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { name: { contains: runId } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
});

describe("AI補助機能", () => {
  it("分類候補: JSON応答からリスト内の候補だけを返す", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("suggest");
    const category = await createCategory(ownerId, organizationId, {
      name: "通信費",
      type: "EXPENSE",
      sortOrder: "10",
    });
    setAiFetcherForTest(async () =>
      JSON.stringify({
        suggestions: [
          { category: "通信費", reason: "携帯代のため" },
          { category: "存在しない分類", reason: "リスト外" },
          { category: 123, reason: "型不正" },
        ],
      }),
    );
    const result = await suggestCategoryForTransaction(ownerId, organizationId, {
      memo: "携帯電話料金",
      type: "EXPENSE",
    });
    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0].category).toBe(category.name);
    expect(result.rawContent).toBeNull();
  });

  it("分類候補: 摘要が空ならエラーでAI送信しない", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("emptymemo");
    let called = false;
    setAiFetcherForTest(async () => {
      called = true;
      return "";
    });
    await expect(
      suggestCategoryForTransaction(ownerId, organizationId, { memo: "  ", type: "EXPENSE" }),
    ).rejects.toMatchObject({ code: "INVALID_MEMO" });
    expect(called).toBe(false);
  });

  it("分類候補: 収支区分が不正ならエラー", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("badtype");
    await expect(
      suggestCategoryForTransaction(ownerId, organizationId, { memo: "x", type: "TRANSFER" }),
    ).rejects.toMatchObject({ code: "INVALID_TYPE" });
  });

  it("分類候補: 有効な分類がない区分ではエラー", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("nocat");
    await expect(
      suggestCategoryForTransaction(ownerId, organizationId, { memo: "売上", type: "INCOME" }),
    ).rejects.toMatchObject({ code: "NO_CATEGORIES" });
  });

  it("分類候補: JSONとして解釈できない応答はrawContentに回す", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("raw");
    await createCategory(ownerId, organizationId, {
      name: "通信費",
      type: "EXPENSE",
      sortOrder: "10",
    });
    setAiFetcherForTest(async () => "よくわかりませんが通信費かもしれません");
    const result = await suggestCategoryForTransaction(ownerId, organizationId, {
      memo: "携帯代",
      type: "EXPENSE",
    });
    expect(result.suggestions).toHaveLength(0);
    expect(result.rawContent).toContain("通信費");
  });

  it("分類候補: 無効化された分類は候補リストに含めない", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("inactive");
    const inactive = await createCategory(ownerId, organizationId, {
      name: "旧通信費",
      type: "EXPENSE",
      sortOrder: "10",
    });
    await prisma.category.update({ where: { id: inactive.id }, data: { isActive: false } });
    await createCategory(ownerId, organizationId, {
      name: "通信費",
      type: "EXPENSE",
      sortOrder: "20",
    });
    let sentMessages = "";
    setAiFetcherForTest(async (request) => {
      sentMessages = JSON.stringify(request.messages);
      return JSON.stringify({ suggestions: [] });
    });
    await suggestCategoryForTransaction(ownerId, organizationId, { memo: "携帯", type: "EXPENSE" });
    expect(sentMessages).not.toContain("旧通信費");
  });

  it("変動の説明: 対象月に明細がない場合はエラー", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("varnodata");
    await expect(explainMonthlyVariance(ownerId, organizationId, "2026-01")).rejects.toMatchObject({
      code: "NO_DATA",
    });
  });

  it("変動の説明: 当月と前月の集計がペイロードに含まれ対象期間が監査に記録される", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("variance");
    const category = await createCategory(ownerId, organizationId, {
      name: "売上",
      type: "INCOME",
      sortOrder: "10",
    });
    await createTransaction(ownerId, organizationId, {
      type: "INCOME",
      occurredOn: "2026-01-15",
      amount: "100000",
      currency: "JPY",
      categoryId: category.id,
    });
    await createTransaction(ownerId, organizationId, {
      type: "INCOME",
      occurredOn: "2025-12-15",
      amount: "50000",
      currency: "JPY",
      categoryId: category.id,
    });
    let sentMessages = "";
    setAiFetcherForTest(async (request) => {
      sentMessages = JSON.stringify(request.messages);
      return "推定です。売上が増加しました。";
    });
    const result = await explainMonthlyVariance(ownerId, organizationId, "2026-01");
    expect(result.explanation).toContain("売上");
    expect(sentMessages).toContain("100000");
    expect(sentMessages).toContain("50000");
    const audit = await prisma.auditEvent.findFirst({
      where: {
        organizationId,
        action: "ai.requested",
        metadata: { path: ["feature"], equals: "variance_explanation" },
      },
    });
    expect(audit).not.toBeNull();
    expect((audit?.metadata as { targetPeriod?: string }).targetPeriod).toBe("2026-01");
  });

  it("変動の説明: 不正な月形式はエラー", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("badmonth");
    await expect(explainMonthlyVariance(ownerId, organizationId, "2026/01")).rejects.toMatchObject({
      code: "INVALID_MONTH",
    });
  });

  it("異常値の指摘: 明細がない月はエラー、ある月は指摘文を返し上位明細を送信する", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("anomaly");
    const category = await createCategory(ownerId, organizationId, {
      name: "仕入",
      type: "EXPENSE",
      sortOrder: "10",
    });
    await expect(detectMonthlyAnomalies(ownerId, organizationId, "2026-01")).rejects.toMatchObject({
      code: "NO_DATA",
    });
    await createTransaction(ownerId, organizationId, {
      type: "EXPENSE",
      occurredOn: "2026-01-10",
      amount: "999999",
      currency: "JPY",
      categoryId: category.id,
      description: "大口の仕入",
    });
    let sentMessages = "";
    setAiFetcherForTest(async (request) => {
      sentMessages = JSON.stringify(request.messages);
      return "推定です。999999円の支出が突出しています。";
    });
    const result = await detectMonthlyAnomalies(ownerId, organizationId, "2026-01");
    expect(result.anomalies).toContain("突出");
    expect(sentMessages).toContain("999999");
    expect(sentMessages).toContain("大口の仕入");
  });

  it("MINIMALスコープでは摘要が送信されない", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("minimal", "MINIMAL");
    const category = await createCategory(ownerId, organizationId, {
      name: "仕入",
      type: "EXPENSE",
      sortOrder: "10",
    });
    await createTransaction(ownerId, organizationId, {
      type: "EXPENSE",
      occurredOn: "2026-01-10",
      amount: "10000",
      currency: "JPY",
      categoryId: category.id,
      description: "秘密の仕入先",
    });
    let sentMessages = "";
    setAiFetcherForTest(async (request) => {
      sentMessages = JSON.stringify(request.messages);
      return "指摘なし";
    });
    await detectMonthlyAnomalies(ownerId, organizationId, "2026-01");
    expect(sentMessages).not.toContain("秘密の仕入先");
    // 個別明細（金額・取引日）は集計値ではないためMINIMALでは送信しない
    expect(sentMessages).not.toContain("2026-01-10");
  });

  it("MINIMALスコープでは分類候補を利用できない（摘要が送信できないため）", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("minimal-suggest", "MINIMAL");
    await createCategory(ownerId, organizationId, {
      name: "通信費",
      type: "EXPENSE",
      sortOrder: "10",
    });
    let called = false;
    setAiFetcherForTest(async () => {
      called = true;
      return "";
    });
    await expect(
      suggestCategoryForTransaction(ownerId, organizationId, { memo: "携帯代", type: "EXPENSE" }),
    ).rejects.toMatchObject({ code: "AI_SCOPE_INSUFFICIENT" });
    expect(called).toBe(false);
  });

  it("分類候補: suggestionsが配列でない応答でもクラッシュせずrawContentに回す", async () => {
    const { ownerId, organizationId } = await setupEnabledOrg("notarray");
    await createCategory(ownerId, organizationId, {
      name: "通信費",
      type: "EXPENSE",
      sortOrder: "10",
    });
    setAiFetcherForTest(async () => JSON.stringify({ suggestions: { category: "通信費" } }));
    const result = await suggestCategoryForTransaction(ownerId, organizationId, {
      memo: "携帯代",
      type: "EXPENSE",
    });
    expect(result.suggestions).toHaveLength(0);
    expect(result.rawContent).toContain("通信費");
  });

  it("AI無効の組織では全機能が拒否される", async () => {
    const organization = await prisma.organization.create({ data: { name: `AiOff ${runId}` } });
    const ownerId = await createUser("off-owner");
    await prisma.membership.create({
      data: { userId: ownerId, organizationId: organization.id, role: "OWNER" as Role },
    });
    await expect(
      suggestCategoryForTransaction(ownerId, organization.id, { memo: "x", type: "EXPENSE" }),
    ).rejects.toMatchObject({ code: "AI_DISABLED" });
    await expect(explainMonthlyVariance(ownerId, organization.id, "2026-01")).rejects.toMatchObject(
      {
        code: "AI_DISABLED",
      },
    );
    await expect(detectMonthlyAnomalies(ownerId, organization.id, "2026-01")).rejects.toMatchObject(
      {
        code: "AI_DISABLED",
      },
    );
  });

  it("閲覧権限のみの利用者はAI補助を利用できない", async () => {
    const { organizationId } = await setupEnabledOrg("rbac");
    const viewerId = await createUser("rbac-viewer");
    await prisma.membership.create({
      data: { userId: viewerId, organizationId, role: "VIEWER" as Role },
    });
    await expect(
      suggestCategoryForTransaction(viewerId, organizationId, { memo: "x", type: "EXPENSE" }),
    ).rejects.toThrow();
  });
});

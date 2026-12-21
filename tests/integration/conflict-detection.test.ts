import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { detectConflictsOfInterest } from "@/server/trust/conflicts";

const prisma = new PrismaClient();
const runId = randomUUID();
const createdUserIds: string[] = [];

async function createUser(label: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `conflict-${label}-${runId}-${randomUUID()}@example.com`,
      name: `User ${label}`,
    },
  });
  createdUserIds.push(user.id);
  return user.id;
}

async function setupOrg(label: string, memberCount = 1) {
  const organization = await prisma.organization.create({
    data: { name: `Conflict ${label} ${runId}` },
  });
  const memberIds: string[] = [];
  for (let i = 0; i < memberCount; i += 1) {
    const userId = await createUser(`${label}-${i}`);
    await prisma.membership.create({
      data: {
        userId,
        organizationId: organization.id,
        role: (i === 0 ? "OWNER" : "EDITOR") as Role,
      },
    });
    memberIds.push(userId);
  }
  return { organizationId: organization.id, memberIds };
}

function trustEventInput(
  subjectUserId: string,
  evaluatorId: string | null,
  evaluatorKind: "SELF" | "THIRD_PARTY",
  outcomeId?: string,
) {
  return {
    subjectUserId,
    evaluatorId,
    evaluatorKind,
    category: "EXECUTION" as const,
    rationale: "テスト用の根拠",
    certainty: "MEDIUM" as const,
    occurredOn: new Date("2026-01-15"),
    outcomeId,
  };
}

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { name: { contains: runId } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
});

describe("利益相反の自動検出", () => {
  it("記録がない組織では検出されない", async () => {
    const { organizationId, memberIds } = await setupOrg("empty");
    const signals = await detectConflictsOfInterest(memberIds[0], organizationId);
    expect(signals).toHaveLength(0);
  });

  it("相互評価: 互いに第三者評価した組合せを検出する", async () => {
    const { organizationId, memberIds } = await setupOrg("mutual", 3);
    const [a, b, c] = memberIds;
    // A→B, B→A は相互。A→C は一方的なので対象外。
    await prisma.trustEvent.createMany({
      data: [
        { organizationId, ...trustEventInput(b, a, "THIRD_PARTY") },
        { organizationId, ...trustEventInput(a, b, "THIRD_PARTY") },
        { organizationId, ...trustEventInput(c, a, "THIRD_PARTY") },
      ],
    });
    const signals = await detectConflictsOfInterest(a, organizationId);
    const mutual = signals.filter((signal) => signal.kind === "MUTUAL_EVALUATION");
    expect(mutual).toHaveLength(1);
    expect(mutual[0].detail).toContain("User mutual-0");
    expect(mutual[0].detail).toContain("User mutual-1");
    expect(mutual[0].detail).not.toContain("User mutual-2と");
  });

  it("相互評価: 自己評価は相互評価の対象にしない", async () => {
    const { organizationId, memberIds } = await setupOrg("selfonly", 2);
    const [a, b] = memberIds;
    await prisma.trustEvent.createMany({
      data: [
        { organizationId, ...trustEventInput(a, a, "SELF") },
        { organizationId, ...trustEventInput(b, b, "SELF") },
      ],
    });
    const signals = await detectConflictsOfInterest(a, organizationId);
    expect(signals.filter((signal) => signal.kind === "MUTUAL_EVALUATION")).toHaveLength(0);
  });

  it("成果への利害: 自分が作成した成果に紐づく信用イベントを第三者評価した場合に検出", async () => {
    const { organizationId, memberIds } = await setupOrg("interest", 2);
    const [creator, subject] = memberIds;
    const outcome = await prisma.outcome.create({
      data: {
        organizationId,
        title: "成果X",
        kind: "KNOWLEDGE",
        createdById: creator,
      },
    });
    await prisma.trustEvent.create({
      data: { organizationId, ...trustEventInput(subject, creator, "THIRD_PARTY", outcome.id) },
    });
    const signals = await detectConflictsOfInterest(creator, organizationId);
    const interest = signals.filter((signal) => signal.kind === "OUTCOME_INTEREST");
    expect(interest).toHaveLength(1);
    expect(interest[0].detail).toContain("成果X");
  });

  it("成果への利害: 他人が作成した成果への評価は検出しない", async () => {
    const { organizationId, memberIds } = await setupOrg("nointerest", 2);
    const [creator, evaluator] = memberIds;
    const outcome = await prisma.outcome.create({
      data: { organizationId, title: "成果Y", kind: "KNOWLEDGE", createdById: creator },
    });
    await prisma.trustEvent.create({
      data: { organizationId, ...trustEventInput(creator, evaluator, "THIRD_PARTY", outcome.id) },
    });
    const signals = await detectConflictsOfInterest(creator, organizationId);
    expect(signals.filter((signal) => signal.kind === "OUTCOME_INTEREST")).toHaveLength(0);
  });

  it("評価の偏り: 第三者評価が3件以上すべて「高」の評価者を検出し、2件以下や「中」混在は対象外", async () => {
    const { organizationId, memberIds } = await setupOrg("skew", 3);
    const [skewed, mixed, few] = memberIds;
    const outcome = await prisma.outcome.create({
      data: { organizationId, title: "成果Z", kind: "KNOWLEDGE", createdById: skewed },
    });
    const evalData = (
      evaluatorId: string,
      evaluatorName: string,
      rating: "LOW" | "MEDIUM" | "HIGH",
    ) => ({
      outcomeId: outcome.id,
      axis: "ORIGINALITY" as const,
      rating,
      rationale: "テスト用",
      evaluatedOn: new Date("2026-01-15"),
      evaluatorId,
      evaluatorKind: "THIRD_PARTY" as const,
      evaluatorName,
    });
    await prisma.outcomeEvaluation.createMany({
      data: [
        evalData(skewed, "評価者甲", "HIGH"),
        evalData(skewed, "評価者甲", "HIGH"),
        evalData(skewed, "評価者甲", "HIGH"),
        evalData(mixed, "評価者乙", "HIGH"),
        evalData(mixed, "評価者乙", "HIGH"),
        evalData(mixed, "評価者乙", "MEDIUM"),
        evalData(few, "評価者丙", "HIGH"),
        evalData(few, "評価者丙", "HIGH"),
      ],
    });
    const signals = await detectConflictsOfInterest(skewed, organizationId);
    const skew = signals.filter((signal) => signal.kind === "RATING_SKEW");
    expect(skew).toHaveLength(1);
    expect(skew[0].detail).toContain("評価者甲");
  });

  it("評価の偏り: 代理入力では入力担当者ではなく評価者名で集計する", async () => {
    const { organizationId, memberIds } = await setupOrg("proxy", 2);
    const [inputter, other] = memberIds;
    const outcome = await prisma.outcome.create({
      data: { organizationId, title: "成果W", kind: "KNOWLEDGE", createdById: other },
    });
    const evalData = (
      evaluatorId: string,
      evaluatorName: string,
      rating: "LOW" | "MEDIUM" | "HIGH",
    ) => ({
      outcomeId: outcome.id,
      axis: "ORIGINALITY" as const,
      rating,
      rationale: "テスト用",
      evaluatedOn: new Date("2026-01-15"),
      evaluatorId,
      evaluatorKind: "THIRD_PARTY" as const,
      evaluatorName,
    });
    // 同じ入力担当者が別々の評価者の「高」を入力 → 入力担当者に帰属させないので検出しない
    await prisma.outcomeEvaluation.createMany({
      data: [
        evalData(inputter, "評価者A", "HIGH"),
        evalData(inputter, "評価者B", "HIGH"),
        evalData(inputter, "評価者C", "HIGH"),
      ],
    });
    let signals = await detectConflictsOfInterest(inputter, organizationId);
    expect(signals.filter((signal) => signal.kind === "RATING_SKEW")).toHaveLength(0);

    // 逆に同一評価者の評価を別の担当者が入力しても検出する
    await prisma.outcomeEvaluation.createMany({
      data: [
        evalData(inputter, "評価者D", "HIGH"),
        evalData(other, "評価者D", "HIGH"),
        evalData(inputter, "評価者D", "HIGH"),
      ],
    });
    signals = await detectConflictsOfInterest(inputter, organizationId);
    const skew = signals.filter((signal) => signal.kind === "RATING_SKEW");
    expect(skew).toHaveLength(1);
    expect(skew[0].detail).toContain("評価者D");
  });

  it("自己評価への依存: 3件中2件以上が自己評価なら検出し、少数なら対象外", async () => {
    const { organizationId, memberIds } = await setupOrg("reliance", 3);
    const [dependent, balanced, outsider] = memberIds;
    const ev = (subject: string, evaluator: string | null, kind: "SELF" | "THIRD_PARTY") => ({
      organizationId,
      ...trustEventInput(subject, evaluator, kind),
    });
    await prisma.trustEvent.createMany({
      data: [
        ev(dependent, dependent, "SELF"),
        ev(dependent, dependent, "SELF"),
        ev(dependent, outsider, "THIRD_PARTY"),
        ev(balanced, balanced, "SELF"),
        ev(balanced, outsider, "THIRD_PARTY"),
        ev(balanced, outsider, "THIRD_PARTY"),
      ],
    });
    const signals = await detectConflictsOfInterest(dependent, organizationId);
    const reliance = signals.filter((signal) => signal.kind === "SELF_RELIANCE");
    expect(reliance).toHaveLength(1);
    expect(reliance[0].detail).toContain("User reliance-0");
    expect(reliance[0].detail).toContain("3件中2件");
  });

  it("別組織の記録は検出に影響しない", async () => {
    const { organizationId, memberIds } = await setupOrg("isolation", 2);
    const other = await prisma.organization.create({ data: { name: `Conflict Other ${runId}` } });
    const [a, b] = memberIds;
    // 別組織で相互評価があっても、この組織では検出されない
    await prisma.trustEvent.createMany({
      data: [
        { organizationId: other.id, ...trustEventInput(b, a, "THIRD_PARTY") },
        { organizationId: other.id, ...trustEventInput(a, b, "THIRD_PARTY") },
      ],
    });
    const signals = await detectConflictsOfInterest(a, organizationId);
    expect(signals).toHaveLength(0);
  });

  it("組織外の利用者は検出を実行できない", async () => {
    const { organizationId } = await setupOrg("rbac-c");
    const outsider = await createUser("outsider-c");
    await expect(detectConflictsOfInterest(outsider, organizationId)).rejects.toThrow();
  });
});

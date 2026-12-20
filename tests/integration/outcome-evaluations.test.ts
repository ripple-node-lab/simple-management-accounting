import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  addOutcomeEvaluation,
  addOutcomeMetric,
  removeOutcomeEvaluation,
  removeOutcomeMetric,
} from "@/server/outcomes/evaluations";
import { createOutcome, inactivateOutcome } from "@/server/outcomes/service";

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
    data: { name: `OutcomeEval ${runId}` },
  });
  organizationId = organization.id;
  const editor = await prisma.user.create({
    data: { email: `oeval-editor-${runId}@example.com`, name: "Editor" },
  });
  const viewer = await prisma.user.create({
    data: { email: `oeval-viewer-${runId}@example.com`, name: "Viewer" },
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

async function newOutcome(title: string): Promise<string> {
  const outcome = await createOutcome(editorId, organizationId, { title, kind: "KNOWLEDGE" });
  return outcome.id;
}

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { name: { contains: runId } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
});

describe("outcome metrics and evaluations", () => {
  it("editor records a quantitative metric with decimal precision", async () => {
    await setup();
    const outcomeId = await newOutcome("m1");
    const metric = await addOutcomeMetric(editorId, organizationId, outcomeId, {
      name: "利用チーム数",
      unit: "チーム",
      period: "2026-04",
      value: "3.5",
      note: "前期",
    });
    expect(metric.value.toString()).toBe("3.5");
    expect(metric.period).toBe("2026-04");
  });

  it("rejects duplicate metric for same name+unit+period but allows different unit", async () => {
    await setup();
    const outcomeId = await newOutcome("m2");
    const base = { name: "利用率", unit: "%", period: "2026-04", value: "80" };
    await addOutcomeMetric(editorId, organizationId, outcomeId, base);
    await expect(addOutcomeMetric(editorId, organizationId, outcomeId, base)).rejects.toMatchObject(
      { code: "DUPLICATE_METRIC" },
    );
    const other = await addOutcomeMetric(editorId, organizationId, outcomeId, {
      ...base,
      unit: "件",
    });
    expect(other.unit).toBe("件");
  });

  it("accepts zero as a measured value and rejects comma-formatted input", async () => {
    await setup();
    const outcomeId = await newOutcome("m2b");
    const zero = await addOutcomeMetric(editorId, organizationId, outcomeId, {
      name: "欠陥件数",
      unit: "件",
      period: "2026-04",
      value: "0",
    });
    expect(zero.value.toString()).toBe("0");
    await expect(
      addOutcomeMetric(editorId, organizationId, outcomeId, {
        name: "利用率",
        unit: "%",
        period: "2026-04",
        value: "1,5",
      }),
    ).rejects.toMatchObject({ code: "INVALID_VALUE" });
  });

  it("rejects values exceeding 15 integer digits with input error not server error", async () => {
    await setup();
    const outcomeId = await newOutcome("m2c");
    await expect(
      addOutcomeMetric(editorId, organizationId, outcomeId, {
        name: "巨大な値",
        unit: "件",
        period: "2026-04",
        value: "1234567890123456",
      }),
    ).rejects.toMatchObject({ code: "INVALID_VALUE" });
    // 15桁ちょうどは登録できる
    const maxOk = await addOutcomeMetric(editorId, organizationId, outcomeId, {
      name: "巨大な値",
      unit: "件",
      period: "2026-05",
      value: "999999999999999",
    });
    expect(maxOk.value.toString()).toBe("999999999999999");
  });

  it("rejects invalid period format and empty name", async () => {
    await setup();
    const outcomeId = await newOutcome("m3");
    await expect(
      addOutcomeMetric(editorId, organizationId, outcomeId, {
        name: "x",
        unit: "件",
        period: "2026/04",
        value: "1",
      }),
    ).rejects.toMatchObject({ code: "INVALID_PERIOD" });
    await expect(
      addOutcomeMetric(editorId, organizationId, outcomeId, {
        name: "  ",
        unit: "件",
        period: "2026-04",
        value: "1",
      }),
    ).rejects.toMatchObject({ code: "INVALID_NAME" });
  });

  it("viewer cannot add a metric", async () => {
    await setup();
    const outcomeId = await newOutcome("m4");
    await expect(
      addOutcomeMetric(viewerId, organizationId, outcomeId, {
        name: "x",
        unit: "件",
        period: "2026-04",
        value: "1",
      }),
    ).rejects.toThrow();
  });

  it("editor records qualitative evaluation with rationale and evaluator kind", async () => {
    await setup();
    const outcomeId = await newOutcome("m5");
    const evaluation = await addOutcomeEvaluation(editorId, organizationId, outcomeId, {
      axis: "REUSABILITY",
      rating: "HIGH",
      rationale: "2部門で再利用された",
      evaluatedOn: "2026-06-15",
      evaluatorKind: "THIRD_PARTY",
      evaluatorName: "営業部 山田",
    });
    expect(evaluation.evaluatorKind).toBe("THIRD_PARTY");
    expect(evaluation.evaluatorName).toBe("営業部 山田");
    const audits = await prisma.auditEvent.findMany({
      where: { entityType: "outcome_evaluation", entityId: evaluation.id },
    });
    expect(audits).toHaveLength(1);
  });

  it("rejects evaluation without rationale or with invalid axis", async () => {
    await setup();
    const outcomeId = await newOutcome("m6");
    await expect(
      addOutcomeEvaluation(editorId, organizationId, outcomeId, {
        axis: "ORIGINALITY",
        rating: "LOW",
        rationale: "  ",
        evaluatedOn: "2026-06-15",
        evaluatorKind: "SELF",
      }),
    ).rejects.toMatchObject({ code: "INVALID_RATIONALE" });
    await expect(
      addOutcomeEvaluation(editorId, organizationId, outcomeId, {
        axis: "NUMERIC_SCORE",
        rating: "LOW",
        rationale: "x",
        evaluatedOn: "2026-06-15",
        evaluatorKind: "SELF",
      }),
    ).rejects.toMatchObject({ code: "INVALID_AXIS" });
  });

  it("third-party evaluation requires evaluator name", async () => {
    await setup();
    const outcomeId = await newOutcome("m5b");
    await expect(
      addOutcomeEvaluation(editorId, organizationId, outcomeId, {
        axis: "REUSABILITY",
        rating: "HIGH",
        rationale: "x",
        evaluatedOn: "2026-06-15",
        evaluatorKind: "THIRD_PARTY",
      }),
    ).rejects.toMatchObject({ code: "INVALID_EVALUATOR_NAME" });
    // 自己評価では名前不要
    const selfEval = await addOutcomeEvaluation(editorId, organizationId, outcomeId, {
      axis: "REUSABILITY",
      rating: "LOW",
      rationale: "x",
      evaluatedOn: "2026-06-15",
      evaluatorKind: "SELF",
    });
    expect(selfEval.evaluatorName).toBeNull();
  });

  it("cannot add metric or evaluation to inactivated outcome", async () => {
    await setup();
    const other = await createOutcome(editorId, organizationId, {
      title: "無効化対象",
      kind: "TECHNOLOGY",
    });
    await inactivateOutcome(editorId, organizationId, other.id);
    await expect(
      addOutcomeMetric(editorId, organizationId, other.id, {
        name: "x",
        unit: "件",
        period: "2026-04",
        value: "1",
      }),
    ).rejects.toMatchObject({ code: "INACTIVE_OUTCOME" });
    await expect(
      addOutcomeEvaluation(editorId, organizationId, other.id, {
        axis: "OTHER",
        rating: "MEDIUM",
        rationale: "x",
        evaluatedOn: "2026-06-15",
        evaluatorKind: "SELF",
      }),
    ).rejects.toMatchObject({ code: "INACTIVE_OUTCOME" });
  });

  it("removal deletes the record and writes before-snapshot audit", async () => {
    await setup();
    const outcomeId = await newOutcome("m8");
    const metric = await addOutcomeMetric(editorId, organizationId, outcomeId, {
      name: "件数",
      unit: "件",
      period: "2026-05",
      value: "12",
    });
    await removeOutcomeMetric(editorId, organizationId, metric.id);
    expect(await prisma.outcomeMetric.findUnique({ where: { id: metric.id } })).toBeNull();
    const audits = await prisma.auditEvent.findMany({
      where: {
        entityType: "outcome_metric",
        entityId: metric.id,
        action: "outcome_metric.deleted",
      },
    });
    expect(audits).toHaveLength(1);
    expect((audits[0].metadata as { before: { value: string } }).before.value).toBe("12");

    const evaluation = await addOutcomeEvaluation(editorId, organizationId, outcomeId, {
      axis: "OTHER",
      rating: "MEDIUM",
      rationale: "メモ",
      evaluatedOn: "2026-06-01",
      evaluatorKind: "SELF",
    });
    await removeOutcomeEvaluation(editorId, organizationId, evaluation.id);
    expect(await prisma.outcomeEvaluation.findUnique({ where: { id: evaluation.id } })).toBeNull();
  });

  it("cannot remove metric or evaluation from inactivated outcome", async () => {
    await setup();
    const outcome = await createOutcome(editorId, organizationId, {
      title: "削除禁止対象",
      kind: "TECHNOLOGY",
    });
    const metric = await addOutcomeMetric(editorId, organizationId, outcome.id, {
      name: "件数",
      unit: "件",
      period: "2026-04",
      value: "1",
    });
    const evaluation = await addOutcomeEvaluation(editorId, organizationId, outcome.id, {
      axis: "OTHER",
      rating: "LOW",
      rationale: "x",
      evaluatedOn: "2026-06-01",
      evaluatorKind: "SELF",
    });
    await inactivateOutcome(editorId, organizationId, outcome.id);
    await expect(removeOutcomeMetric(editorId, organizationId, metric.id)).rejects.toMatchObject({
      code: "INACTIVE_OUTCOME",
    });
    await expect(
      removeOutcomeEvaluation(editorId, organizationId, evaluation.id),
    ).rejects.toMatchObject({ code: "INACTIVE_OUTCOME" });
    // 記録は残っている
    expect(await prisma.outcomeMetric.findUnique({ where: { id: metric.id } })).not.toBeNull();
    expect(
      await prisma.outcomeEvaluation.findUnique({ where: { id: evaluation.id } }),
    ).not.toBeNull();
  });

  it("evaluation date is validated", async () => {
    await setup();
    const outcomeId = await newOutcome("m9");
    await expect(
      addOutcomeEvaluation(editorId, organizationId, outcomeId, {
        axis: "OTHER",
        rating: "MEDIUM",
        rationale: "x",
        evaluatedOn: "2026/06/01",
        evaluatorKind: "SELF",
      }),
    ).rejects.toMatchObject({ code: "INVALID_DATE" });
  });
});

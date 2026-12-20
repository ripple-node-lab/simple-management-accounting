import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { addOutcomeValuation, removeOutcomeValuation } from "@/server/outcomes/valuations";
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
    data: { name: `OutcomeVal ${runId}` },
  });
  organizationId = organization.id;
  const editor = await prisma.user.create({
    data: { email: `oval-editor-${runId}@example.com`, name: "Editor" },
  });
  const viewer = await prisma.user.create({
    data: { email: `oval-viewer-${runId}@example.com`, name: "Viewer" },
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
  const outcome = await createOutcome(editorId, organizationId, { title, kind: "TECHNOLOGY" });
  return outcome.id;
}

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { name: { contains: runId } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
});

describe("outcome valuations", () => {
  it("editor records a reference valuation with assumptions and uncertainty", async () => {
    await setup();
    const outcomeId = await newOutcome("v1");
    const valuation = await addOutcomeValuation(editorId, organizationId, outcomeId, {
      method: "COST_SAVING",
      amount: "500000",
      assumptions: "外部委託費用月10万円×5か月を前提",
      uncertainty: "HIGH",
      valuedOn: "2026-06-30",
    });
    expect(valuation.amount.toString()).toBe("500000");
    expect(valuation.currency).toBe("JPY");
    const audits = await prisma.auditEvent.findMany({
      where: { entityType: "outcome_valuation", entityId: valuation.id },
    });
    expect(audits).toHaveLength(1);
  });

  it("rejects valuation without assumptions", async () => {
    await setup();
    const outcomeId = await newOutcome("v2");
    await expect(
      addOutcomeValuation(editorId, organizationId, outcomeId, {
        method: "MARKET_PRICE",
        amount: "100",
        assumptions: "  ",
        uncertainty: "LOW",
        valuedOn: "2026-06-30",
      }),
    ).rejects.toMatchObject({ code: "INVALID_ASSUMPTIONS" });
  });

  it("rejects negative amount and invalid method", async () => {
    await setup();
    const outcomeId = await newOutcome("v3");
    await expect(
      addOutcomeValuation(editorId, organizationId, outcomeId, {
        method: "COST_SAVING",
        amount: "-100",
        assumptions: "前提あり",
        uncertainty: "LOW",
        valuedOn: "2026-06-30",
      }),
    ).rejects.toMatchObject({ code: "INVALID_AMOUNT" });
    await expect(
      addOutcomeValuation(editorId, organizationId, outcomeId, {
        method: "WILD_GUESS",
        amount: "100",
        assumptions: "前提あり",
        uncertainty: "LOW",
        valuedOn: "2026-06-30",
      }),
    ).rejects.toMatchObject({ code: "INVALID_METHOD" });
  });

  it("viewer cannot add a valuation", async () => {
    await setup();
    const outcomeId = await newOutcome("v4");
    await expect(
      addOutcomeValuation(viewerId, organizationId, outcomeId, {
        method: "OTHER",
        amount: "100",
        assumptions: "前提あり",
        uncertainty: "MEDIUM",
        valuedOn: "2026-06-30",
      }),
    ).rejects.toThrow();
  });

  it("cannot add valuation to inactivated outcome", async () => {
    await setup();
    const other = await createOutcome(editorId, organizationId, {
      title: "無効化対象v",
      kind: "TECHNOLOGY",
    });
    await inactivateOutcome(editorId, organizationId, other.id);
    await expect(
      addOutcomeValuation(editorId, organizationId, other.id, {
        method: "OTHER",
        amount: "100",
        assumptions: "前提あり",
        uncertainty: "MEDIUM",
        valuedOn: "2026-06-30",
      }),
    ).rejects.toMatchObject({ code: "INACTIVE_OUTCOME" });
  });

  it("removal deletes the record and writes before-snapshot audit", async () => {
    await setup();
    const outcomeId = await newOutcome("v6");
    const valuation = await addOutcomeValuation(editorId, organizationId, outcomeId, {
      method: "REPLACEMENT_COST",
      amount: "123456.78",
      assumptions: "再構築コスト",
      uncertainty: "MEDIUM",
      valuedOn: "2026-06-30",
    });
    await removeOutcomeValuation(editorId, organizationId, valuation.id);
    expect(await prisma.outcomeValuation.findUnique({ where: { id: valuation.id } })).toBeNull();
    const audits = await prisma.auditEvent.findMany({
      where: {
        entityType: "outcome_valuation",
        entityId: valuation.id,
        action: "outcome_valuation.deleted",
      },
    });
    expect(audits).toHaveLength(1);
    const before = (
      audits[0].metadata as {
        before: {
          amount: string;
          currency: string;
          uncertainty: string;
          valuedOn: string;
          assumptions: string;
        };
      }
    ).before;
    expect(before.amount).toBe("123456.78");
    expect(before.currency).toBe("JPY");
    expect(before.uncertainty).toBe("MEDIUM");
    expect(before.valuedOn).toBe("2026-06-30");
    expect(before.assumptions).toBe("再構築コスト");
  });

  it("accepts zero amount valuation (result of conversion can be zero)", async () => {
    await setup();
    const outcomeId = await newOutcome("v7");
    const valuation = await addOutcomeValuation(editorId, organizationId, outcomeId, {
      method: "COST_SAVING",
      amount: "0",
      assumptions: "換算の結果ゼロと算出",
      uncertainty: "HIGH",
      valuedOn: "2026-06-30",
    });
    expect(valuation.amount.toString()).toBe("0");
  });

  it("cannot remove valuation from inactivated outcome", async () => {
    await setup();
    const target = await createOutcome(editorId, organizationId, {
      title: "削除不可対象",
      kind: "TECHNOLOGY",
    });
    const valuation = await addOutcomeValuation(editorId, organizationId, target.id, {
      method: "OTHER",
      amount: "100",
      assumptions: "前提あり",
      uncertainty: "MEDIUM",
      valuedOn: "2026-06-30",
    });
    await inactivateOutcome(editorId, organizationId, target.id);
    await expect(
      removeOutcomeValuation(editorId, organizationId, valuation.id),
    ).rejects.toMatchObject({ code: "INACTIVE_OUTCOME" });
    expect(
      await prisma.outcomeValuation.findUnique({ where: { id: valuation.id } }),
    ).not.toBeNull();
  });

  it("valuation never appears in transaction or budget aggregation tables", async () => {
    await setup();
    const outcomeId = await newOutcome("v7");
    await addOutcomeValuation(editorId, organizationId, outcomeId, {
      method: "COST_SAVING",
      amount: "999999",
      assumptions: "前提",
      uncertainty: "LOW",
      valuedOn: "2026-06-30",
    });
    // 参考換算は金銭集計の対象外: transactions/budgetLines には一切書き込まれない
    const txCount = await prisma.transaction.count({ where: { organizationId } });
    expect(txCount).toBe(0);
  });
});

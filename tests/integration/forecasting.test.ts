import { PrismaClient, type Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createTransaction } from "@/server/accounting/service";
import { createScenario, computeScenarioForecast } from "@/server/forecasting/service";
import { monthKeyOf, addMonthKeys } from "@/server/forecasting/forecast";

const prisma = new PrismaClient();
const runId = randomUUID();
let organizationId = "";
let adminId = "";
let viewerId = "";
const createdUserIds: string[] = [];

async function setup() {
  if (organizationId) {
    return;
  }
  const organization = await prisma.organization.create({ data: { name: `Forecast ${runId}` } });
  organizationId = organization.id;
  const admin = await prisma.user.create({
    data: { email: `forecast-admin-${runId}@example.com`, name: "Forecast Admin" },
  });
  const viewer = await prisma.user.create({
    data: { email: `forecast-viewer-${runId}@example.com`, name: "Forecast Viewer" },
  });
  createdUserIds.push(admin.id, viewer.id);
  adminId = admin.id;
  viewerId = viewer.id;
  await prisma.membership.createMany({
    data: [
      { userId: adminId, organizationId, role: "ADMIN" as Role },
      { userId: viewerId, organizationId, role: "VIEWER" as Role },
    ],
  });
}

describe("scenario forecasting", () => {
  it("creates a scenario with audit event", async () => {
    await setup();
    const scenario = await createScenario(adminId, organizationId, {
      name: "保守的シナリオ",
      method: "MONTHLY_AVERAGE",
      lookbackMonths: "3",
      note: "増収を見込まない",
    });
    expect(scenario.method).toBe("MONTHLY_AVERAGE");
    const events = await prisma.auditEvent.findMany({
      where: { entityType: "scenario", entityId: scenario.id, action: "scenario.created" },
    });
    expect(events).toHaveLength(1);
  });

  it("rejects duplicate scenario names in the same organization", async () => {
    await setup();
    await createScenario(adminId, organizationId, {
      name: "重複テスト",
      method: "MONTHLY_AVERAGE",
    });
    await expect(
      createScenario(adminId, organizationId, {
        name: "重複テスト",
        method: "SAME_MONTH_LAST_YEAR",
      }),
    ).rejects.toMatchObject({ code: "DUPLICATE_NAME" });
  });

  it("rejects invalid inputs", async () => {
    await setup();
    await expect(
      createScenario(adminId, organizationId, { name: "", method: "MONTHLY_AVERAGE" }),
    ).rejects.toMatchObject({ code: "INVALID_NAME" });
    await expect(
      createScenario(adminId, organizationId, {
        name: "x",
        method: "MONTHLY_AVERAGE",
        lookbackMonths: "0",
      }),
    ).rejects.toMatchObject({ code: "INVALID_LOOKBACK" });
    await expect(
      createScenario(viewerId, organizationId, { name: "x", method: "MONTHLY_AVERAGE" }),
    ).rejects.toThrow();
  });

  it("computes forecast months separated from actual months", async () => {
    await setup();
    // 直近3か月に実績を作る
    const current = monthKeyOf(new Date());
    for (let offset = 1; offset <= 3; offset += 1) {
      const month = addMonthKeys(current, -offset);
      await createTransaction(adminId, organizationId, {
        occurredOn: `${month}-10`,
        type: "INCOME",
        amount: "90000",
        description: `売上${month}`,
      });
      await createTransaction(adminId, organizationId, {
        occurredOn: `${month}-11`,
        type: "EXPENSE",
        amount: "30000",
        description: `費用${month}`,
      });
    }
    const scenario = await createScenario(adminId, organizationId, {
      name: "平均テスト",
      method: "MONTHLY_AVERAGE",
      lookbackMonths: "3",
    });
    const view = await computeScenarioForecast(adminId, organizationId, scenario.id, 6);
    expect(view.months).toHaveLength(6);

    // 当月は実績があれば確定、なければ予測
    const currentRow = view.months[0];
    expect(currentRow.month).toBe(current);

    // 翌月は予測: 3か月平均 90000/30000
    const nextRow = view.months.find((entry) => !entry.hasActuals && entry.forecast);
    expect(nextRow).toBeTruthy();
    if (nextRow?.forecast) {
      expect(nextRow.forecast.income?.toString()).toBe("90000");
      expect(nextRow.forecast.expense?.toString()).toBe("30000");
      expect(nextRow.forecast.basisMonths.length).toBeGreaterThan(0);
    }
  });

  it("same-month-last-year scenario returns null without prior year actuals", async () => {
    await setup();
    const scenario = await createScenario(adminId, organizationId, {
      name: "前年同月テスト",
      method: "SAME_MONTH_LAST_YEAR",
    });
    const view = await computeScenarioForecast(adminId, organizationId, scenario.id, 3);
    const forecastRows = view.months.filter((entry) => !entry.hasActuals);
    for (const row of forecastRows) {
      // 1年前に実績がない組織なので算出不可
      expect(row.forecast?.income ?? null).toBeNull();
    }
  });

  it("allows viewers to read forecasts", async () => {
    await setup();
    const scenario = await createScenario(adminId, organizationId, {
      name: "viewer参照",
      method: "MONTHLY_AVERAGE",
    });
    await expect(
      computeScenarioForecast(viewerId, organizationId, scenario.id),
    ).resolves.toBeTruthy();
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

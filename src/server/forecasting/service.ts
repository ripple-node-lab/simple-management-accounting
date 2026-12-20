import { ForecastMethod } from "@prisma/client";
import { recordAuditEvent } from "@/server/audit";
import { AccountingInputError } from "@/server/accounting/validation";
import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";
import {
  addMonthKeys,
  aggregateMonthlyTypeTotals,
  forecastByMonthlyAverage,
  forecastBySameMonthLastYear,
  monthKeyOf,
  type ForecastMonthResult,
} from "@/server/forecasting/forecast";

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

export type ScenarioInput = {
  name: string;
  method: string;
  lookbackMonths?: string;
  note?: string;
};

export function normalizeScenarioInput(input: ScenarioInput): {
  name: string;
  method: ForecastMethod;
  parameters: { lookbackMonths?: number };
  note: string | null;
} {
  const name = input.name.trim();
  if (!name) {
    inputError("INVALID_NAME", "シナリオ名を入力してください。");
  }
  if (name.length > 50) {
    inputError("INVALID_NAME", "シナリオ名は50文字以内にしてください。");
  }
  if (input.method !== "MONTHLY_AVERAGE" && input.method !== "SAME_MONTH_LAST_YEAR") {
    inputError("INVALID_METHOD", "予測方法を選択してください。");
  }
  const parameters: { lookbackMonths?: number } = {};
  if (input.method === "MONTHLY_AVERAGE") {
    const lookback = Number(input.lookbackMonths ?? "3");
    if (!Number.isInteger(lookback) || lookback < 1 || lookback > 24) {
      inputError("INVALID_LOOKBACK", "平均の対象月数は1〜24の整数にしてください。");
    }
    parameters.lookbackMonths = lookback;
  }
  const note = input.note?.trim() ? input.note.trim().slice(0, 200) : null;
  return { name, method: input.method, parameters, note };
}

export async function createScenario(userId: string, organizationId: string, input: ScenarioInput) {
  await requireOrganizationAccess(userId, organizationId, "EDITOR");
  const normalized = normalizeScenarioInput(input);
  return prisma.$transaction(async (tx) => {
    const existing = await tx.scenario.findFirst({
      where: { organizationId, name: normalized.name },
      select: { id: true },
    });
    if (existing) {
      inputError("DUPLICATE_NAME", "同じ名前のシナリオがすでにあります。");
    }
    const scenario = await tx.scenario.create({
      data: {
        organizationId,
        name: normalized.name,
        method: normalized.method,
        parameters: normalized.parameters,
        note: normalized.note,
        createdById: userId,
      },
    });
    await recordAuditEvent(
      {
        organizationId,
        actorUserId: userId,
        action: "scenario.created",
        entityType: "scenario",
        entityId: scenario.id,
        metadata: {
          after: {
            name: scenario.name,
            method: scenario.method,
            parameters: normalized.parameters,
          },
        },
      },
      tx,
    );
    return scenario;
  });
}

export type ScenarioForecastView = {
  scenario: {
    id: string;
    name: string;
    method: ForecastMethod;
    parameters: unknown;
    note: string | null;
    createdAt: Date;
  };
  months: {
    month: string;
    hasActuals: boolean;
    actualIncome: string | null;
    actualExpense: string | null;
    forecast: ForecastMonthResult | null;
  }[];
};

// 予測は保存せず確定実績から決定的に再計算する。前提（シナリオ）だけを保存する。
export async function computeScenarioForecast(
  userId: string,
  organizationId: string,
  scenarioId: string,
  horizonMonths = 12,
): Promise<ScenarioForecastView> {
  await requireOrganizationAccess(userId, organizationId, "VIEWER");
  const scenario = await prisma.scenario.findFirst({
    where: { id: scenarioId, organizationId },
  });
  if (!scenario) {
    inputError("SCENARIO_NOT_FOUND", "シナリオが見つかりません。");
  }

  const transactions = await prisma.transaction.findMany({
    where: { organizationId },
    select: { type: true, occurredOn: true, amount: true },
  });
  const actuals = aggregateMonthlyTypeTotals(transactions);
  const currentMonth = monthKeyOf(new Date());
  const lookbackMonths =
    scenario.method === "MONTHLY_AVERAGE"
      ? Number((scenario.parameters as { lookbackMonths?: number } | null)?.lookbackMonths ?? 3)
      : 0;

  const months: ScenarioForecastView["months"] = [];
  for (let offset = 0; offset < horizonMonths; offset += 1) {
    const month = addMonthKeys(currentMonth, offset);
    const actual = actuals.find((entry) => entry.month === month);
    const hasActuals = actual?.hasActuals === true;
    let forecast: ForecastMonthResult | null = null;
    if (!hasActuals) {
      forecast =
        scenario.method === "MONTHLY_AVERAGE"
          ? forecastByMonthlyAverage(actuals, month, lookbackMonths)
          : forecastBySameMonthLastYear(actuals, month);
    }
    months.push({
      month,
      hasActuals,
      actualIncome: hasActuals ? actual.income.toString() : null,
      actualExpense: hasActuals ? actual.expense.toString() : null,
      forecast,
    });
  }

  return {
    scenario: {
      id: scenario.id,
      name: scenario.name,
      method: scenario.method,
      parameters: scenario.parameters,
      note: scenario.note,
      createdAt: scenario.createdAt,
    },
    months,
  };
}

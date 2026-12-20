import Link from "next/link";
import { Prisma } from "@prisma/client";
import { formatMoney } from "@/server/accounting/validation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import { computeScenarioForecast } from "@/server/forecasting/service";
import { AccountingInputError } from "@/server/accounting/validation";
import { notFound } from "next/navigation";

function currencySymbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat("ja-JP", { style: "currency", currency }).formatToParts(0);
    const symbol = parts.find((part) => part.type === "currency")?.value ?? currency;
    return symbol === "￥" ? "¥" : symbol;
  } catch {
    return currency;
  }
}

const methodLabels: Record<string, string> = {
  MONTHLY_AVERAGE: "月次平均",
  SAME_MONTH_LAST_YEAR: "前年同月",
};

export default async function ScenarioForecastPage({
  params,
}: {
  params: Promise<{ organizationId: string; scenarioId: string }>;
}) {
  const { organizationId, scenarioId } = await params;
  const { session } = await requireOrganizationSession(organizationId);
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true, defaultCurrency: true },
  });
  const symbol = currencySymbol(organization.defaultCurrency);

  let view;
  try {
    view = await computeScenarioForecast(session.user.id, organizationId, scenarioId);
  } catch (error) {
    if (error instanceof AccountingInputError) {
      notFound();
    }
    throw error;
  }

  function formatAmount(value: string | null | Prisma.Decimal): string {
    if (value === null) {
      return "算出不可";
    }
    const decimal = new Prisma.Decimal(value.toString());
    return `${decimal.isNegative() ? "-" : ""}${symbol}${formatMoney(decimal.abs())}`;
  }

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto max-w-4xl">
        <Link
          href={`/organizations/${organizationId}/forecasts`}
          className="text-sm text-slate-500 hover:underline"
        >
          ← 予測シナリオ
        </Link>
        <h1 className="mt-3 text-2xl font-bold">{view.scenario.name}</h1>
        <p className="mt-1 text-sm text-slate-600">
          方法: {methodLabels[view.scenario.method] ?? view.scenario.method} / 作成:{" "}
          {view.scenario.createdAt.toISOString().slice(0, 19).replace("T", " ")}
          {view.scenario.note ? ` / 前提: ${view.scenario.note}` : ""}
        </p>
        <p className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          予測は推定値です。確定実績とは色とバッジで区別して表示します。実績のない月を0円としては扱わず、根拠となる実績がない場合は「算出不可」と表示します。
        </p>

        <section className="mt-4 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-4 py-3">月</th>
                  <th className="px-4 py-3 text-center">区分</th>
                  <th className="px-4 py-3 text-right">収入</th>
                  <th className="px-4 py-3 text-right">支出</th>
                  <th className="px-4 py-3 text-right">収支差額</th>
                  <th className="px-4 py-3">根拠</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {view.months.map((month) => {
                  const income = month.hasActuals
                    ? month.actualIncome
                    : (month.forecast?.income ?? null);
                  const expense = month.hasActuals
                    ? month.actualExpense
                    : (month.forecast?.expense ?? null);
                  const balance =
                    income !== null && expense !== null
                      ? new Prisma.Decimal(income.toString()).minus(expense.toString())
                      : null;
                  return (
                    <tr
                      key={month.month}
                      className={month.hasActuals ? "" : "bg-violet-50/50 italic"}
                    >
                      <td className="px-4 py-3 font-medium">{month.month}</td>
                      <td className="px-4 py-3 text-center">
                        {month.hasActuals ? (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 not-italic">
                            確定
                          </span>
                        ) : (
                          <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-800 not-italic">
                            予測
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">{formatAmount(income)}</td>
                      <td className="px-4 py-3 text-right">{formatAmount(expense)}</td>
                      <td className="px-4 py-3 text-right">
                        {balance === null ? "算出不可" : formatAmount(balance)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 not-italic">
                        {month.hasActuals
                          ? "確定実績"
                          : month.forecast && month.forecast.basisMonths.length > 0
                            ? `実績: ${month.forecast.basisMonths.join(", ")}`
                            : "根拠となる実績なし"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

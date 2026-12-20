import Link from "next/link";
import { Prisma } from "@prisma/client";
import { formatMoney } from "@/server/accounting/validation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import { getProfitabilityReport } from "@/server/reporting/service";
import { parseMonthInput } from "@/server/reporting/aggregation";

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function currentMonthJst(): string {
  const now = new Date();
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 7);
}

function currencySymbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat("ja-JP", { style: "currency", currency }).formatToParts(0);
    const symbol = parts.find((part) => part.type === "currency")?.value ?? currency;
    return symbol === "￥" ? "¥" : symbol;
  } catch {
    return currency;
  }
}

export default async function ProfitabilityPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  const { session } = await requireOrganizationSession(organizationId);
  const requestedMonth = firstParam(query.month);
  let selectedMonth = currentMonthJst();
  if (requestedMonth) {
    try {
      parseMonthInput(requestedMonth);
      selectedMonth = requestedMonth;
    } catch {
      selectedMonth = currentMonthJst();
    }
  }
  const dimension = firstParam(query.dimension) === "project" ? "project" : "department";

  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true, defaultCurrency: true },
  });
  const symbol = currencySymbol(organization.defaultCurrency);
  const report = await getProfitabilityReport(
    session.user.id,
    organizationId,
    selectedMonth,
    dimension,
  );
  const dimensionLabel = dimension === "department" ? "部門" : "プロジェクト";
  const alternateDimension = dimension === "department" ? "project" : "department";
  const alternateLabel = dimension === "department" ? "プロジェクト別" : "部門別";

  function formatAmount(value: Prisma.Decimal): string {
    return `${value.isNegative() ? "-" : ""}${symbol}${formatMoney(value.abs())}`;
  }

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto max-w-5xl">
        <Link href="/" className="text-sm text-slate-500 hover:underline">
          ← ホーム
        </Link>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">{organization.name} の採算分析</h1>
            <p className="mt-1 text-sm text-slate-600">
              入出金ベースの確定実績を{dimensionLabel}
              ごとに集計した簡易採算です。会計上の利益ではありません。
            </p>
          </div>
          <div className="flex gap-2 text-sm font-medium">
            <Link
              href={`/organizations/${organizationId}/dashboard?month=${selectedMonth}`}
              className="rounded-lg border border-slate-300 px-3 py-2 hover:bg-slate-50"
            >
              ダッシュボード
            </Link>
            <Link
              href={`/organizations/${organizationId}/profitability?month=${selectedMonth}&dimension=${alternateDimension}`}
              className="rounded-lg border border-slate-300 px-3 py-2 hover:bg-slate-50"
            >
              {alternateLabel}に切替
            </Link>
          </div>
        </div>

        <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <form method="get" className="flex items-end gap-2">
            <input type="hidden" name="dimension" value={dimension} />
            <label className="text-sm font-medium">
              対象月
              <input
                type="month"
                name="month"
                defaultValue={selectedMonth}
                className="mt-1 rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
              表示
            </button>
          </form>
          {!report.hasAllocations && report.transactionCount > 0 ? (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              対象月に配賦の登録がありません。明細の直接指定だけで集計した簡易採算です。共通費を按分するには明細の編集画面で配賦を登録してください。
            </p>
          ) : null}
        </section>

        {report.transactionCount === 0 ? (
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            対象月の明細はまだありません。欠損月を0円の実績としては扱いません。
          </p>
        ) : (
          <section className="mt-4 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-lg font-semibold">
                {selectedMonth} の{dimensionLabel}別採算
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                採算は「収入−費用」です。配賦されなかった金額は未割当行に含め、隠しません。
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-slate-600">
                  <tr>
                    <th className="px-4 py-3">{dimensionLabel}</th>
                    <th className="px-4 py-3 text-right">収入</th>
                    <th className="px-4 py-3 text-right">費用</th>
                    <th className="px-4 py-3 text-right">採算</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.rows.map((row) => (
                    <tr key={row.key} className={row.unitId === null ? "bg-amber-50/60" : ""}>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {row.unitName ?? (row.unitId === null ? "未割当（未配賦を含む）" : "")}
                      </td>
                      <td className="px-4 py-3 text-right">{formatAmount(row.income)}</td>
                      <td className="px-4 py-3 text-right">{formatAmount(row.expense)}</td>
                      <td
                        className={`px-4 py-3 text-right font-semibold ${
                          row.balance.isNegative() ? "text-red-700" : "text-emerald-700"
                        }`}
                      >
                        {formatAmount(row.balance)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-semibold">
                    <td className="px-4 py-3">合計</td>
                    <td className="px-4 py-3 text-right">{formatAmount(report.totalIncome)}</td>
                    <td className="px-4 py-3 text-right">{formatAmount(report.totalExpense)}</td>
                    <td
                      className={`px-4 py-3 text-right ${
                        report.totalBalance.isNegative() ? "text-red-700" : "text-emerald-700"
                      }`}
                    >
                      {formatAmount(report.totalBalance)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

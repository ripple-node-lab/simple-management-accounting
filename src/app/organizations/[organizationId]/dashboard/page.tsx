import Link from "next/link";
import { Prisma, TransactionType } from "@prisma/client";
import { formatDateValue, formatMoney } from "@/server/accounting/validation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import {
  addMonthsUtc,
  monthKeyUtc,
  monthStartUtc,
  parseMonthInput,
  type MonthlyAggregate,
} from "@/server/reporting/aggregation";
import { getDashboardAggregation } from "@/server/reporting/service";
import { getBudgetVariance } from "@/server/budgets/service";
import { formatPercent } from "@/lib/format";
import { DashboardInsights } from "@/components/ai/dashboard-insights";
import { isAiConfigured } from "@/server/ai/client";
import { getAiSettings } from "@/server/ai/settings";
import { hasMinimumRole } from "@/server/rbac/roles";

const typeLabels: Record<TransactionType, string> = {
  INCOME: "収入",
  EXPENSE: "支出",
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function currentMonthJst(): string {
  const jstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return `${jstNow.getUTCFullYear()}-${String(jstNow.getUTCMonth() + 1).padStart(2, "0")}`;
}

function currencySymbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat("ja-JP", { style: "currency", currency }).formatToParts(0);
    const symbol = parts.find((part) => part.type === "currency")?.value ?? currency;
    // IntlはJPYを全角￥で返すが、アプリ内の他画面は半角¥で統一している
    return symbol === "￥" ? "¥" : symbol;
  } catch {
    return currency;
  }
}

function formatCurrency(value: Prisma.Decimal, symbol = "¥"): string {
  return `${value.isNegative() ? "-" : ""}${symbol}${formatMoney(value.abs())}`;
}

function formatSignedCurrency(value: Prisma.Decimal, symbol = "¥"): string {
  if (value.isZero()) {
    return `${symbol}0`;
  }
  return `${value.isNegative() ? "-" : "+"}${symbol}${formatMoney(value.abs())}`;
}

function amountOrMissing(month: MonthlyAggregate, value: Prisma.Decimal, symbol = "¥"): string {
  return month.transactionCount === 0 ? "データなし" : formatCurrency(value, symbol);
}

function growthRate(current: Prisma.Decimal, comparison: Prisma.Decimal): string {
  if (comparison.isZero()) {
    return "算出不可";
  }
  return formatPercent(current.minus(comparison).div(comparison).toNumber());
}

export default async function DashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  const { session, membership } = await requireOrganizationSession(organizationId);
  const aiSettings = await getAiSettings(session.user.id, organizationId);
  const showAiAssist = Boolean(
    aiSettings.aiEnabled && isAiConfigured() && hasMinimumRole(membership.role, "EDITOR"),
  );
  const requestedMonth = firstParam(query.month);
  let selectedMonth = currentMonthJst();
  let monthError = "";
  if (requestedMonth) {
    try {
      parseMonthInput(requestedMonth);
      selectedMonth = requestedMonth;
    } catch {
      monthError = "年月はYYYY-MM形式で指定してください。今月を表示しています。";
    }
  }

  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true, defaultCurrency: true },
  });
  const symbol = currencySymbol(organization.defaultCurrency);
  const report = await getDashboardAggregation(session.user.id, organizationId, selectedMonth);
  const aggregation = report.aggregation;
  const { year, month } = parseMonthInput(selectedMonth);
  const variance = await getBudgetVariance(
    session.user.id,
    organizationId,
    year,
    month,
    firstParam(query.budgetId) || null,
  );
  const monthEndDate = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const selectedStart = monthStartUtc(year, month);
  const firstDay = formatDateValue(selectedStart);
  const lastDay = formatDateValue(new Date(addMonthsUtc(selectedStart, 1).getTime() - 1));
  const previousMonthKey = monthKeyUtc(addMonthsUtc(selectedStart, -1));
  const nextMonthKey = monthKeyUtc(addMonthsUtc(selectedStart, 1));
  const monthQuery = new URLSearchParams({ from: firstDay, to: lastDay });
  const monthTransactionsHref = `/organizations/${organizationId}/transactions?${monthQuery.toString()}`;
  const monthExportHref = `/organizations/${organizationId}/transactions/export?${monthQuery.toString()}`;

  function comparisonRowsFor(
    label: string,
    current: Prisma.Decimal,
    previous: Prisma.Decimal,
    previousYear: Prisma.Decimal,
    allowRate: boolean,
  ) {
    return {
      label,
      current,
      previous,
      previousYear,
      allowRate,
    };
  }

  const comparisonRows = [
    comparisonRowsFor(
      "収入",
      aggregation.currentMonth.income,
      aggregation.previousMonth.income,
      aggregation.previousYearMonth.income,
      true,
    ),
    comparisonRowsFor(
      "支出",
      aggregation.currentMonth.expense,
      aggregation.previousMonth.expense,
      aggregation.previousYearMonth.expense,
      true,
    ),
    comparisonRowsFor(
      "収支差額",
      aggregation.currentMonth.balance,
      aggregation.previousMonth.balance,
      aggregation.previousYearMonth.balance,
      false,
    ),
  ];

  const maxTrendAmount = aggregation.trendMonths.reduce((maximum, month) => {
    let result = maximum;
    if (month.income.gt(result)) {
      result = month.income;
    }
    if (month.expense.gt(result)) {
      result = month.expense;
    }
    return result;
  }, new Prisma.Decimal(0));

  function barWidth(value: Prisma.Decimal): number {
    if (maxTrendAmount.isZero() || value.isZero()) {
      return 0;
    }
    return Math.max(2, Math.min(100, value.div(maxTrendAmount).times(100).toNumber()));
  }

  function drilldownParams(type?: TransactionType, categoryId?: string | null): URLSearchParams {
    const params = new URLSearchParams({ from: firstDay, to: lastDay });
    if (type) {
      params.set("type", type);
    }
    if (categoryId !== undefined) {
      params.set("categoryId", categoryId ?? "uncategorized");
    }
    return params;
  }

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link href="/" className="text-sm text-slate-500 hover:underline">
              ← ホーム
            </Link>
            <h1 className="mt-2 text-2xl font-bold">{organization.name} のダッシュボード</h1>
            <p className="mt-1 text-sm text-slate-600">
              入出金ベースの確定実績を決定的に集計しています。会計上の利益ではありません。
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              href={`/organizations/${organizationId}/transactions`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              収支明細
            </Link>
            <Link
              href={`/organizations/${organizationId}/imports`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              CSV取込
            </Link>
            <Link
              href={`/organizations/${organizationId}/profitability?month=${selectedMonth}`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              採算分析
            </Link>
            <Link
              href={`/organizations/${organizationId}/forecasts`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              予測シナリオ
            </Link>
            <Link
              href={`/organizations/${organizationId}/outcomes`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              成果台帳
            </Link>
            <Link
              href={`/organizations/${organizationId}/trust`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              信用イベント
            </Link>
            <Link
              href={`/organizations/${organizationId}/decisions`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              判断記録
            </Link>
            <Link
              href={`/organizations/${organizationId}/settings/ai`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              AI設定
            </Link>
          </div>
        </header>

        {monthError ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {monthError}
          </p>
        ) : null}

        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <form method="get" className="flex items-end gap-2">
              {variance.budget ? (
                <input type="hidden" name="budgetId" value={variance.budget.id} />
              ) : null}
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
            <div className="flex gap-2 text-sm font-medium">
              <Link
                href={`/organizations/${organizationId}/dashboard?month=${previousMonthKey}${variance.budget ? `&budgetId=${variance.budget.id}` : ""}`}
                className="rounded-lg border border-slate-300 px-3 py-2 hover:bg-slate-50"
              >
                ← 前月
              </Link>
              <Link
                href={`/organizations/${organizationId}/dashboard?month=${nextMonthKey}${variance.budget ? `&budgetId=${variance.budget.id}` : ""}`}
                className="rounded-lg border border-slate-300 px-3 py-2 hover:bg-slate-50"
              >
                次月 →
              </Link>
            </div>
          </div>
          <p className="mt-3 text-sm text-slate-600">
            集計期間: {firstDay} 〜 {lastDay} /{" "}
            <Link href={monthTransactionsHref} className="text-blue-700 hover:underline">
              対象月の明細
            </Link>
            {" / "}
            <Link href={monthExportHref} className="text-blue-700 hover:underline">
              同条件でCSVエクスポート
            </Link>
          </p>
          {showAiAssist ? (
            <DashboardInsights
              key={selectedMonth}
              organizationId={organizationId}
              month={selectedMonth}
            />
          ) : null}
        </section>

        {aggregation.currentMonth.transactionCount === 0 ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            対象月の明細はまだありません。欠損月を0円の実績としては扱いません。
          </p>
        ) : null}

        <section className="grid gap-4 md:grid-cols-4">
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-sm font-medium text-slate-500">収入</h2>
            <p className="mt-2 text-2xl font-bold text-emerald-700">
              {amountOrMissing(aggregation.currentMonth, aggregation.currentMonth.income, symbol)}
            </p>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-sm font-medium text-slate-500">支出</h2>
            <p className="mt-2 text-2xl font-bold text-red-700">
              {amountOrMissing(aggregation.currentMonth, aggregation.currentMonth.expense, symbol)}
            </p>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-sm font-medium text-slate-500">収支差額</h2>
            <p className="mt-2 text-2xl font-bold">
              {amountOrMissing(aggregation.currentMonth, aggregation.currentMonth.balance, symbol)}
            </p>
            <p className="mt-1 text-xs text-slate-500">{organization.defaultCurrency}</p>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-amber-200">
            <h2 className="text-sm font-medium text-amber-700">未分類</h2>
            <p className="mt-2 text-lg font-bold text-amber-800">
              {aggregation.unclassifiedTransactionCount}件
            </p>
            <p className="mt-1 text-xs text-amber-700">
              収入 {formatCurrency(aggregation.unclassifiedIncome, symbol)} / 支出{" "}
              {formatCurrency(aggregation.unclassifiedExpense, symbol)}
            </p>
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">前月比・前年同月比</h2>
            <p className="mt-1 text-sm text-slate-600">
              比較月に明細がない場合は比較不能、分母が0の増減率は算出不可と表示します。収支差額は符号があるため差額のみ示します。
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-3">項目</th>
                  <th className="px-4 py-3 text-right">対象月</th>
                  <th className="px-4 py-3 text-right">前月差</th>
                  <th className="px-4 py-3 text-right">前月比</th>
                  <th className="px-4 py-3 text-right">前年同月差</th>
                  <th className="px-4 py-3 text-right">前年同月比</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {comparisonRows.map((row) => (
                  <tr key={row.label}>
                    <td className="px-4 py-3 font-medium">{row.label}</td>
                    <td className="px-4 py-3 text-right">
                      {amountOrMissing(aggregation.currentMonth, row.current, symbol)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {aggregation.currentMonth.transactionCount === 0 ||
                      aggregation.previousMonth.transactionCount === 0
                        ? "比較不能"
                        : formatSignedCurrency(row.current.minus(row.previous), symbol)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {!row.allowRate
                        ? "—"
                        : aggregation.currentMonth.transactionCount === 0 ||
                            aggregation.previousMonth.transactionCount === 0
                          ? "比較不能"
                          : growthRate(row.current, row.previous)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {aggregation.currentMonth.transactionCount === 0 ||
                      aggregation.previousYearMonth.transactionCount === 0
                        ? "比較不能"
                        : formatSignedCurrency(row.current.minus(row.previousYear), symbol)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {!row.allowRate
                        ? "—"
                        : aggregation.currentMonth.transactionCount === 0 ||
                            aggregation.previousYearMonth.transactionCount === 0
                          ? "比較不能"
                          : growthRate(row.current, row.previousYear)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">対象月の予実比較</h2>
            <p className="mt-1 text-sm text-slate-600">
              差異は「実績−予算」です。収入は差異がプラスなら有利、支出はマイナスなら有利です。予算が0円または未設定の行は達成率を算出しません。
            </p>
            {variance.availableBudgets.length > 0 ? (
              <form method="get" className="mt-3 flex items-end gap-2">
                <input type="hidden" name="month" value={selectedMonth} />
                <label className="text-sm font-medium">
                  予算版
                  <select
                    name="budgetId"
                    defaultValue={variance.budget?.id ?? ""}
                    className="mt-1 block rounded-lg border border-slate-300 px-3 py-2"
                  >
                    {variance.availableBudgets.map((budget) => (
                      <option key={budget.id} value={budget.id}>
                        {budget.name}（{budget.kind === "INITIAL" ? "当初" : "修正"}）
                      </option>
                    ))}
                  </select>
                </label>
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  適用
                </button>
              </form>
            ) : (
              <p className="mt-2 text-sm text-amber-700">
                対象月が属する年度（{variance.fiscalYear}年度）の予算版がありません。
                <Link
                  href={`/organizations/${organizationId}/budgets`}
                  className="ml-1 text-blue-700 hover:underline"
                >
                  予算管理
                </Link>
                で登録すると予実比較が表示されます。
              </p>
            )}
          </div>
          {!variance.hasTransactions ? (
            <p className="px-5 py-8 text-sm text-slate-500">
              対象月の明細がないため予実比較を表示しません。未入力の月を実績0円としては扱いません。
            </p>
          ) : variance.rows.length === 0 ? (
            <p className="px-5 py-8 text-sm text-slate-500">対象月の予算と実績がありません。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-slate-600">
                  <tr>
                    <th className="px-4 py-3">分類</th>
                    <th className="px-4 py-3">収支区分</th>
                    <th className="px-4 py-3 text-right">予算</th>
                    <th className="px-4 py-3 text-right">実績</th>
                    <th className="px-4 py-3 text-right">差異</th>
                    <th className="px-4 py-3 text-right">達成率</th>
                    <th className="px-4 py-3 text-center">判定</th>
                    <th className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {variance.rows.map((row) => {
                    const transactionParams = new URLSearchParams({
                      from: firstDay,
                      to: lastDay,
                      type: row.type,
                      categoryId: row.categoryId ?? "uncategorized",
                    });
                    return (
                      <tr key={`${row.type}:${row.categoryId ?? "uncategorized"}`}>
                        <td className="px-4 py-3 font-medium text-slate-900">{row.categoryName}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {row.type === "INCOME" ? "収入" : "支出"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {row.hasBudget ? formatCurrency(row.budget, symbol) : "予算なし"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {row.actual.isZero() ? "実績なし" : formatCurrency(row.actual, symbol)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {row.hasBudget && row.variance !== null
                            ? formatSignedCurrency(row.variance, symbol)
                            : "算出不可"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {row.achievementRate === null
                            ? "算出不可"
                            : `${(row.achievementRate * 100).toFixed(1)}%`}
                        </td>
                        <td className="px-4 py-3 text-center">
                          {row.favorable === null ? (
                            <span className="text-slate-400">—</span>
                          ) : row.favorable ? (
                            <span className="font-semibold text-emerald-700">有利</span>
                          ) : (
                            <span className="font-semibold text-red-700">不利</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/organizations/${organizationId}/transactions?${transactionParams.toString()}`}
                            className="text-blue-700 hover:underline"
                          >
                            明細
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">対象月の分類別集計</h2>
            <p className="mt-1 text-sm text-slate-600">
              構成比は同じ収支区分の合計を分母にします。未分類も独立した金額として表示します。
            </p>
          </div>
          {aggregation.categories.length === 0 ? (
            <p className="px-5 py-8 text-sm text-slate-500">対象月の明細がありません。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                  <tr>
                    <th className="px-4 py-3">区分</th>
                    <th className="px-4 py-3">分類</th>
                    <th className="px-4 py-3 text-right">金額</th>
                    <th className="px-4 py-3 text-right">構成比</th>
                    <th className="px-4 py-3 text-right">件数</th>
                    <th className="px-4 py-3">ドリルダウン</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {aggregation.categories.map((category) => {
                    const params = drilldownParams(category.type, category.categoryId);
                    return (
                      <tr key={category.key}>
                        <td className="px-4 py-3">{typeLabels[category.type]}</td>
                        <td className="px-4 py-3">
                          {category.categoryName ?? (
                            <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700">
                              未分類
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {formatCurrency(category.total, symbol)}
                        </td>
                        <td className="px-4 py-3 text-right">{formatPercent(category.ratio)}</td>
                        <td className="px-4 py-3 text-right">{category.transactionCount}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <Link
                            href={`/organizations/${organizationId}/transactions?${params.toString()}`}
                            className="font-medium text-blue-700 hover:underline"
                          >
                            明細
                          </Link>
                          {" / "}
                          <Link
                            href={`/organizations/${organizationId}/transactions/export?${params.toString()}`}
                            className="font-medium text-blue-700 hover:underline"
                          >
                            CSV
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">対象月の部門別・プロジェクト別集計</h2>
            <p className="mt-1 text-sm text-slate-600">
              部門・プロジェクトの関連付けは任意です。配賦行がある明細は配賦額で按分し、配賦されなかった残額は未割当に含めます。明細リンクは配賦元の明細を含む一覧を表示するため、一覧の金額合計は按分後の集計額とは一致しません。
            </p>
          </div>
          <div className="grid gap-6 p-5 lg:grid-cols-2">
            {(
              [
                { title: "部門別", rows: report.departments, filterKey: "departmentId" },
                { title: "プロジェクト別", rows: report.projects, filterKey: "projectId" },
              ] as const
            ).map((unit) => (
              <div key={unit.title}>
                <h3 className="text-sm font-semibold text-slate-700">{unit.title}</h3>
                {unit.rows.length ? (
                  <div className="overflow-x-auto">
                    <table className="mt-2 min-w-full divide-y divide-slate-200 text-sm">
                      <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                        <tr>
                          <th className="px-3 py-2">名称</th>
                          <th className="px-3 py-2 text-right">収入</th>
                          <th className="px-3 py-2 text-right">支出</th>
                          <th className="px-3 py-2 text-right">収支差額</th>
                          <th className="px-4 py-2 text-right">明細</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {unit.rows.map((row) => (
                          <tr key={row.key}>
                            <td className="px-3 py-2 font-medium">
                              {row.unitName ?? (
                                <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700">
                                  未割当
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right text-emerald-700 tabular-nums">
                              {formatCurrency(row.income, symbol)}
                            </td>
                            <td className="px-3 py-2 text-right text-red-700 tabular-nums">
                              {formatCurrency(row.expense, symbol)}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {formatSignedCurrency(row.balance, symbol)}
                            </td>
                            <td className="px-4 py-2 text-right">
                              <Link
                                href={`/organizations/${organizationId}/transactions?${unit.filterKey}=${row.unitId ?? "unassigned"}&from=${selectedMonth}-01&to=${monthEndDate}`}
                                className="font-medium text-blue-700 hover:underline"
                              >
                                明細
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-slate-500">対象月の明細がありません。</p>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">12か月推移</h2>
            <p className="mt-1 text-sm text-slate-600">
              明細がない月は0円ではなくデータなしとして表示します。
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-3">月</th>
                  <th className="px-4 py-3 text-right">収入</th>
                  <th className="px-4 py-3 text-right">支出</th>
                  <th className="px-4 py-3 text-right">収支差額</th>
                  <th className="px-4 py-3">推移</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {aggregation.trendMonths.map((month) => (
                  <tr
                    key={month.month}
                    className={month.month === selectedMonth ? "bg-blue-50" : undefined}
                  >
                    <td className="px-4 py-3 font-medium whitespace-nowrap">
                      <Link
                        href={`/organizations/${organizationId}/dashboard?month=${month.month}`}
                        className="hover:underline"
                      >
                        {month.month}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-right text-emerald-700">
                      {amountOrMissing(month, month.income, symbol)}
                    </td>
                    <td className="px-4 py-3 text-right text-red-700">
                      {amountOrMissing(month, month.expense, symbol)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {amountOrMissing(month, month.balance, symbol)}
                    </td>
                    <td className="min-w-48 px-4 py-3">
                      {month.transactionCount === 0 ? (
                        <span className="text-xs text-slate-400">データなし</span>
                      ) : (
                        <div className="space-y-1">
                          <div className="h-2 rounded-full bg-slate-100">
                            <div
                              className="h-2 rounded-full bg-emerald-500"
                              style={{ width: `${barWidth(month.income)}%` }}
                            />
                          </div>
                          <div className="h-2 rounded-full bg-slate-100">
                            <div
                              className="h-2 rounded-full bg-red-500"
                              style={{ width: `${barWidth(month.expense)}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

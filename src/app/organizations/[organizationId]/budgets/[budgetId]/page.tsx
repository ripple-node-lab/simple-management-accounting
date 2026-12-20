import Link from "next/link";
import { notFound } from "next/navigation";
import type { BudgetKind, TransactionType } from "@prisma/client";
import { saveBudgetLinesAction } from "@/server/budgets/actions";
import { budgetLinesVersionToken } from "@/server/budgets/service";
import { fiscalYearMonths } from "@/server/budgets/validation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import { hasMinimumRole } from "@/server/rbac/roles";

const kindLabels: Record<BudgetKind, string> = {
  INITIAL: "当初予算",
  REVISED: "修正予算",
};

const typeLabels: Record<TransactionType, string> = {
  INCOME: "収入",
  EXPENSE: "支出",
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function BudgetDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string; budgetId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId, budgetId } = await params;
  const query = await searchParams;
  const { membership } = await requireOrganizationSession(organizationId);
  const canManage = hasMinimumRole(membership.role, "ADMIN");
  const budget = await prisma.budget.findFirst({
    where: { id: budgetId, organizationId },
    include: { lines: true },
  });
  if (!budget) {
    notFound();
  }

  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true, fiscalYearStartMonth: true, defaultCurrency: true },
  });
  const months = fiscalYearMonths(budget.fiscalYear, organization.fiscalYearStartMonth);
  const orgWideLines = budget.lines.filter((line) => !line.departmentId && !line.projectId);
  const lineAmountByKey = new Map(
    orgWideLines.map((line) => [`${line.categoryId}:${line.month}`, line.amount.toString()]),
  );
  const categoryIdsWithLines = new Set(orgWideLines.map((line) => line.categoryId));
  const categories = await prisma.category.findMany({
    where: {
      organizationId,
      OR: [{ isActive: true }, { id: { in: [...categoryIdsWithLines] } }],
    },
    orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
  const error = firstParam(query.error);
  const success = firstParam(query.success);

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <div>
          <Link
            href={`/organizations/${organizationId}/budgets`}
            className="text-sm text-slate-500 hover:underline"
          >
            ← 予算版一覧
          </Link>
          <h1 className="mt-2 text-2xl font-bold">
            {budget.fiscalYear}年度 {budget.name}
            <span className="ml-3 rounded-full bg-blue-50 px-2 py-1 align-middle text-xs font-medium text-blue-700">
              {kindLabels[budget.kind]}
            </span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            分類×月の予算額（{organization.defaultCurrency}
            ）を登録します。空欄または0は予算なしとして扱います。
          </p>
        </div>

        {error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {success ? (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {success}
          </p>
        ) : null}

        <form action={saveBudgetLinesAction}>
          <input type="hidden" name="organizationId" value={organizationId} />
          <input type="hidden" name="budgetId" value={budget.id} />
          <input type="hidden" name="linesVersion" value={budgetLinesVersionToken(budget.lines)} />
          <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                  <tr>
                    <th className="px-3 py-2">分類</th>
                    {months.map((month) => (
                      <th key={`${month.year}-${month.month}`} className="px-2 py-2 text-right">
                        {month.month}月
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(["INCOME", "EXPENSE"] as const).map((type) => {
                    const typeCategories = categories.filter((category) => category.type === type);
                    if (!typeCategories.length) {
                      return null;
                    }
                    return typeCategories.map((category, index) => (
                      <tr key={category.id}>
                        <td className="px-3 py-2 whitespace-nowrap font-medium">
                          {index === 0 ? (
                            <span className="mr-2 rounded-full bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600">
                              {typeLabels[type]}
                            </span>
                          ) : null}
                          {category.name}
                          {category.isActive ? "" : "（無効）"}
                        </td>
                        {months.map((month) => {
                          const key = `${category.id}:${month.month}`;
                          const value = lineAmountByKey.get(key) ?? "";
                          return (
                            <td key={key} className="px-1 py-1 text-right">
                              {canManage ? (
                                <input
                                  name={`line.${category.id}.${month.month}`}
                                  inputMode="decimal"
                                  defaultValue={value === "0" ? "" : value}
                                  aria-label={`${category.name} ${month.month}月`}
                                  className="w-24 rounded border border-slate-200 px-2 py-1 text-right tabular-nums"
                                />
                              ) : (
                                <span className="tabular-nums">{value}</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ));
                  })}
                </tbody>
              </table>
            </div>
          </section>
          {canManage ? (
            <div className="mt-4 flex items-center gap-3">
              <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                予算を保存する
              </button>
              <p className="text-xs text-slate-500">
                保存内容は監査イベントに記録され、当初/修正の変更履歴を追跡できます。
              </p>
            </div>
          ) : null}
        </form>
        <p className="text-sm text-slate-500">
          月列は会計年度の開始月（{organization.fiscalYearStartMonth}
          月）から12か月分です。部門・プロジェクト別予算は今後の拡張です。
        </p>
      </div>
    </main>
  );
}

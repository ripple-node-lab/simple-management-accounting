import Link from "next/link";
import type { BudgetKind } from "@prisma/client";
import { createBudgetVersionAction } from "@/server/budgets/actions";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import { hasMinimumRole } from "@/server/rbac/roles";

const kindLabels: Record<BudgetKind, string> = {
  INITIAL: "当初予算",
  REVISED: "修正予算",
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function BudgetsPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  const { membership } = await requireOrganizationSession(organizationId);
  const canManage = hasMinimumRole(membership.role, "ADMIN");
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true, fiscalYearStartMonth: true },
  });
  const budgets = await prisma.budget.findMany({
    where: { organizationId },
    include: {
      _count: {
        select: { lines: true },
      },
    },
    orderBy: [{ fiscalYear: "desc" }, { kind: "asc" }, { name: "asc" }],
  });
  const error = firstParam(query.error);
  const success = firstParam(query.success);
  const currentYear = new Date().getUTCFullYear();

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link
              href={`/organizations/${organizationId}/transactions`}
              className="text-sm text-slate-500 hover:underline"
            >
              ← 収支明細
            </Link>
            <h1 className="mt-2 text-2xl font-bold">{organization.name} の予算管理</h1>
            <p className="mt-1 text-sm text-slate-600">
              当初予算と修正予算を別の予算版として保持します。会計年度は
              {organization.fiscalYearStartMonth}月始まりです。
            </p>
          </div>
        </header>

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

        {canManage ? (
          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-lg font-semibold">予算版を登録</h2>
            <form action={createBudgetVersionAction} className="mt-4 grid gap-3 md:grid-cols-5">
              <input type="hidden" name="organizationId" value={organizationId} />
              <label className="text-sm font-medium">
                年度
                <input
                  required
                  name="fiscalYear"
                  inputMode="numeric"
                  defaultValue={currentYear}
                  placeholder="2026"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                種別
                <select
                  name="kind"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="INITIAL">当初予算</option>
                  <option value="REVISED">修正予算</option>
                </select>
              </label>
              <label className="text-sm font-medium">
                予算版名
                <input
                  required
                  name="name"
                  maxLength={50}
                  placeholder="例: 2026年度当初予算"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                コピー元（任意）
                <select
                  name="copyFromBudgetId"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="">コピーしない</option>
                  {budgets.map((budget) => (
                    <option key={budget.id} value={budget.id}>
                      {budget.fiscalYear}年度 {budget.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex items-end">
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  登録する
                </button>
              </div>
            </form>
            <p className="mt-2 text-xs text-slate-500">
              コピー元は同じ年度の予算版のみ選択できます。修正予算は当初予算をコピーして作成するのが便利です。
            </p>
          </section>
        ) : null}

        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-lg font-semibold">予算版一覧</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="px-3 py-2 font-medium">年度</th>
                  <th className="px-3 py-2 font-medium">予算版名</th>
                  <th className="px-3 py-2 font-medium">種別</th>
                  <th className="px-3 py-2 text-right font-medium">登録行数</th>
                  <th className="px-3 py-2 font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {budgets.map((budget) => (
                  <tr key={budget.id}>
                    <td className="px-3 py-3 tabular-nums">{budget.fiscalYear}年度</td>
                    <td className="px-3 py-3 font-medium">{budget.name}</td>
                    <td className="px-3 py-3">
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-medium ${
                          budget.kind === "INITIAL"
                            ? "bg-blue-50 text-blue-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {kindLabels[budget.kind]}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{budget._count.lines}</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <Link
                        href={`/organizations/${organizationId}/budgets/${budget.id}`}
                        className="font-medium text-slate-700 hover:underline"
                      >
                        {canManage ? "予算を編集" : "予算を表示"}
                      </Link>
                    </td>
                  </tr>
                ))}
                {!budgets.length ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-slate-500">
                      予算版はまだ登録されていません。予算の登録は任意です。
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

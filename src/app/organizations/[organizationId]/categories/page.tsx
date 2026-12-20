import Link from "next/link";
import { TransactionType } from "@prisma/client";
import { createCategoryAction } from "@/server/accounting/actions";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import { hasMinimumRole } from "@/server/rbac/roles";

const typeLabels: Record<TransactionType, string> = {
  INCOME: "収入",
  EXPENSE: "支出",
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function CategoriesPage({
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
    select: { name: true },
  });
  const categories = await prisma.category.findMany({
    where: { organizationId },
    include: {
      _count: {
        select: { transactions: true },
      },
    },
    orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
  const error = firstParam(query.error);
  const success = firstParam(query.success);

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
            <h1 className="mt-2 text-2xl font-bold">{organization.name} の分類管理</h1>
            <p className="mt-1 text-sm text-slate-600">
              過去明細を壊さないため、不要になった分類は削除ではなく無効化します。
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
            <h2 className="text-lg font-semibold">分類を登録</h2>
            <form action={createCategoryAction} className="mt-4 grid gap-3 md:grid-cols-5">
              <input type="hidden" name="organizationId" value={organizationId} />
              <label className="text-sm font-medium md:col-span-2">
                分類名
                <input
                  required
                  name="name"
                  maxLength={50}
                  placeholder="例: 交通費"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                収支区分
                <select
                  name="type"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="EXPENSE">支出</option>
                  <option value="INCOME">収入</option>
                </select>
              </label>
              <label className="text-sm font-medium">
                表示順
                <input
                  name="sortOrder"
                  inputMode="numeric"
                  defaultValue="0"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <div className="flex items-end">
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  登録する
                </button>
              </div>
            </form>
          </section>
        ) : (
          <p className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
            分類の登録・変更は管理者以上のみ実行できます。
          </p>
        )}

        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-lg font-semibold">分類一覧</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="px-3 py-2 font-medium">分類名</th>
                  <th className="px-3 py-2 font-medium">収支区分</th>
                  <th className="px-3 py-2 text-right font-medium">表示順</th>
                  <th className="px-3 py-2 text-right font-medium">明細数</th>
                  <th className="px-3 py-2 font-medium">状態</th>
                  {canManage ? <th className="px-3 py-2 font-medium">操作</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categories.map((category) => (
                  <tr key={category.id}>
                    <td className="px-3 py-3 font-medium">{category.name}</td>
                    <td className="px-3 py-3">
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-medium ${
                          category.type === "INCOME"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-red-50 text-red-700"
                        }`}
                      >
                        {typeLabels[category.type]}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{category.sortOrder}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {category._count.transactions}
                    </td>
                    <td className="px-3 py-3">
                      {category.isActive ? (
                        <span className="text-emerald-700">有効</span>
                      ) : (
                        <span className="text-slate-500">無効</span>
                      )}
                    </td>
                    {canManage ? (
                      <td className="px-3 py-3">
                        <Link
                          href={`/organizations/${organizationId}/categories/${category.id}/edit`}
                          className="font-medium text-slate-700 hover:underline"
                        >
                          編集
                        </Link>
                      </td>
                    ) : null}
                  </tr>
                ))}
                {!categories.length ? (
                  <tr>
                    <td
                      colSpan={canManage ? 6 : 5}
                      className="px-3 py-8 text-center text-slate-500"
                    >
                      分類がまだありません。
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

import Link from "next/link";
import { CategorySuggest } from "@/components/ai/category-suggest";
import { isAiConfigured } from "@/server/ai/client";
import { getAiSettings } from "@/server/ai/settings";
import { Prisma, TransactionType } from "@prisma/client";
import { createTransactionAction } from "@/server/accounting/actions";
import { buildTransactionWhere } from "@/server/accounting/filters";
import { formatDateValue, formatMoney } from "@/server/accounting/validation";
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

function formatCurrency(value: Prisma.Decimal): string {
  return `${value.isNegative() ? "-" : ""}¥${formatMoney(value.abs())}`;
}

export default async function TransactionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  const { session, membership } = await requireOrganizationSession(organizationId);
  const canEdit = hasMinimumRole(membership.role, "EDITOR");
  const aiSettings = canEdit ? await getAiSettings(session.user.id, organizationId) : null;
  const showAiAssist = Boolean(canEdit && aiSettings?.aiEnabled && isAiConfigured());
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true, defaultCurrency: true },
  });
  const categories = await prisma.category.findMany({
    where: { organizationId },
    orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
  const departments = await prisma.department.findMany({
    where: { organizationId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const projects = await prisma.project.findMany({
    where: { organizationId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  const q = firstParam(query.q).trim();
  const typeFilter = firstParam(query.type);
  const categoryFilter = firstParam(query.categoryId);
  const departmentFilter = firstParam(query.departmentId);
  const projectFilter = firstParam(query.projectId);
  const fromFilter = firstParam(query.from);
  const toFilter = firstParam(query.to);
  const where = buildTransactionWhere(organizationId, {
    q,
    type: typeFilter,
    categoryId: categoryFilter,
    departmentId: departmentFilter,
    projectId: projectFilter,
    from: fromFilter,
    to: toFilter,
  });
  const exportQuery = new URLSearchParams();
  for (const [key, value] of [
    ["q", q],
    ["type", typeFilter],
    ["categoryId", categoryFilter],
    ["departmentId", departmentFilter],
    ["projectId", projectFilter],
    ["from", fromFilter],
    ["to", toFilter],
  ]) {
    if (value) {
      exportQuery.set(key, value);
    }
  }
  const exportHref = `/organizations/${organizationId}/transactions/export${exportQuery.size ? `?${exportQuery.toString()}` : ""}`;

  const transactions = await prisma.transaction.findMany({
    where,
    include: { category: true, department: true, project: true },
    orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }, { id: "asc" }],
  });
  let incomeTotal = new Prisma.Decimal(0);
  let expenseTotal = new Prisma.Decimal(0);
  for (const transaction of transactions) {
    if (transaction.type === "INCOME") {
      incomeTotal = incomeTotal.plus(transaction.amount.toString());
    } else {
      expenseTotal = expenseTotal.plus(transaction.amount.toString());
    }
  }
  const balance = incomeTotal.minus(expenseTotal);
  const error = firstParam(query.error);
  const success = firstParam(query.success);

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link href="/" className="text-sm text-slate-500 hover:underline">
              ← ホーム
            </Link>
            <h1 className="mt-2 text-2xl font-bold">{organization.name} の収支明細</h1>
            <p className="mt-1 text-sm text-slate-600">
              固定小数で登録された入出金ベースの明細です。会計上の利益ではありません。
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              href={`/organizations/${organizationId}/dashboard`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              ダッシュボード
            </Link>
            <Link
              href={`/organizations/${organizationId}/imports`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              CSV取込
            </Link>
            <Link
              href={`/organizations/${organizationId}/categories`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              分類管理
            </Link>
            <Link
              href={`/organizations/${organizationId}/budgets`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              予算管理
            </Link>
            <Link
              href={`/organizations/${organizationId}/departments`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              部門・プロジェクト
            </Link>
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

        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-sm font-medium text-slate-500">収入合計</h2>
            <p className="mt-2 text-2xl font-bold text-emerald-700">
              {formatCurrency(incomeTotal)}
            </p>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-sm font-medium text-slate-500">支出合計</h2>
            <p className="mt-2 text-2xl font-bold text-red-700">{formatCurrency(expenseTotal)}</p>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-sm font-medium text-slate-500">収支差額</h2>
            <p className="mt-2 text-2xl font-bold">{formatCurrency(balance)}</p>
            <p className="mt-1 text-xs text-slate-500">
              {organization.defaultCurrency} / 表示中の明細に一致
            </p>
          </div>
        </section>

        {canEdit ? (
          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-lg font-semibold">明細を登録</h2>
            <form action={createTransactionAction} className="mt-4 grid gap-3 lg:grid-cols-6">
              <input type="hidden" name="organizationId" value={organizationId} />
              <input type="hidden" name="currency" value={organization.defaultCurrency} />
              <label className="text-sm font-medium">
                日付
                <input
                  required
                  type="date"
                  name="occurredOn"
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
                金額（{organization.defaultCurrency}）
                <input
                  required
                  inputMode="decimal"
                  name="amount"
                  placeholder="12000 または 12000.50"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                分類
                <select
                  name="categoryId"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="">未分類</option>
                  {(["INCOME", "EXPENSE"] as const).map((type) => (
                    <optgroup key={type} label={typeLabels[type]}>
                      {categories
                        .filter((category) => category.type === type && category.isActive)
                        .map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                部門（任意）
                <select
                  name="departmentId"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="">なし</option>
                  {departments
                    .filter((department) => department.isActive)
                    .map((department) => (
                      <option key={department.id} value={department.id}>
                        {department.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                プロジェクト（任意）
                <select
                  name="projectId"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="">なし</option>
                  {projects
                    .filter((project) => project.isActive)
                    .map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="text-sm font-medium lg:col-span-2">
                摘要
                <input
                  name="description"
                  maxLength={200}
                  placeholder="任意"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              {showAiAssist ? <CategorySuggest organizationId={organizationId} /> : null}
              <div className="lg:col-span-6">
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  登録する
                </button>
              </div>
            </form>
          </section>
        ) : null}

        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">明細一覧</h2>
              <Link href={exportHref} className="text-sm font-medium text-blue-700 hover:underline">
                表示条件でCSVエクスポート
              </Link>
            </div>
            <form className="flex flex-wrap gap-2" method="get">
              <input
                name="q"
                defaultValue={q}
                placeholder="摘要を検索"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="date"
                name="from"
                defaultValue={fromFilter}
                aria-label="開始日"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="date"
                name="to"
                defaultValue={toFilter}
                aria-label="終了日"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                name="type"
                defaultValue={typeFilter}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">すべて</option>
                <option value="INCOME">収入</option>
                <option value="EXPENSE">支出</option>
              </select>
              <select
                name="categoryId"
                defaultValue={categoryFilter}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">全分類</option>
                <option value="uncategorized">未分類</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                    {category.isActive ? "" : "（無効）"}
                  </option>
                ))}
              </select>
              <select
                name="departmentId"
                defaultValue={departmentFilter}
                aria-label="部門で絞り込み"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">全部門</option>
                <option value="unassigned">部門なし</option>
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                    {department.isActive ? "" : "（無効）"}
                  </option>
                ))}
              </select>
              <select
                name="projectId"
                defaultValue={projectFilter}
                aria-label="プロジェクトで絞り込み"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">全プロジェクト</option>
                <option value="unassigned">プロジェクトなし</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                    {project.isActive ? "" : "（無効）"}
                  </option>
                ))}
              </select>
              <button className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">
                絞り込む
              </button>
            </form>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="px-3 py-2 font-medium">日付</th>
                  <th className="px-3 py-2 font-medium">区分</th>
                  <th className="px-3 py-2 font-medium">分類</th>
                  <th className="px-3 py-2 font-medium">部門</th>
                  <th className="px-3 py-2 font-medium">プロジェクト</th>
                  <th className="px-3 py-2 font-medium">摘要</th>
                  <th className="px-3 py-2 text-right font-medium">金額</th>
                  {canEdit ? <th className="px-3 py-2 font-medium">操作</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.map((transaction) => (
                  <tr key={transaction.id}>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {formatDateValue(transaction.occurredOn)}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-medium ${
                          transaction.type === "INCOME"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-red-50 text-red-700"
                        }`}
                      >
                        {typeLabels[transaction.type]}
                      </span>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {transaction.category?.name ?? (
                        <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700">
                          未分類
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-600">
                      {transaction.department?.name ?? ""}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-600">
                      {transaction.project?.name ?? ""}
                    </td>
                    <td className="max-w-md px-3 py-3">{transaction.description ?? ""}</td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                      {transaction.type === "INCOME" ? "+" : "-"}¥{formatMoney(transaction.amount)}
                    </td>
                    {canEdit ? (
                      <td className="px-3 py-3 whitespace-nowrap">
                        <Link
                          href={`/organizations/${organizationId}/transactions/${transaction.id}/edit`}
                          className="font-medium text-slate-700 hover:underline"
                        >
                          訂正・削除
                        </Link>
                      </td>
                    ) : null}
                  </tr>
                ))}
                {!transactions.length ? (
                  <tr>
                    <td colSpan={canEdit ? 8 : 7} className="px-3 py-8 text-center text-slate-500">
                      条件に一致する明細がありません。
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

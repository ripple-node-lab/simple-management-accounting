import Link from "next/link";
import { ConfirmSubmitButton } from "@/app/confirm-submit-button";
import { notFound } from "next/navigation";
import { Prisma, TransactionType } from "@prisma/client";
import { deleteTransactionAction, updateTransactionAction } from "@/server/accounting/actions";
import { saveTransactionAllocationsAction } from "@/server/allocations/actions";
import { formatDateValue } from "@/server/accounting/validation";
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

export default async function EditTransactionPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string; transactionId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId, transactionId } = await params;
  const query = await searchParams;
  const { membership } = await requireOrganizationSession(organizationId, "EDITOR");
  const transaction = await prisma.transaction.findFirst({
    where: { id: transactionId, organizationId },
    include: { category: true, sourceImportBatch: true },
  });
  if (!transaction) {
    notFound();
  }

  const categories = await prisma.category.findMany({
    where: {
      organizationId,
      OR: [{ isActive: true }, { id: transaction.categoryId ?? "" }],
    },
    orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
  const departments = await prisma.department.findMany({
    where: {
      organizationId,
      OR: [{ isActive: true }, { id: transaction.departmentId ?? "" }],
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const projects = await prisma.project.findMany({
    where: {
      organizationId,
      OR: [{ isActive: true }, { id: transaction.projectId ?? "" }],
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const allocations = await prisma.transactionAllocation.findMany({
    where: { organizationId, transactionId: transaction.id },
    orderBy: { createdAt: "asc" },
  });
  // 配賦行で使われている無効化済み部門・プロジェクトも選択肢に残す
  const allocationDepartmentIds = allocations
    .map((allocation) => allocation.departmentId)
    .filter(Boolean) as string[];
  const allocationProjectIds = allocations
    .map((allocation) => allocation.projectId)
    .filter(Boolean) as string[];
  const selectableDepartments = await prisma.department.findMany({
    where: {
      organizationId,
      OR: [{ isActive: true }, { id: { in: allocationDepartmentIds } }],
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const selectableProjects = await prisma.project.findMany({
    where: {
      organizationId,
      OR: [{ isActive: true }, { id: { in: allocationProjectIds } }],
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const allocatedTotal = allocations.reduce(
    (sum, allocation) => sum.plus(allocation.amount.toString()),
    new Prisma.Decimal(0),
  );
  const unallocated = new Prisma.Decimal(transaction.amount.toString()).minus(allocatedTotal);
  const allocationRowCount = Math.min(Math.max(allocations.length + 2, 3), 8);
  const allocationRows = Array.from(
    { length: allocationRowCount },
    (_, index) => allocations[index] ?? null,
  );

  const auditEvents = hasMinimumRole(membership.role, "ADMIN")
    ? await prisma.auditEvent.findMany({
        where: { organizationId, entityType: "transaction", entityId: transaction.id },
        include: { actor: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      })
    : [];
  const error = firstParam(query.error);

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto max-w-3xl">
        <Link
          href={`/organizations/${organizationId}/transactions`}
          className="text-sm text-slate-500 hover:underline"
        >
          ← 明細一覧
        </Link>
        <section className="mt-3 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
          <h1 className="text-2xl font-bold">明細の訂正</h1>
          <p className="mt-2 text-sm text-slate-600">
            更新と削除は監査イベントへ記録されます。削除した明細は一覧と集計から除外されます。
          </p>
          {transaction.sourceImportBatch ? (
            <p className="mt-2 text-sm text-slate-600">
              CSV取込元:{" "}
              <Link
                href={`/organizations/${organizationId}/imports/${transaction.sourceImportBatch.id}`}
                className="text-blue-700 hover:underline"
              >
                {transaction.sourceImportBatch.fileName}
              </Link>
            </p>
          ) : null}
          {error ? (
            <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </p>
          ) : null}
          {firstParam(query.success) ? (
            <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
              {firstParam(query.success)}
            </p>
          ) : null}

          <form action={updateTransactionAction} className="mt-6 grid gap-4">
            <input type="hidden" name="organizationId" value={organizationId} />
            <input type="hidden" name="transactionId" value={transaction.id} />
            <input type="hidden" name="currency" value={transaction.currency} />
            <label className="text-sm font-medium">
              日付
              <input
                required
                type="date"
                name="occurredOn"
                defaultValue={formatDateValue(transaction.occurredOn)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium">
              収支区分
              <select
                name="type"
                defaultValue={transaction.type}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                <option value="EXPENSE">支出</option>
                <option value="INCOME">収入</option>
              </select>
            </label>
            <label className="text-sm font-medium">
              金額（{transaction.currency}）
              <input
                required
                inputMode="decimal"
                name="amount"
                defaultValue={transaction.amount.toString()}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium">
              分類
              <select
                name="categoryId"
                defaultValue={transaction.categoryId ?? ""}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                <option value="">未分類</option>
                {(["INCOME", "EXPENSE"] as const).map((type) => (
                  <optgroup key={type} label={typeLabels[type]}>
                    {categories
                      .filter((category) => category.type === type)
                      .map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                          {category.isActive ? "" : "（無効）"}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-sm font-medium">
                部門（任意）
                <select
                  name="departmentId"
                  defaultValue={transaction.departmentId ?? ""}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="">なし</option>
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                      {department.isActive ? "" : "（無効）"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                プロジェクト（任意）
                <select
                  name="projectId"
                  defaultValue={transaction.projectId ?? ""}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="">なし</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                      {project.isActive ? "" : "（無効）"}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="text-sm font-medium">
              摘要
              <textarea
                name="description"
                maxLength={200}
                rows={3}
                defaultValue={transaction.description ?? ""}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <div className="flex gap-3">
              <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                更新する
              </button>
              <Link
                href={`/organizations/${organizationId}/transactions`}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold"
              >
                キャンセル
              </Link>
            </div>
          </form>

          <form
            action={saveTransactionAllocationsAction}
            className="mt-8 border-t border-slate-200 pt-5"
          >
            <input type="hidden" name="organizationId" value={organizationId} />
            <input type="hidden" name="transactionId" value={transaction.id} />
            <h2 className="text-sm font-semibold">部門・プロジェクトへの配賦</h2>
            <p className="mt-1 text-sm text-slate-600">
              明細金額を複数の部門・プロジェクトに金額で配賦できます。配賦額の合計は明細金額を超えられません。配賦すると集計では明細の直接指定ではなく配賦行が使われ、配賦されなかった残額は未割当として表示されます。
            </p>
            <p className="mt-2 text-sm text-slate-600">
              明細金額: {transaction.amount.toString()} / 配賦済: {allocatedTotal.toString()} /{" "}
              <span className={unallocated.isZero() ? "" : "font-semibold text-amber-700"}>
                未配賦: {unallocated.toString()}
              </span>
            </p>
            <div className="mt-3 space-y-2">
              {allocationRows.map((allocation, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_10rem]">
                  <select
                    name={`alloc.${index}.departmentId`}
                    defaultValue={allocation?.departmentId ?? ""}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    aria-label={`配賦行${index + 1}の部門`}
                  >
                    <option value="">部門なし</option>
                    {selectableDepartments.map((department) => (
                      <option key={department.id} value={department.id}>
                        {department.name}
                        {department.isActive ? "" : "（無効）"}
                      </option>
                    ))}
                  </select>
                  <select
                    name={`alloc.${index}.projectId`}
                    defaultValue={allocation?.projectId ?? ""}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    aria-label={`配賦行${index + 1}のプロジェクト`}
                  >
                    <option value="">プロジェクトなし</option>
                    {selectableProjects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                        {project.isActive ? "" : "（無効）"}
                      </option>
                    ))}
                  </select>
                  <input
                    inputMode="decimal"
                    name={`alloc.${index}.amount`}
                    defaultValue={allocation ? allocation.amount.toString() : ""}
                    placeholder="配賦額"
                    aria-label={`配賦行${index + 1}の金額`}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              ))}
            </div>
            <button className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
              配賦を保存する
            </button>
          </form>

          <form action={deleteTransactionAction} className="mt-8 border-t border-slate-200 pt-5">
            <input type="hidden" name="organizationId" value={organizationId} />
            <input type="hidden" name="transactionId" value={transaction.id} />
            <h2 className="text-sm font-semibold text-red-700">明細を削除</h2>
            <p className="mt-1 text-sm text-slate-600">
              削除操作は元に戻せません。削除内容は監査イベントに残ります。
            </p>
            <ConfirmSubmitButton
              message="この明細を削除します。元に戻せません。実行しますか？"
              className="mt-3 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
            >
              削除する
            </ConfirmSubmitButton>
          </form>

          {auditEvents.length ? (
            <section className="mt-8 border-t border-slate-200 pt-5">
              <h2 className="text-sm font-semibold">この明細の操作履歴（管理者以上）</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {auditEvents.map((event) => (
                  <li key={event.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {event.action}
                      {event.actor?.email ? ` / ${event.actor.email}` : ""}
                    </span>
                    <time className="text-slate-500" dateTime={event.createdAt.toISOString()}>
                      {event.createdAt.toISOString()}
                    </time>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </section>
      </div>
    </main>
  );
}

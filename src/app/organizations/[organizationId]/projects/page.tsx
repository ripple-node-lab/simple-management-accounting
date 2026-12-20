import Link from "next/link";
import { createProjectAction } from "@/server/accounting/actions";
import { formatDateValue } from "@/server/accounting/validation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import { hasMinimumRole } from "@/server/rbac/roles";

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function formatPeriod(startOn: Date | null, endOn: Date | null): string {
  const start = startOn ? formatDateValue(startOn) : "";
  const end = endOn ? formatDateValue(endOn) : "";
  if (!start && !end) {
    return "期間未定";
  }

  return `${start || "……"} 〜 ${end || "……"}`;
}

export default async function ProjectsPage({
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
  const projects = await prisma.project.findMany({
    where: { organizationId },
    include: {
      _count: {
        select: { transactions: true },
      },
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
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
            <h1 className="mt-2 text-2xl font-bold">{organization.name} のプロジェクト管理</h1>
            <p className="mt-1 text-sm text-slate-600">
              プロジェクトは目的・期間を持つ活動です。登録は任意で、無効化しても過去明細は残ります。
            </p>
          </div>
          <Link
            href={`/organizations/${organizationId}/departments`}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
          >
            部門管理
          </Link>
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
            <h2 className="text-lg font-semibold">プロジェクトを登録</h2>
            <form action={createProjectAction} className="mt-4 grid gap-3 md:grid-cols-6">
              <input type="hidden" name="organizationId" value={organizationId} />
              <label className="text-sm font-medium md:col-span-2">
                プロジェクト名
                <input
                  required
                  name="name"
                  maxLength={50}
                  placeholder="例: 新サービス開発"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                開始日（任意）
                <input
                  type="date"
                  name="startOn"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                終了日（任意）
                <input
                  type="date"
                  name="endOn"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium md:col-span-2">
                説明（任意）
                <input
                  name="description"
                  maxLength={200}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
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
              <div className="flex items-end md:col-span-6">
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  登録する
                </button>
              </div>
            </form>
          </section>
        ) : null}

        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-lg font-semibold">プロジェクト一覧</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="px-3 py-2 font-medium">プロジェクト名</th>
                  <th className="px-3 py-2 font-medium">期間</th>
                  <th className="px-3 py-2 font-medium">状態</th>
                  <th className="px-3 py-2 text-right font-medium">明細件数</th>
                  {canManage ? <th className="px-3 py-2 font-medium">操作</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {projects.map((project) => (
                  <tr key={project.id}>
                    <td className="px-3 py-3">
                      <span className="font-medium">{project.name}</span>
                      {project.description ? (
                        <span className="ml-2 text-xs text-slate-500">{project.description}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {formatPeriod(project.startOn, project.endOn)}
                    </td>
                    <td className="px-3 py-3">
                      {project.isActive ? (
                        <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700">
                          有効
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-medium text-slate-500">
                          無効
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {project._count.transactions}
                    </td>
                    {canManage ? (
                      <td className="px-3 py-3 whitespace-nowrap">
                        <Link
                          href={`/organizations/${organizationId}/projects/${project.id}/edit`}
                          className="font-medium text-slate-700 hover:underline"
                        >
                          編集
                        </Link>
                      </td>
                    ) : null}
                  </tr>
                ))}
                {!projects.length ? (
                  <tr>
                    <td
                      colSpan={canManage ? 5 : 4}
                      className="px-3 py-8 text-center text-slate-500"
                    >
                      プロジェクトはまだ登録されていません。登録は任意です。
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

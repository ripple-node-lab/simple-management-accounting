import Link from "next/link";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import { createOutcomeAction } from "@/server/outcomes/actions";
import { listOutcomes } from "@/server/outcomes/service";
import { outcomeKindLabels, outcomeStatusLabels } from "@/server/outcomes/validation";
import { hasMinimumRole } from "@/server/rbac/roles";

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function OutcomesPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  const { session, membership } = await requireOrganizationSession(organizationId);
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true },
  });
  const [outcomes, departments, projects] = await Promise.all([
    listOutcomes(session.user.id, organizationId),
    prisma.department.findMany({
      where: { organizationId, isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
    prisma.project.findMany({
      where: { organizationId, isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  const canEdit = hasMinimumRole(membership.role, "EDITOR");

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto max-w-4xl">
        <Link href="/" className="text-sm text-slate-500 hover:underline">
          ← ホーム
        </Link>
        <h1 className="mt-3 text-2xl font-bold">{organization.name} の成果台帳</h1>
        <p className="mt-1 text-sm text-slate-600">
          技術・知財・知識など金銭に直結しない成果を記録します。金銭換算や単一スコアへの統合は行いません。
        </p>
        {firstParam(query.error) ? (
          <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {firstParam(query.error)}
          </p>
        ) : null}
        {firstParam(query.success) ? (
          <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {firstParam(query.success)}
          </p>
        ) : null}

        {canEdit ? (
          <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-lg font-semibold">成果を登録</h2>
            <form action={createOutcomeAction} className="mt-3 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="organizationId" value={organizationId} />
              <label className="text-sm font-medium sm:col-span-2">
                タイトル
                <input
                  required
                  name="title"
                  maxLength={100}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                種類
                <select
                  name="kind"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  {Object.entries(outcomeKindLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                発生元の部門（任意）
                <select
                  name="originDepartmentId"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="">指定なし</option>
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                発生元のプロジェクト（任意）
                <select
                  name="originProjectId"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="">指定なし</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                開始日（任意）
                <input
                  type="date"
                  name="startedOn"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                説明（任意）
                <textarea
                  name="description"
                  maxLength={1000}
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <div className="sm:col-span-2">
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  登録する
                </button>
              </div>
            </form>
          </section>
        ) : null}

        <section className="mt-4 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">成果一覧</h2>
          </div>
          {outcomes.length === 0 ? (
            <p className="px-5 py-8 text-sm text-slate-500">成果はまだありません。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-slate-600">
                  <tr>
                    <th className="px-4 py-3">タイトル</th>
                    <th className="px-4 py-3">種類</th>
                    <th className="px-4 py-3">状態</th>
                    <th className="px-4 py-3">発生元</th>
                    <th className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {outcomes.map((outcome) => (
                    <tr key={outcome.id} className={outcome.isActive ? "" : "opacity-50"}>
                      <td className="px-4 py-3 font-medium">
                        {outcome.title}
                        {outcome.isActive ? null : (
                          <span className="ml-2 text-xs text-slate-500">（無効）</span>
                        )}
                      </td>
                      <td className="px-4 py-3">{outcomeKindLabels[outcome.kind]}</td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">
                          {outcomeStatusLabels[outcome.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {[outcome.originDepartment?.name, outcome.originProject?.name]
                          .filter(Boolean)
                          .join(" / ") || "—"}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/organizations/${organizationId}/outcomes/${outcome.id}`}
                          className="text-blue-700 hover:underline"
                        >
                          詳細
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

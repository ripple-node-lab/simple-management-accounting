import Link from "next/link";
import { notFound } from "next/navigation";
import { updateProjectAction } from "@/server/accounting/actions";
import { formatDateValue } from "@/server/accounting/validation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function EditProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string; projectId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId, projectId } = await params;
  const query = await searchParams;
  await requireOrganizationSession(organizationId, "ADMIN");
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId },
    include: {
      _count: {
        select: { transactions: true },
      },
    },
  });
  if (!project) {
    notFound();
  }

  const error = firstParam(query.error);

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto max-w-3xl">
        <Link
          href={`/organizations/${organizationId}/projects`}
          className="text-sm text-slate-500 hover:underline"
        >
          ← プロジェクト一覧
        </Link>
        <section className="mt-3 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
          <h1 className="text-2xl font-bold">プロジェクトの編集</h1>
          <p className="mt-2 text-sm text-slate-600">
            無効化したプロジェクトは過去明細へ残りますが、新しい明細では選択できません。
          </p>
          {error ? (
            <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </p>
          ) : null}

          <form action={updateProjectAction} className="mt-6 grid gap-4">
            <input type="hidden" name="organizationId" value={organizationId} />
            <input type="hidden" name="projectId" value={project.id} />
            <label className="text-sm font-medium">
              プロジェクト名
              <input
                required
                name="name"
                maxLength={50}
                defaultValue={project.name}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-sm font-medium">
                開始日（任意）
                <input
                  type="date"
                  name="startOn"
                  defaultValue={project.startOn ? formatDateValue(project.startOn) : ""}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                終了日（任意）
                <input
                  type="date"
                  name="endOn"
                  defaultValue={project.endOn ? formatDateValue(project.endOn) : ""}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
            </div>
            <label className="text-sm font-medium">
              説明（任意）
              <textarea
                name="description"
                maxLength={200}
                rows={2}
                defaultValue={project.description ?? ""}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium">
              表示順
              <input
                name="sortOrder"
                inputMode="numeric"
                defaultValue={project.sortOrder}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                name="isActive"
                defaultChecked={project.isActive}
                className="h-4 w-4 rounded border-slate-300"
              />
              有効なプロジェクトとして使う
            </label>
            <p className="text-xs text-slate-500">
              {project._count.transactions}件の明細がこのプロジェクトに関連付けられています。
            </p>
            <div className="flex gap-3">
              <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                更新する
              </button>
              <Link
                href={`/organizations/${organizationId}/projects`}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold"
              >
                キャンセル
              </Link>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}

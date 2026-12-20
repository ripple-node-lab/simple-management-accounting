import Link from "next/link";
import { notFound } from "next/navigation";
import { updateDepartmentAction } from "@/server/accounting/actions";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function EditDepartmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string; departmentId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId, departmentId } = await params;
  const query = await searchParams;
  await requireOrganizationSession(organizationId, "ADMIN");
  const department = await prisma.department.findFirst({
    where: { id: departmentId, organizationId },
    include: {
      _count: {
        select: { transactions: true },
      },
    },
  });
  if (!department) {
    notFound();
  }

  const error = firstParam(query.error);

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto max-w-3xl">
        <Link
          href={`/organizations/${organizationId}/departments`}
          className="text-sm text-slate-500 hover:underline"
        >
          ← 部門一覧
        </Link>
        <section className="mt-3 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
          <h1 className="text-2xl font-bold">部門の編集</h1>
          <p className="mt-2 text-sm text-slate-600">
            無効化した部門は過去明細へ残りますが、新しい明細では選択できません。
          </p>
          {error ? (
            <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </p>
          ) : null}

          <form action={updateDepartmentAction} className="mt-6 grid gap-4">
            <input type="hidden" name="organizationId" value={organizationId} />
            <input type="hidden" name="departmentId" value={department.id} />
            <label className="text-sm font-medium">
              部門名
              <input
                required
                name="name"
                maxLength={50}
                defaultValue={department.name}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium">
              表示順
              <input
                name="sortOrder"
                inputMode="numeric"
                defaultValue={department.sortOrder}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                name="isActive"
                defaultChecked={department.isActive}
                className="h-4 w-4 rounded border-slate-300"
              />
              有効な部門として使う
            </label>
            <p className="text-xs text-slate-500">
              {department._count.transactions}件の明細がこの部門に関連付けられています。
            </p>
            <div className="flex gap-3">
              <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                更新する
              </button>
              <Link
                href={`/organizations/${organizationId}/departments`}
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

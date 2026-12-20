import Link from "next/link";
import type { ImportBatchStatus } from "@prisma/client";
import { uploadCsvImportAction } from "@/server/importing/actions";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import { hasMinimumRole } from "@/server/rbac/roles";

const statusLabels: Record<ImportBatchStatus, string> = {
  UPLOADED: "未検証",
  VALIDATED: "検証済み",
  IMPORTING: "取込中",
  IMPORTED: "取込済み",
  CANCELLED: "取消済み",
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function ImportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  const { membership } = await requireOrganizationSession(organizationId);
  const canEdit = hasMinimumRole(membership.role, "EDITOR");
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true, defaultCurrency: true },
  });
  const batches = await prisma.importBatch.findMany({
    where: { organizationId },
    include: { createdBy: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const error = firstParam(query.error);
  const success = firstParam(query.success);

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link href="/" className="text-sm text-slate-500 hover:underline">
              ← ホーム
            </Link>
            <h1 className="mt-2 text-2xl font-bold">{organization.name} のCSV取込</h1>
            <p className="mt-1 text-sm text-slate-600">
              列対応、検証、重複候補の確認をしてから取り込みます。重複候補は自動削除されません。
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
              href={`/organizations/${organizationId}/categories`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              分類管理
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

        {canEdit ? (
          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-lg font-semibold">CSVをアップロード</h2>
            <p className="mt-1 text-sm text-slate-600">
              1ファイル1MB・1,000行・50列まで。通貨は組織の既定通貨（
              {organization.defaultCurrency}）のみ取り込めます。
            </p>
            <form action={uploadCsvImportAction} className="mt-4 grid gap-4 md:grid-cols-4">
              <input type="hidden" name="organizationId" value={organizationId} />
              <label className="text-sm font-medium md:col-span-2">
                CSVファイル
                <input
                  required
                  type="file"
                  name="file"
                  accept=".csv,text/csv,text/plain"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1"
                />
              </label>
              <label className="text-sm font-medium">
                文字コード
                <select
                  name="encoding"
                  defaultValue="utf-8"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="utf-8">UTF-8</option>
                  <option value="shift_jis">Shift_JIS</option>
                </select>
              </label>
              <label className="flex items-end gap-2 pb-2 text-sm font-medium">
                <input type="checkbox" name="hasHeader" defaultChecked className="h-4 w-4" />
                1行目はヘッダー
              </label>
              <div className="md:col-span-4">
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
                >
                  アップロードして列対応へ進む
                </button>
              </div>
            </form>
          </section>
        ) : null}

        <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">取込履歴</h2>
            <p className="mt-1 text-sm text-slate-600">最新50件を表示します。</p>
          </div>
          {batches.length === 0 ? (
            <p className="px-5 py-8 text-sm text-slate-500">CSV取込の履歴はまだありません。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                  <tr>
                    <th className="px-4 py-3">アップロード日時</th>
                    <th className="px-4 py-3">ファイル</th>
                    <th className="px-4 py-3">状態</th>
                    <th className="px-4 py-3 text-right">行数</th>
                    <th className="px-4 py-3 text-right">登録</th>
                    <th className="px-4 py-3 text-right">エラー</th>
                    <th className="px-4 py-3 text-right">重複候補</th>
                    <th className="px-4 py-3">実行者</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {batches.map((batch) => (
                    <tr key={batch.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                        {batch.createdAt.toISOString().replace("T", " ").slice(0, 16)}
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          href={`/organizations/${organizationId}/imports/${batch.id}`}
                          className="font-medium text-blue-700 hover:underline"
                        >
                          {batch.fileName}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-medium">
                          {statusLabels[batch.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">{batch.rowCount}</td>
                      <td className="px-4 py-3 text-right">{batch.importedCount}</td>
                      <td className="px-4 py-3 text-right">{batch.errorCount}</td>
                      <td className="px-4 py-3 text-right">{batch.duplicateCount}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {batch.createdBy?.name ?? batch.createdBy?.email ?? "不明"}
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

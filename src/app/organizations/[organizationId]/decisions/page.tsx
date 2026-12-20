import Link from "next/link";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import { addDecisionRecordAction } from "@/server/decisions/actions";
import { outcomeKindLabels } from "@/server/outcomes/validation";
import { listDecisionRecords } from "@/server/decisions/service";
import { hasMinimumRole } from "@/server/rbac/roles";

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function DecisionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  const { membership } = await requireOrganizationSession(organizationId);
  const userId = membership.userId;
  const [records, outcomes] = await Promise.all([
    listDecisionRecords(userId, organizationId),
    prisma.outcome.findMany({
      where: { organizationId, isActive: true },
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true, kind: true, createdAt: true },
    }),
  ]);
  const canEdit = hasMinimumRole(membership.role, "EDITOR");

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto max-w-3xl">
        <Link
          href={`/organizations/${organizationId}/dashboard`}
          className="text-sm text-slate-500 hover:underline"
        >
          ← ダッシュボード
        </Link>
        <h1 className="mt-3 text-2xl font-bold">判断記録</h1>
        <p className="mt-1 text-sm text-slate-600">
          予実・採算・成果・信用などの情報を参照して行った判断を、根拠とともに記録します。判断は利用者が行い、システムは自動で決定しません。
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

        <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-lg font-semibold">記録一覧</h2>
          {records.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">判断記録はまだありません。</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {records.map((record) => (
                <li key={record.id} className="py-3 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{record.title}</span>
                    <span className="text-xs text-slate-500">
                      {record.decidedOn.toISOString().slice(0, 10)}
                      {record.decidedBy?.email ? ` / ${record.decidedBy.email}` : ""}
                    </span>
                  </div>
                  <p className="mt-1">
                    <span className="text-xs font-semibold text-slate-500">判断: </span>
                    {record.decision}
                  </p>
                  <p className="mt-1">
                    <span className="text-xs font-semibold text-slate-500">根拠: </span>
                    {record.rationale}
                  </p>
                  {record.referenceNote ? (
                    <p className="mt-1 text-xs text-slate-600">
                      参照した情報: {record.referenceNote}
                    </p>
                  ) : null}
                  {record.outcome ? (
                    <p className="mt-0.5 text-xs text-slate-500">
                      関連する成果:{" "}
                      <Link
                        href={`/organizations/${organizationId}/outcomes/${record.outcome.id}`}
                        className="text-blue-700 hover:underline"
                      >
                        {record.outcome.title}
                      </Link>
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        {canEdit ? (
          <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-lg font-semibold">記録する</h2>
            <form action={addDecisionRecordAction} className="mt-3 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="organizationId" value={organizationId} />
              <label className="text-sm font-medium">
                タイトル
                <input
                  required
                  name="title"
                  maxLength={100}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                判断日
                <input
                  type="date"
                  required
                  name="decidedOn"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                判断の内容
                <textarea
                  required
                  name="decision"
                  maxLength={1000}
                  rows={2}
                  placeholder="例: 来期も開発部門の予算配分を現状維持とする"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                根拠
                <textarea
                  required
                  name="rationale"
                  maxLength={1000}
                  rows={2}
                  placeholder="例: 今期の採算は未達だが、成果台帳の検証済み技術が来期の収入に寄与する見込み"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                参照した情報（任意）
                <input
                  name="referenceNote"
                  maxLength={500}
                  placeholder="例: 2026年4-6月の予実比較、採算分析、成果台帳、信用プロフィール"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                関連する成果（任意）
                <select
                  name="outcomeId"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="">指定なし</option>
                  {outcomes.map((outcome) => (
                    <option key={outcome.id} value={outcome.id}>
                      {outcome.title}（{outcomeKindLabels[outcome.kind]}・
                      {outcome.createdAt.toISOString().slice(0, 10)}）
                    </option>
                  ))}
                </select>
              </label>
              <div className="sm:col-span-2">
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  記録する
                </button>
              </div>
            </form>
          </section>
        ) : null}
      </div>
    </main>
  );
}

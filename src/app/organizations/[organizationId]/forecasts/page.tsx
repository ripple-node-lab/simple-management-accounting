import Link from "next/link";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import { createScenarioAction } from "@/server/forecasting/actions";
import { hasMinimumRole } from "@/server/rbac/roles";

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

const methodLabels: Record<string, string> = {
  MONTHLY_AVERAGE: "月次平均",
  SAME_MONTH_LAST_YEAR: "前年同月",
};

export default async function ForecastsPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  const { membership } = await requireOrganizationSession(organizationId);
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true },
  });
  const scenarios = await prisma.scenario.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    include: { createdBy: { select: { email: true } } },
  });
  const canEdit = hasMinimumRole(membership.role, "EDITOR");

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto max-w-4xl">
        <Link href="/" className="text-sm text-slate-500 hover:underline">
          ← ホーム
        </Link>
        <h1 className="mt-3 text-2xl font-bold">{organization.name} の予測シナリオ</h1>
        <p className="mt-1 text-sm text-slate-600">
          予測は確定実績から決定的に再計算される推定値であり、確定値ではありません。前提となるシナリオ名・方法・作成時点だけを保存します。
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
            <h2 className="text-lg font-semibold">シナリオを作成</h2>
            <form action={createScenarioAction} className="mt-3 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="organizationId" value={organizationId} />
              <label className="text-sm font-medium">
                シナリオ名
                <input
                  required
                  name="name"
                  maxLength={50}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                予測方法
                <select
                  name="method"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="MONTHLY_AVERAGE">月次平均（過去Nか月の平均）</option>
                  <option value="SAME_MONTH_LAST_YEAR">前年同月（前年同月の実績を使用）</option>
                </select>
              </label>
              <label className="text-sm font-medium">
                平均の対象月数（月次平均の場合）
                <input
                  inputMode="numeric"
                  name="lookbackMonths"
                  defaultValue="3"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                前提メモ（任意）
                <input
                  name="note"
                  maxLength={200}
                  placeholder="例: 新サービスの増収を見込まない保守的な前提"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <div className="sm:col-span-2">
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  作成する
                </button>
              </div>
            </form>
          </section>
        ) : null}

        <section className="mt-4 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">シナリオ一覧</h2>
          </div>
          {scenarios.length === 0 ? (
            <p className="px-5 py-8 text-sm text-slate-500">シナリオはまだありません。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-slate-600">
                  <tr>
                    <th className="px-4 py-3">シナリオ名</th>
                    <th className="px-4 py-3">方法</th>
                    <th className="px-4 py-3">前提</th>
                    <th className="px-4 py-3">作成</th>
                    <th className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scenarios.map((scenario) => (
                    <tr key={scenario.id}>
                      <td className="px-4 py-3 font-medium">{scenario.name}</td>
                      <td className="px-4 py-3">
                        {methodLabels[scenario.method] ?? scenario.method}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{scenario.note ?? "—"}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {scenario.createdAt.toISOString().slice(0, 10)}
                        {scenario.createdBy?.email ? ` / ${scenario.createdBy.email}` : ""}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/organizations/${organizationId}/forecasts/${scenario.id}`}
                          className="text-blue-700 hover:underline"
                        >
                          予測を表示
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

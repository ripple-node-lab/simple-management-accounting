import Link from "next/link";
import { requireOrganizationSession } from "@/server/auth/organization";
import {
  getTrustProfile,
  trustCategoryLabels,
  trustCertaintyLabels,
  trustDisputeStatusLabels,
  trustEvaluatorKindLabels,
} from "@/server/trust/service";
import { prisma } from "@/server/db/prisma";
import { notFound } from "next/navigation";

export default async function TrustProfilePage({
  params,
}: {
  params: Promise<{ organizationId: string; userId: string }>;
}) {
  const { organizationId, userId } = await params;
  const { session } = await requireOrganizationSession(organizationId);
  const membership = await prisma.membership.findFirst({
    where: { userId, organizationId },
    select: { userId: true },
  });
  if (!membership) {
    notFound();
  }
  const { events, counts, subject } = await getTrustProfile(
    session.user.id,
    organizationId,
    userId,
  );

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto max-w-3xl">
        <Link
          href={`/organizations/${organizationId}/trust`}
          className="text-sm text-slate-500 hover:underline"
        >
          ← 信用イベント
        </Link>
        <h1 className="mt-3 text-2xl font-bold">
          信用プロフィール: {subject?.name ?? subject?.email ?? "不明なユーザー"}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          種類ごとの記録件数です。スコアや合計への統合は行わず、自己評価と第三者評価を区別します。この情報は予算・権限・給与に自動連動しません。
        </p>

        <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-lg font-semibold">種類別の件数</h2>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th className="py-1">種類</th>
                <th className="py-1 text-right">自己評価</th>
                <th className="py-1 text-right">第三者評価</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {Object.entries(trustCategoryLabels).map(([category, label]) => (
                <tr key={category}>
                  <td className="py-2">{label}</td>
                  <td className="py-2 text-right tabular-nums">{counts[category]?.SELF ?? 0}件</td>
                  <td className="py-2 text-right tabular-nums">
                    {counts[category]?.THIRD_PARTY ?? 0}件
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-lg font-semibold">記録の明細</h2>
          {events.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">記録はまだありません。</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {events.map((event) => (
                <li key={event.id} className="py-3 text-sm">
                  <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-800">
                    {trustCategoryLabels[event.category]}
                  </span>{" "}
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                    {trustEvaluatorKindLabels[event.evaluatorKind]}
                  </span>{" "}
                  <span className="text-xs text-slate-500">
                    確実性: {trustCertaintyLabels[event.certainty]} /{" "}
                    {event.occurredOn.toISOString().slice(0, 10)}
                  </span>
                  <p className="mt-1">{event.rationale}</p>
                  {event.outcome ? (
                    <p className="mt-0.5 text-xs text-slate-500">
                      根拠の成果: {event.outcome.title}
                    </p>
                  ) : null}
                  {event.disputes.length > 0 ? (
                    <ul className="mt-1 space-y-0.5">
                      {event.disputes.map((dispute) => (
                        <li key={dispute.id} className="text-xs text-slate-600">
                          <span className="rounded-full bg-orange-100 px-2 py-0.5 font-semibold text-orange-800">
                            異議{trustDisputeStatusLabels[dispute.status]}
                          </span>{" "}
                          {dispute.reason}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}

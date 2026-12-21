import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import {
  addTrustDisputeAction,
  addTrustEventAction,
  removeTrustEventAction,
  resolveTrustDisputeAction,
} from "@/server/trust/actions";
import {
  listTrustEvents,
  trustCategoryLabels,
  trustCertaintyLabels,
  trustDisputeStatusLabels,
  trustEvaluatorKindLabels,
} from "@/server/trust/service";
import Link from "next/link";
import { hasMinimumRole } from "@/server/rbac/roles";
import { outcomeKindLabels } from "@/server/outcomes/validation";
import { conflictSignalKindLabels, detectConflictsOfInterest } from "@/server/trust/conflicts";

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function TrustEventsPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  const { session, membership } = await requireOrganizationSession(organizationId);
  const [events, members, outcomes, conflictSignals] = await Promise.all([
    listTrustEvents(session.user.id, organizationId),
    prisma.membership.findMany({
      where: { organizationId },
      include: { user: { select: { id: true, email: true, name: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.outcome.findMany({
      where: { organizationId, isActive: true },
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true, kind: true, createdAt: true },
    }),
    detectConflictsOfInterest(session.user.id, organizationId),
  ]);
  const canEdit = hasMinimumRole(membership.role, "EDITOR");
  const isAdmin = hasMinimumRole(membership.role, "ADMIN");

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto max-w-3xl">
        <a
          href={`/organizations/${organizationId}/dashboard`}
          className="text-sm text-slate-500 hover:underline"
        >
          ← ダッシュボード
        </a>
        <h1 className="mt-3 text-2xl font-bold">信用イベント</h1>
        <p className="mt-1 text-sm text-slate-600">
          実行・専門性・判断・協力・検証に関する根拠つきの記録です。予算・権限・給与への自動連動は行わず、投票・採決の機能はありません。判断は利用者に委ねられます。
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

        {conflictSignals.length > 0 ? (
          <section className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-amber-900">利益相反の可能性（自動検出）</h2>
            <p className="mt-1 text-xs text-amber-800">
              ルールベースの自動検出による参考情報です。誤検出や見落としがありえます。記録の非表示やペナルティには利用されず、判断は利用者に委ねられます。
            </p>
            <ul className="mt-2 space-y-1">
              {conflictSignals.map((signal, index) => (
                <li key={index} className="text-sm text-amber-900">
                  <span className="mr-1 rounded-full bg-amber-200 px-2 py-0.5 text-xs font-semibold">
                    {conflictSignalKindLabels[signal.kind]}
                  </span>
                  {signal.detail}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-lg font-semibold">記録一覧</h2>
          {events.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">信用イベントはまだありません。</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {events.map((event) => (
                <li key={event.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                  <div>
                    <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-800">
                      {trustCategoryLabels[event.category]}
                    </span>{" "}
                    <span className="font-medium">{event.subject.name ?? event.subject.email}</span>{" "}
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                      {trustEvaluatorKindLabels[event.evaluatorKind]}
                    </span>{" "}
                    <span className="text-xs text-slate-500">
                      確実性: {trustCertaintyLabels[event.certainty]}
                    </span>
                    <p className="mt-1">{event.rationale}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {event.occurredOn.toISOString().slice(0, 10)}
                      {event.evaluator?.email ? ` / 記録: ${event.evaluator.email}` : ""}
                      {event.outcome ? ` / 根拠の成果: ${event.outcome.title}` : ""}
                      {" / "}
                      <Link
                        href={`/organizations/${organizationId}/trust/profile/${event.subject.id}`}
                        className="text-blue-700 hover:underline"
                      >
                        プロフィール
                      </Link>
                    </p>
                    {event.disputes.length > 0 ? (
                      <ul className="mt-1 space-y-1">
                        {event.disputes.map((dispute) => (
                          <li key={dispute.id} className="text-xs">
                            <span
                              className={
                                dispute.status === "OPEN"
                                  ? "rounded-full bg-orange-100 px-2 py-0.5 font-semibold text-orange-800"
                                  : "rounded-full bg-slate-100 px-2 py-0.5 text-slate-600"
                              }
                            >
                              異議{trustDisputeStatusLabels[dispute.status]}
                            </span>{" "}
                            <span className="text-slate-700">{dispute.reason}</span>
                            {dispute.resolutionNote ? (
                              <span className="text-slate-500">
                                （対応: {dispute.resolutionNote}）
                              </span>
                            ) : null}
                            {canEdit && dispute.status === "OPEN" ? (
                              <span className="ml-2 inline-flex gap-2">
                                <details className="inline-block">
                                  <summary className="inline cursor-pointer text-blue-700 hover:underline">
                                    解決
                                  </summary>
                                  <form
                                    action={resolveTrustDisputeAction}
                                    className="mt-1 flex gap-1"
                                  >
                                    <input
                                      type="hidden"
                                      name="organizationId"
                                      value={organizationId}
                                    />
                                    <input type="hidden" name="disputeId" value={dispute.id} />
                                    <input type="hidden" name="status" value="RESOLVED" />
                                    <input
                                      required
                                      name="resolutionNote"
                                      maxLength={500}
                                      placeholder="対応メモ"
                                      aria-label="対応メモ"
                                      className="w-40 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                                    />
                                    <button className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold hover:bg-slate-50">
                                      解決する
                                    </button>
                                  </form>
                                </details>
                                {dispute.createdById === session.user.id ? (
                                  <form action={resolveTrustDisputeAction} className="inline">
                                    <input
                                      type="hidden"
                                      name="organizationId"
                                      value={organizationId}
                                    />
                                    <input type="hidden" name="disputeId" value={dispute.id} />
                                    <input type="hidden" name="status" value="WITHDRAWN" />
                                    <button className="text-slate-500 hover:underline">
                                      取り下げ
                                    </button>
                                  </form>
                                ) : null}
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {canEdit ? (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-xs text-blue-700 hover:underline">
                          異議を申し立てる
                        </summary>
                        <form action={addTrustDisputeAction} className="mt-1 flex gap-2">
                          <input type="hidden" name="organizationId" value={organizationId} />
                          <input type="hidden" name="trustEventId" value={event.id} />
                          <input
                            required
                            name="reason"
                            maxLength={500}
                            placeholder="異議の理由"
                            aria-label={`異議の理由（${event.category}）`}
                            className="w-64 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                          />
                          <button className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold hover:bg-slate-50">
                            申し立て
                          </button>
                        </form>
                      </details>
                    ) : null}
                  </div>
                  {canEdit && (event.evaluatorId === session.user.id || isAdmin) ? (
                    <form action={removeTrustEventAction}>
                      <input type="hidden" name="organizationId" value={organizationId} />
                      <input type="hidden" name="eventId" value={event.id} />
                      <button
                        aria-label={`信用イベント「${event.category} ${event.occurredOn.toISOString().slice(0, 10)}」を削除`}
                        className="text-xs text-red-700 hover:underline"
                      >
                        削除
                      </button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        {canEdit ? (
          <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-lg font-semibold">記録する</h2>
            <p className="mt-1 text-xs text-slate-500">
              自分自身を対象にすると自己評価、他のメンバーを対象にすると第三者評価として記録されます。
            </p>
            <form action={addTrustEventAction} className="mt-3 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="organizationId" value={organizationId} />
              <label className="text-sm font-medium">
                対象メンバー
                <select
                  name="subjectUserId"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  {members.map((member) => (
                    <option key={member.user.id} value={member.user.id}>
                      {member.user.name
                        ? `${member.user.name}（${member.user.email}）`
                        : member.user.email}
                      {member.user.id === session.user.id ? "（自分）" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                種類
                <select
                  name="category"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  {Object.entries(trustCategoryLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                確実性
                <select
                  name="certainty"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  {Object.entries(trustCertaintyLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                発生日
                <input
                  type="date"
                  required
                  name="occurredOn"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                根拠となる成果（任意）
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
              <label className="text-sm font-medium sm:col-span-2">
                根拠
                <textarea
                  required
                  name="rationale"
                  maxLength={500}
                  rows={2}
                  placeholder="例: 〇〇プロジェクトで納期どおりに成果物を交付し、検証まで完了した"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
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

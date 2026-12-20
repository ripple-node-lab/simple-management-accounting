import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import {
  inactivateOutcomeAction,
  transitionOutcomeStatusAction,
  updateOutcomeAction,
} from "@/server/outcomes/actions";
import {
  addOutcomeEvidenceAction,
  addOutcomeLinkAction,
  removeOutcomeEvidenceAction,
  removeOutcomeLinkAction,
} from "@/server/outcomes/evidence-actions";
import { evidenceKindLabels, linkRelationLabels } from "@/server/outcomes/evidences";
import { getOutcome } from "@/server/outcomes/service";
import { outcomeKindLabels, outcomeStatusLabels } from "@/server/outcomes/validation";
import { AccountingInputError } from "@/server/accounting/validation";
import { hasMinimumRole } from "@/server/rbac/roles";
import { OutcomeStatus } from "@prisma/client";

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function dateInputValue(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : "";
}

export default async function OutcomeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string; outcomeId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId, outcomeId } = await params;
  const query = await searchParams;
  const { session, membership } = await requireOrganizationSession(organizationId);
  let outcome;
  try {
    outcome = await getOutcome(session.user.id, organizationId, outcomeId);
  } catch (error) {
    if (error instanceof AccountingInputError) {
      notFound();
    }
    throw error;
  }
  // 無効化済みでも現在の発生元は選択肢に残し、別項目の保存で消えないようにする
  const [departments, projects] = await Promise.all([
    prisma.department.findMany({
      where: {
        organizationId,
        OR: [{ isActive: true }, { id: outcome.originDepartmentId ?? "" }],
      },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true, isActive: true },
    }),
    prisma.project.findMany({
      where: {
        organizationId,
        OR: [{ isActive: true }, { id: outcome.originProjectId ?? "" }],
      },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true, isActive: true },
    }),
  ]);
  const canEdit = hasMinimumRole(membership.role, "EDITOR") && outcome.isActive;
  const statusOrder = Object.values(OutcomeStatus);
  const currentIndex = statusOrder.indexOf(outcome.status);

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto max-w-3xl">
        <Link
          href={`/organizations/${organizationId}/outcomes`}
          className="text-sm text-slate-500 hover:underline"
        >
          ← 成果台帳
        </Link>
        <h1 className="mt-3 text-2xl font-bold">{outcome.title}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {outcomeKindLabels[outcome.kind]} / 登録: {outcome.createdAt.toISOString().slice(0, 10)}
          {outcome.createdBy?.email ? ` / ${outcome.createdBy.email}` : ""}
          {outcome.isActive ? "" : " / 無効化済み"}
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
          <h2 className="text-lg font-semibold">ライフサイクル</h2>
          <ol className="mt-3 flex flex-wrap items-center gap-1 text-xs">
            {statusOrder.map((status, index) => (
              <li key={status} className="flex items-center gap-1">
                <span
                  className={
                    index <= currentIndex
                      ? "rounded-full bg-blue-600 px-2 py-1 font-semibold text-white"
                      : "rounded-full bg-slate-100 px-2 py-1 text-slate-500"
                  }
                >
                  {outcomeStatusLabels[status]}
                </span>
                {index < statusOrder.length - 1 ? <span className="text-slate-300">→</span> : null}
              </li>
            ))}
          </ol>
          {canEdit ? (
            <form
              action={transitionOutcomeStatusAction}
              className="mt-3 flex flex-wrap items-end gap-2"
            >
              <input type="hidden" name="organizationId" value={organizationId} />
              <input type="hidden" name="outcomeId" value={outcome.id} />
              <label className="text-sm font-medium">
                状態を変更
                <select name="status" className="mt-1 rounded-lg border border-slate-300 px-3 py-2">
                  {statusOrder.map((status) => (
                    <option key={status} value={status} selected={status === outcome.status}>
                      {outcomeStatusLabels[status]}
                    </option>
                  ))}
                </select>
              </label>
              <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                変更する
              </button>
            </form>
          ) : null}
          <p className="mt-2 text-xs text-slate-500">
            長期の成果は単年度で失敗と断定せず、効果観測・検証の状態で追跡してください。
          </p>
        </section>

        <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-lg font-semibold">内容</h2>
          {canEdit ? (
            <form action={updateOutcomeAction} className="mt-3 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="organizationId" value={organizationId} />
              <input type="hidden" name="outcomeId" value={outcome.id} />
              <label className="text-sm font-medium sm:col-span-2">
                タイトル
                <input
                  required
                  name="title"
                  maxLength={100}
                  defaultValue={outcome.title}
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
                    <option key={value} value={value} selected={value === outcome.kind}>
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
                    <option
                      key={department.id}
                      value={department.id}
                      selected={department.id === outcome.originDepartmentId}
                    >
                      {department.name}
                      {department.isActive ? "" : "（無効）"}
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
                    <option
                      key={project.id}
                      value={project.id}
                      selected={project.id === outcome.originProjectId}
                    >
                      {project.name}
                      {project.isActive ? "" : "（無効）"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                開始日（任意）
                <input
                  type="date"
                  name="startedOn"
                  defaultValue={dateInputValue(outcome.startedOn)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                完了日（任意）
                <input
                  type="date"
                  name="completedOn"
                  defaultValue={dateInputValue(outcome.completedOn)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                説明（任意）
                <textarea
                  name="description"
                  maxLength={1000}
                  rows={3}
                  defaultValue={outcome.description ?? ""}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <div className="flex items-center gap-3 sm:col-span-2">
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  更新する
                </button>
              </div>
            </form>
          ) : (
            <dl className="mt-3 grid gap-2 text-sm">
              <div>
                <dt className="text-slate-500">説明</dt>
                <dd>{outcome.description ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-slate-500">発生元</dt>
                <dd>
                  {[outcome.originDepartment?.name, outcome.originProject?.name]
                    .filter(Boolean)
                    .join(" / ") || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">期間</dt>
                <dd>
                  {dateInputValue(outcome.startedOn) || "—"} 〜{" "}
                  {dateInputValue(outcome.completedOn) || "—"}
                </dd>
              </div>
            </dl>
          )}
        </section>

        <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-lg font-semibold">証拠</h2>
          <p className="mt-1 text-xs text-slate-500">
            成果の根拠となるリンク・文書・数値を記録します。評価時点と区別して残します。
          </p>
          {outcome.evidences.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">証拠はまだありません。</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {outcome.evidences.map((evidence) => (
                <li
                  key={evidence.id}
                  className="flex items-start justify-between gap-3 py-2 text-sm"
                >
                  <div>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      {evidenceKindLabels[evidence.kind]}
                    </span>{" "}
                    <span className="font-medium">{evidence.content}</span>
                    {evidence.url ? (
                      <>
                        {" "}
                        <a
                          href={evidence.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-700 hover:underline"
                        >
                          リンク
                        </a>
                      </>
                    ) : null}
                    <span className="ml-2 text-xs text-slate-500">
                      {evidence.recordedOn.toISOString().slice(0, 10)}
                    </span>
                  </div>
                  {canEdit ? (
                    <form action={removeOutcomeEvidenceAction}>
                      <input type="hidden" name="organizationId" value={organizationId} />
                      <input type="hidden" name="outcomeId" value={outcome.id} />
                      <input type="hidden" name="evidenceId" value={evidence.id} />
                      <button
                        aria-label={`証拠「${evidence.content}」を削除`}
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
          {canEdit ? (
            <form action={addOutcomeEvidenceAction} className="mt-4 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="organizationId" value={organizationId} />
              <input type="hidden" name="outcomeId" value={outcome.id} />
              <label className="text-sm font-medium">
                証拠の種類
                <select
                  name="kind"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  {Object.entries(evidenceKindLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                記録日
                <input
                  type="date"
                  name="recordedOn"
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                内容
                <input
                  required
                  name="content"
                  maxLength={500}
                  placeholder="例: 社内勉強会で3回利用された"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                URL（リンクの場合は必須）
                <input
                  name="url"
                  placeholder="https://example.com/evidence"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <div className="sm:col-span-2">
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  証拠を登録する
                </button>
              </div>
            </form>
          ) : null}
        </section>

        <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-lg font-semibold">利用先・波及先</h2>
          <p className="mt-1 text-xs text-slate-500">
            成果が使われた部門や波及したプロジェクトを参照情報として記録します。集計の帰属は発生元のみで、ここに登録しても重複集計されません。
          </p>
          {outcome.links.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">関係はまだありません。</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {outcome.links.map((link) => (
                <li key={link.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                  <div>
                    <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-800">
                      {linkRelationLabels[link.relation]}
                    </span>{" "}
                    <span className="font-medium">
                      {link.department?.name ?? link.project?.name}
                    </span>
                    {link.note ? (
                      <span className="ml-2 text-xs text-slate-500">{link.note}</span>
                    ) : null}
                  </div>
                  {canEdit ? (
                    <form action={removeOutcomeLinkAction}>
                      <input type="hidden" name="organizationId" value={organizationId} />
                      <input type="hidden" name="outcomeId" value={outcome.id} />
                      <input type="hidden" name="linkId" value={link.id} />
                      <button
                        aria-label={`関係「${link.department?.name ?? link.project?.name}」を削除`}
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
          {canEdit ? (
            <form action={addOutcomeLinkAction} className="mt-4 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="organizationId" value={organizationId} />
              <input type="hidden" name="outcomeId" value={outcome.id} />
              <label className="text-sm font-medium">
                関係
                <select
                  name="relation"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  {Object.entries(linkRelationLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                メモ（任意）
                <input
                  name="note"
                  maxLength={200}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                部門（どちらか一方）
                <select
                  name="departmentId"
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
                プロジェクト（どちらか一方）
                <select
                  name="projectId"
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
              <div className="sm:col-span-2">
                <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  関係を登録する
                </button>
              </div>
            </form>
          ) : null}
        </section>

        {canEdit ? (
          <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-lg font-semibold text-red-700">無効化</h2>
            <p className="mt-1 text-sm text-slate-600">
              無効化しても記録は残ります。元に戻す場合は管理者に相談してください。
            </p>
            <form action={inactivateOutcomeAction} className="mt-3">
              <input type="hidden" name="organizationId" value={organizationId} />
              <input type="hidden" name="outcomeId" value={outcome.id} />
              <button className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">
                無効化する
              </button>
            </form>
          </section>
        ) : null}
      </div>
    </main>
  );
}

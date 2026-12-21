import { requireOrganizationSession } from "@/server/auth/organization";
import { getAiSettings, aiDataScopeLabels } from "@/server/ai/settings";
import { updateAiSettingsAction } from "@/server/ai/actions";
import { countAiRequests, isAiConfigured } from "@/server/ai/client";
import { hasMinimumRole } from "@/server/rbac/roles";
import type { AiDataScope } from "@prisma/client";

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function AiSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  const { session, membership } = await requireOrganizationSession(organizationId);
  const [settings, requestCount] = await Promise.all([
    getAiSettings(session.user.id, organizationId),
    countAiRequests(organizationId),
  ]);
  const canEdit = hasMinimumRole(membership.role, "ADMIN");
  const configured = isAiConfigured();

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto max-w-3xl">
        <a
          href={`/organizations/${organizationId}/dashboard`}
          className="text-sm text-slate-500 hover:underline"
        >
          ← ダッシュボード
        </a>
        <h1 className="mt-3 text-2xl font-bold">AI設定</h1>
        <p className="mt-1 text-sm text-slate-600">
          AI分析補助の有効/無効と外部送信範囲を組織ごとに制御します。AIへの送信は利用者の操作時のみ行われ、すべての送信は監査イベントに記録されます。AIの出力は常に「推定」であり、数値の確定値とは分離されます。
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
          <h2 className="text-lg font-semibold">現在の状態</h2>
          <ul className="mt-3 space-y-1 text-sm">
            <li>
              AI機能: <span className="font-semibold">{settings.aiEnabled ? "有効" : "無効"}</span>
            </li>
            <li>
              外部送信範囲:{" "}
              <span className="font-semibold">{aiDataScopeLabels[settings.dataScope]}</span>
            </li>
            <li>
              APIキー:{" "}
              {configured ? (
                <span className="text-emerald-700">設定済み</span>
              ) : (
                <span className="text-amber-700">
                  未設定（AI機能を有効にしても利用できません。環境変数 OPENAI_API_KEY
                  を設定してください）
                </span>
              )}
            </li>
            <li>これまでのAI要求件数: {requestCount}件（監査イベントに記録）</li>
          </ul>
        </section>

        <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-lg font-semibold">外部送信範囲の意味</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
            <li>
              <span className="font-medium">{aiDataScopeLabels.MINIMAL}</span>:
              金額・件数・分類名などの集計値のみ送信します。摘要・成果タイトル・メンバー名などの自由記述は送信されません。
            </li>
            <li>
              <span className="font-medium">{aiDataScopeLabels.STANDARD}</span>:
              集計値に加えて摘要・タイトルなどの自由記述も送信します。分類候補など文脈が必要な補助の精度が上がります。
            </li>
          </ul>
          <p className="mt-2 text-xs text-slate-500">
            送信範囲のフィルタリングはサーバー側で強制され、送信内容の種類はすべて監査イベントに記録されます。
          </p>
        </section>

        {canEdit ? (
          <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-lg font-semibold">設定を変更する</h2>
            <form action={updateAiSettingsAction} className="mt-3 space-y-4">
              <input type="hidden" name="organizationId" value={organizationId} />
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  name="aiEnabled"
                  defaultChecked={settings.aiEnabled}
                  className="h-4 w-4"
                />
                AI分析補助を有効にする
              </label>
              <fieldset>
                <legend className="text-sm font-medium">外部送信範囲</legend>
                <div className="mt-2 space-y-2">
                  {(Object.keys(aiDataScopeLabels) as AiDataScope[]).map((scope) => (
                    <label key={scope} className="flex items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name="dataScope"
                        value={scope}
                        defaultChecked={settings.dataScope === scope}
                      />
                      {aiDataScopeLabels[scope]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                保存する
              </button>
            </form>
          </section>
        ) : (
          <p className="mt-4 text-sm text-slate-500">設定の変更はADMIN以上の権限が必要です。</p>
        )}
      </div>
    </main>
  );
}

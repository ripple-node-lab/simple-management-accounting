import Link from "next/link";
import { auth } from "@/auth";
import { signOutToHome } from "@/server/auth/actions";
import { prisma } from "@/server/db/prisma";
import { hasMinimumRole } from "@/server/rbac/roles";

const foundations = [
  "入出金ベースの収支記録",
  "分類とCSV取込",
  "月別・分類別の決定的集計",
  "組織分離と監査イベント",
];

const roleLabels = {
  OWNER: "オーナー",
  ADMIN: "管理者",
  EDITOR: "編集者",
  VIEWER: "閲覧者",
} as const;

export default async function Home() {
  const session = await auth();
  const membershipRows = session?.user?.id
    ? await prisma.membership.findMany({
        where: { userId: session.user.id },
        include: {
          organization: {
            select: { name: true },
          },
        },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const memberships = membershipRows.map((membership) => ({
    organizationId: membership.organizationId,
    organizationName: membership.organization.name,
    role: membership.role,
  }));
  const auditOrganizationIds = memberships
    .filter((membership) => hasMinimumRole(membership.role, "ADMIN"))
    .map((membership) => membership.organizationId);
  const auditEvents = auditOrganizationIds.length
    ? await prisma.auditEvent.findMany({
        where: { organizationId: { in: auditOrganizationIds } },
        include: { organization: true, actor: true },
        orderBy: { createdAt: "desc" },
        take: 5,
      })
    : [];

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-10 text-slate-950">
      <section className="mx-auto flex max-w-5xl flex-col gap-8">
        <div className="rounded-3xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-500">Simple Management Accounting</p>
              <h1 className="mt-3 text-3xl font-bold tracking-tight">
                簡易管理会計プラットフォーム
              </h1>
            </div>
            {session?.user ? (
              <form action={signOutToHome}>
                <button
                  type="submit"
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50"
                >
                  ログアウト
                </button>
              </form>
            ) : (
              <Link
                href="/signin"
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
              >
                ログイン
              </Link>
            )}
          </div>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-700">
            会計に詳しくない人でも、分類と過去データを登録するだけで、企業のお金の流れ、
            費用構造、予算と実績を直感的に理解できるツールです。現在は分類管理、手入力収支、CSV取込、集計ダッシュボードまで利用できます。
          </p>
        </div>

        {session?.user ? (
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <h2 className="text-lg font-semibold">ログイン中のユーザー</h2>
              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">名前</dt>
                  <dd>{session.user.name ?? "未設定"}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">メール</dt>
                  <dd>{session.user.email}</dd>
                </div>
              </dl>
            </section>

            <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <h2 className="text-lg font-semibold">所属組織と権限</h2>
              {memberships.length ? (
                <ul className="mt-4 space-y-3 text-sm">
                  {memberships.map((membership) => (
                    <li key={membership.organizationId} className="space-y-2">
                      <div className="flex items-center justify-between gap-4">
                        <span>{membership.organizationName}</span>
                        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium">
                          {roleLabels[membership.role]}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2 text-xs">
                        <Link
                          href={`/organizations/${membership.organizationId}/transactions`}
                          className="rounded-full border border-slate-300 px-3 py-1 font-medium hover:bg-slate-50"
                        >
                          収支明細
                        </Link>
                        <Link
                          href={`/organizations/${membership.organizationId}/dashboard`}
                          className="rounded-full border border-slate-300 px-3 py-1 font-medium hover:bg-slate-50"
                        >
                          ダッシュボード
                        </Link>
                        <Link
                          href={`/organizations/${membership.organizationId}/categories`}
                          className="rounded-full border border-slate-300 px-3 py-1 font-medium hover:bg-slate-50"
                        >
                          分類管理
                        </Link>
                        <Link
                          href={`/organizations/${membership.organizationId}/imports`}
                          className="rounded-full border border-slate-300 px-3 py-1 font-medium hover:bg-slate-50"
                        >
                          CSV取込
                        </Link>
                        {hasMinimumRole(membership.role, "ADMIN") ? (
                          <Link
                            href={`/organizations/${membership.organizationId}/audit`}
                            className="rounded-full border border-slate-300 px-3 py-1 font-medium hover:bg-slate-50"
                          >
                            操作履歴
                          </Link>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 text-sm text-slate-600">所属組織がまだありません。</p>
              )}
            </section>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {foundations.map((item) => (
              <div key={item} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                <h2 className="text-base font-semibold">{item}</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Issue #1 の実装プランに沿って、段階的に追加される基盤機能です。
                </p>
              </div>
            ))}
          </div>
        )}

        {session?.user && auditEvents.length ? (
          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-lg font-semibold">最近の監査イベント（管理者以上）</h2>
            <ul className="mt-4 space-y-3 text-sm">
              {auditEvents.map((event) => (
                <li
                  key={event.id}
                  className="border-b border-slate-100 pb-3 last:border-0 last:pb-0"
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium">{event.action}</span>
                    <time className="text-slate-500" dateTime={event.createdAt.toISOString()}>
                      {event.createdAt.toISOString()}
                    </time>
                  </div>
                  <p className="mt-1 text-slate-600">
                    {event.organization.name} / {event.entityType}
                    {event.actor?.email ? ` / ${event.actor.email}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </section>
    </main>
  );
}

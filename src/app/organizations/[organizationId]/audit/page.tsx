import Link from "next/link";
import { requireOrganizationSession } from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";

export default async function AuditEventsPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  await requireOrganizationSession(organizationId, "ADMIN");
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true },
  });
  const events = await prisma.auditEvent.findMany({
    where: { organizationId },
    include: { actor: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        <header>
          <Link href="/" className="text-sm text-slate-500 hover:underline">
            ← ホーム
          </Link>
          <h1 className="mt-2 text-2xl font-bold">{organization.name} の操作履歴</h1>
          <p className="mt-1 text-sm text-slate-600">
            管理者以上だけが参照できる監査イベントです。最新100件を表示します。
          </p>
        </header>

        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="px-3 py-2 font-medium">日時</th>
                  <th className="px-3 py-2 font-medium">操作</th>
                  <th className="px-3 py-2 font-medium">対象</th>
                  <th className="px-3 py-2 font-medium">実行者</th>
                  <th className="px-3 py-2 font-medium">詳細</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {events.map((event) => (
                  <tr key={event.id}>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-600">
                      <time dateTime={event.createdAt.toISOString()}>
                        {event.createdAt.toISOString()}
                      </time>
                    </td>
                    <td className="px-3 py-3 font-medium">{event.action}</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {event.entityType}
                      {event.entityId ? (
                        <span className="text-slate-500"> / {event.entityId}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {event.actor?.email ?? "system"}
                    </td>
                    <td className="px-3 py-3">
                      {event.metadata ? (
                        <details>
                          <summary className="cursor-pointer text-slate-700">メタデータ</summary>
                          <pre className="mt-2 max-w-xl overflow-auto rounded-lg bg-slate-100 p-3 text-xs">
                            {JSON.stringify(event.metadata, null, 2)}
                          </pre>
                        </details>
                      ) : (
                        ""
                      )}
                    </td>
                  </tr>
                ))}
                {!events.length ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-slate-500">
                      監査イベントがまだありません。
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

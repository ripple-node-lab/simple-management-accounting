import Link from "next/link";
import { notFound } from "next/navigation";
import type { ImportBatchStatus, Prisma } from "@prisma/client";
import { ConfirmSubmitButton } from "@/app/confirm-submit-button";
import { formatDateValue, formatMoney } from "@/server/accounting/validation";
import {
  cancelCsvImportAction,
  executeCsvImportAction,
  validateCsvImportAction,
} from "@/server/importing/actions";
import { guessImportMapping, type ImportMapping } from "@/server/importing/validation";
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

function asStringArray(value: Prisma.JsonValue | null): string[] {
  return Array.isArray(value) ? value.map((cell) => String(cell ?? "")) : [];
}

function readStoredMapping(value: Prisma.JsonValue | null): Partial<ImportMapping> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const mapping = value as Record<string, unknown>;
  const numberValue = (key: string): number | undefined =>
    typeof mapping[key] === "number" ? (mapping[key] as number) : undefined;
  return {
    dateColumn: numberValue("dateColumn"),
    amountColumn: numberValue("amountColumn"),
    typeColumn: numberValue("typeColumn"),
    categoryColumn: numberValue("categoryColumn"),
    descriptionColumn: numberValue("descriptionColumn"),
    currencyColumn: numberValue("currencyColumn"),
    defaultCategoryId:
      typeof mapping.defaultCategoryId === "string" ? mapping.defaultCategoryId : undefined,
  };
}

function selectedIndex(stored: number | null | undefined, guessed: number | null): number | "" {
  return stored ?? guessed ?? "";
}

export default async function ImportBatchPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string; batchId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId, batchId } = await params;
  const query = await searchParams;
  const { membership } = await requireOrganizationSession(organizationId);
  const canEdit = hasMinimumRole(membership.role, "EDITOR");
  const batch = await prisma.importBatch.findFirst({
    where: { id: batchId, organizationId },
    include: {
      createdBy: true,
      rows: {
        include: { category: true },
        orderBy: { rowNumber: "asc" },
      },
    },
  });
  if (!batch) {
    notFound();
  }
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true, defaultCurrency: true },
  });
  const activeCategories = await prisma.category.findMany({
    where: { organizationId, isActive: true },
    orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });

  const headers = asStringArray(batch.headers);
  const guessed = guessImportMapping(headers);
  const stored = readStoredMapping(batch.mapping);
  const canConfigure = canEdit && (batch.status === "UPLOADED" || batch.status === "VALIDATED");
  const canExecute = canEdit && batch.status === "VALIDATED";
  const error = firstParam(query.error);
  const success = firstParam(query.success);
  const hasValidatedRows = batch.rows.some((row) => row.validationStatus !== null);

  function columnSelect(name: string, label: string, value: number | "", required: boolean) {
    return (
      <label className="text-sm font-medium">
        {label}
        <select
          name={name}
          required={required}
          defaultValue={value === "" ? "" : String(value)}
          className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
        >
          {required ? null : <option value="">対応なし</option>}
          {headers.map((header, index) => (
            <option key={`${name}-${index}`} value={index}>
              {index + 1}列目: {header}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 text-slate-950">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link
              href={`/organizations/${organizationId}/imports`}
              className="text-sm text-slate-500 hover:underline"
            >
              ← CSV取込履歴
            </Link>
            <h1 className="mt-2 text-2xl font-bold">{batch.fileName}</h1>
            <p className="mt-1 text-sm text-slate-600">
              {organization.name} / {batch.rowCount}行 / 状態: {statusLabels[batch.status]}
            </p>
          </div>
          <span className="rounded-full bg-slate-900 px-3 py-1 text-sm font-semibold text-white">
            {statusLabels[batch.status]}
          </span>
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

        <section className="grid gap-4 md:grid-cols-5">
          {[
            ["行数", batch.rowCount],
            ["正常", batch.validCount],
            ["エラー", batch.errorCount],
            ["重複候補", batch.duplicateCount],
            ["登録済み", batch.importedCount],
          ].map(([label, count]) => (
            <div key={label} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <h2 className="text-xs font-medium text-slate-500">{label}</h2>
              <p className="mt-1 text-2xl font-bold">{count}</p>
            </div>
          ))}
        </section>

        {canConfigure ? (
          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-lg font-semibold">列対応と分類割当</h2>
            <p className="mt-1 text-sm text-slate-600">
              日付・収支区分・金額は必須です。分類列が空の行には既定分類を使えます。未指定なら未分類として取り込めます。
            </p>
            <form action={validateCsvImportAction} className="mt-4 grid gap-4 md:grid-cols-3">
              <input type="hidden" name="organizationId" value={organizationId} />
              <input type="hidden" name="batchId" value={batch.id} />
              {columnSelect(
                "dateColumn",
                "日付列",
                selectedIndex(stored.dateColumn, guessed.dateColumn),
                true,
              )}
              {columnSelect(
                "typeColumn",
                "収支区分列",
                selectedIndex(stored.typeColumn, guessed.typeColumn),
                true,
              )}
              {columnSelect(
                "amountColumn",
                "金額列",
                selectedIndex(stored.amountColumn, guessed.amountColumn),
                true,
              )}
              {columnSelect(
                "categoryColumn",
                "分類列",
                selectedIndex(stored.categoryColumn, guessed.categoryColumn),
                false,
              )}
              {columnSelect(
                "descriptionColumn",
                "摘要列",
                selectedIndex(stored.descriptionColumn, guessed.descriptionColumn),
                false,
              )}
              {columnSelect(
                "currencyColumn",
                "通貨列",
                selectedIndex(stored.currencyColumn, guessed.currencyColumn),
                false,
              )}
              <label className="text-sm font-medium md:col-span-2">
                分類列が空のときの既定分類
                <select
                  name="defaultCategoryId"
                  defaultValue={stored.defaultCategoryId ?? ""}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="">未分類のまま取り込む</option>
                  {activeCategories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.type === "INCOME" ? "収入" : "支出"} / {category.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
                >
                  検証・プレビューを更新
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {canExecute ? (
          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <h2 className="text-lg font-semibold">取込実行</h2>
            <p className="mt-1 text-sm text-amber-900">
              正常行のみ登録し、エラー行はスキップします。重複候補は既定でスキップし、自動削除はしません。全件をやめる場合は取消を選んでください。
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <form action={executeCsvImportAction} className="flex items-center gap-3">
                <input type="hidden" name="organizationId" value={organizationId} />
                <input type="hidden" name="batchId" value={batch.id} />
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" name="includeDuplicates" className="h-4 w-4" />
                  内容を確認した重複候補も取り込む
                </label>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-600"
                >
                  正常行を取り込む
                </button>
              </form>
              <form action={cancelCsvImportAction}>
                <input type="hidden" name="organizationId" value={organizationId} />
                <input type="hidden" name="batchId" value={batch.id} />
                <ConfirmSubmitButton
                  message="このCSV取込を取消しますか？明細は登録されません。"
                  className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
                >
                  全件取消
                </ConfirmSubmitButton>
              </form>
            </div>
          </section>
        ) : null}

        {canEdit && batch.status === "UPLOADED" ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold">取込取消</h2>
            <p className="mt-1 text-sm text-slate-600">
              検証前に全件をやめる場合は取消できます。取消しても履歴と元データは確認用に残ります。
            </p>
            <form action={cancelCsvImportAction} className="mt-4">
              <input type="hidden" name="organizationId" value={organizationId} />
              <input type="hidden" name="batchId" value={batch.id} />
              <ConfirmSubmitButton
                message="このCSV取込を取消しますか？明細は登録されません。"
                className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
              >
                全件取消
              </ConfirmSubmitButton>
            </form>
          </section>
        ) : null}

        <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">取込前プレビューとエラー一覧</h2>
            <p className="mt-1 text-sm text-slate-600">
              重複候補は日付・収支区分・金額・通貨・分類・摘要が一致する行です。同額の別取引も確認できます。
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-3">行</th>
                  <th className="px-4 py-3">状態</th>
                  <th className="px-4 py-3">日付</th>
                  <th className="px-4 py-3">収支</th>
                  <th className="px-4 py-3 text-right">金額</th>
                  <th className="px-4 py-3">分類</th>
                  <th className="px-4 py-3">摘要</th>
                  <th className="px-4 py-3">確認事項</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batch.rows.map((row) => {
                  const raw = asStringArray(row.rawData);
                  const isError = row.validationStatus === "ERROR";
                  const isValid = row.validationStatus === "VALID";
                  return (
                    <tr key={row.id} className={isError ? "bg-red-50" : undefined}>
                      <td className="px-4 py-3 text-slate-500">{row.rowNumber}</td>
                      <td className="px-4 py-3">
                        {row.validationStatus === null ? (
                          <span className="rounded-full bg-slate-100 px-2 py-1 text-xs">
                            未検証
                          </span>
                        ) : isError ? (
                          <span className="rounded-full bg-red-100 px-2 py-1 text-xs font-medium text-red-700">
                            エラー
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-100 px-2 py-1 text-xs font-medium text-emerald-700">
                            正常
                          </span>
                        )}
                        {row.isDuplicateCandidate ? (
                          <span className="ml-1 rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800">
                            重複候補
                          </span>
                        ) : null}
                        {row.transactionId ? (
                          <span className="ml-1 rounded-full bg-blue-100 px-2 py-1 text-xs font-medium text-blue-700">
                            登録済み
                          </span>
                        ) : null}
                      </td>
                      {hasValidatedRows ? (
                        <>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {row.occurredOn ? formatDateValue(row.occurredOn) : ""}
                          </td>
                          <td className="px-4 py-3">
                            {row.type === "INCOME" ? "収入" : row.type === "EXPENSE" ? "支出" : ""}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {row.amount ? `¥${formatMoney(row.amount)}` : ""}
                          </td>
                          <td className="px-4 py-3">
                            {row.category?.name ?? row.categoryName ?? (
                              <span className="text-amber-700">未分類</span>
                            )}
                          </td>
                          <td className="max-w-xs px-4 py-3">{row.description ?? ""}</td>
                        </>
                      ) : (
                        <td colSpan={5} className="max-w-xl px-4 py-3 text-slate-600">
                          {raw.join(" | ")}
                        </td>
                      )}
                      <td className="max-w-md px-4 py-3 text-sm">
                        {isError ? <span className="text-red-700">{row.errorMessage}</span> : null}
                        {isValid && row.isDuplicateCandidate ? (
                          <span className="text-amber-800">
                            {row.duplicateOfTransactionId
                              ? "登録済み明細と一致します"
                              : "CSV内の別行と一致します"}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

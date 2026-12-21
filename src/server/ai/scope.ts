import type { AiDataScope } from "@prisma/client";

// AIへの外部送信範囲の制御（構想書: 外部送信範囲を制御する）。
// 送信ペイロードは「集計値（aggregates）」と「自由記述（freeText）」に分けて構築し、
// MINIMALスコープでは自由記述をサーバー側で必ず除去する。クライアント側の指定に依存しない。
export type ScopedPayload = {
  aggregates?: Record<string, unknown>;
  freeText?: Record<string, unknown>;
};

export function applyDataScope(
  scope: AiDataScope,
  payload: ScopedPayload,
): Record<string, unknown> {
  if (scope === "STANDARD") {
    return {
      ...(payload.aggregates ?? {}),
      ...(payload.freeText ?? {}),
    };
  }
  // MINIMAL: 集計値のみ。自由記述（摘要・タイトル・名前など個人や取引を特定しうる文字列）は送信しない
  return { ...(payload.aggregates ?? {}) };
}

// 送信したデータの種類を監査用に列挙する（例: ["aggregates:amount,count", "freeText:none"]）
export function describePayloadCategories(scope: AiDataScope, payload: ScopedPayload): string[] {
  const categories: string[] = [];
  const aggregateKeys = Object.keys(payload.aggregates ?? {}).sort();
  if (aggregateKeys.length > 0) {
    categories.push(`aggregates:${aggregateKeys.join(",")}`);
  }
  const freeTextKeys = Object.keys(payload.freeText ?? {}).sort();
  if (scope === "STANDARD" && freeTextKeys.length > 0) {
    categories.push(`freeText:${freeTextKeys.join(",")}`);
  } else if (freeTextKeys.length > 0) {
    categories.push("freeText:excluded-by-scope");
  }
  return categories;
}

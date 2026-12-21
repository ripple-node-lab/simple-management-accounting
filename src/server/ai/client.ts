import { createHash } from "node:crypto";
import type { AiDataScope } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { recordAuditEvent } from "@/server/audit";
import { applyDataScope, describePayloadCategories, type ScopedPayload } from "@/server/ai/scope";

export class AiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AiError";
  }
}

function aiError(code: string, message: string): never {
  throw new AiError(code, message);
}

export function isAiConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

function aiModel(): string {
  return process.env.AI_MODEL?.trim() || "gpt-4o-mini";
}

function aiBaseUrl(): string {
  return (process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/$/, "");
}

// プロンプトの版。テンプレートを変更したらインクリメントし、再現性の追跡に使う
export const AI_PROMPT_VERSION = 1;

export function hashPayload(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

type ChatMessage = { role: "system" | "user"; content: string };

// テストでは差し替え可能なfetcher。本番ではOpenAI互換APIを呼ぶ
export type AiFetcher = (request: {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: ChatMessage[];
}) => Promise<string>;

let fetcherOverride: AiFetcher | null = null;

export function setAiFetcherForTest(fetcher: AiFetcher | null): void {
  fetcherOverride = fetcher;
}

const defaultFetcher: AiFetcher = async ({ baseUrl, apiKey, model, messages }) => {
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, messages, temperature: 0 }),
  });
  if (!response.ok) {
    aiError("REQUEST_FAILED", `AI APIがエラーを返しました（${response.status}）。`);
  }
  const body = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = body.choices?.[0]?.message?.content;
  if (!content) {
    aiError("REQUEST_FAILED", "AI APIの応答が空でした。");
  }
  return content;
};

// AIへの送信は必ずこの関数を通す。ここでスコープによるフィルタリングと監査記録を強制する。
// 利用者の操作（ボタン押下）からのみ呼ばれる設計であり、バックグラウンド送信は行わない。
export async function requestAiCompletion(input: {
  organizationId: string;
  actorUserId: string;
  feature: string;
  scope: AiDataScope;
  payload: ScopedPayload;
  systemPrompt: string;
  userInstruction: string;
  targetPeriod?: string;
}): Promise<{ content: string; payloadSent: Record<string, unknown> }> {
  if (!isAiConfigured()) {
    aiError("NOT_CONFIGURED", "AI機能のAPIキーが設定されていません。");
  }
  const payloadSent = applyDataScope(input.scope, input.payload);
  const dataCategories = describePayloadCategories(input.scope, input.payload);
  const inputHash = hashPayload({
    feature: input.feature,
    payload: payloadSent,
    promptVersion: AI_PROMPT_VERSION,
  });

  const messages: ChatMessage[] = [
    { role: "system", content: input.systemPrompt },
    {
      role: "user",
      content: `${input.userInstruction}\n\n対象期間: ${input.targetPeriod ?? "指定なし"}\n入力データ(JSON):\n${JSON.stringify(payloadSent)}`,
    },
  ];

  // 再現性の追跡: 機能・スコープ・送信データ種類・モデル・プロンプト版・入力ハッシュを監査イベントへ記録する。
  // 送信の事実こそ追跡対象なので、応答の成否に関わらず記録が残るよう送信前に記録する
  await recordAuditEvent({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    action: "ai.requested",
    entityType: "ai_request",
    entityId: null,
    metadata: {
      feature: input.feature,
      scope: input.scope,
      dataCategories,
      model: aiModel(),
      promptVersion: AI_PROMPT_VERSION,
      inputHash,
      targetPeriod: input.targetPeriod ?? null,
    },
  });

  const fetcher = fetcherOverride ?? defaultFetcher;
  const content = await fetcher({
    baseUrl: aiBaseUrl(),
    apiKey: process.env.OPENAI_API_KEY ?? "",
    model: aiModel(),
    messages,
  });

  return { content, payloadSent };
}

export async function countAiRequests(organizationId: string): Promise<number> {
  return prisma.auditEvent.count({
    where: { organizationId, action: "ai.requested" },
  });
}

import { prisma } from "@/server/db/prisma";
import { requireAiEnabled } from "@/server/ai/settings";
import { requestAiCompletion } from "@/server/ai/client";
import { AccountingInputError } from "@/server/accounting/validation";

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

// AI出力はすべて「推定」であり、利用者が確認・修正して初めて確定データになる（構想書）。
// 数値集計はDBの決定的な計算で行い、AIは説明・候補の提示のみを行う。

export type CategorySuggestion = {
  category: string;
  reason: string;
};

function extractJson<T>(content: string): T | null {
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) {
    return null;
  }
  try {
    return JSON.parse(match[0]) as T;
  } catch {
    return null;
  }
}

export async function suggestCategoryForTransaction(
  userId: string,
  organizationId: string,
  input: { memo: string; type: string },
): Promise<{ suggestions: CategorySuggestion[]; rawContent: string | null }> {
  const { dataScope } = await requireAiEnabled(userId, organizationId);
  if (dataScope === "MINIMAL") {
    // 摘要は自由記述でありMINIMALでは送信されないため、この機能は成立しない。
    // 意味のない送信と紛らわしい候補を防ぐため明示的に拒否する
    inputError(
      "AI_SCOPE_INSUFFICIENT",
      "分類候補は摘要を送信する必要があるため、送信範囲が「標準」の場合のみ利用できます。",
    );
  }
  if (!["INCOME", "EXPENSE"].includes(input.type)) {
    inputError("INVALID_TYPE", "収支区分を選択してください。");
  }
  const memo = input.memo.trim();
  if (!memo) {
    inputError("INVALID_MEMO", "摘要を入力してから候補を求めてください。");
  }
  const categories = await prisma.category.findMany({
    where: { organizationId, isActive: true, type: input.type as "INCOME" | "EXPENSE" },
    select: { name: true },
    orderBy: { name: "asc" },
  });
  if (categories.length === 0) {
    inputError("NO_CATEGORIES", "この収支区分の有効な分類がありません。");
  }
  const { content } = await requestAiCompletion({
    organizationId,
    actorUserId: userId,
    feature: "category_suggestion",
    scope: dataScope,
    payload: {
      aggregates: {
        type: input.type,
        categoryNames: categories.map((category) => category.name),
      },
      freeText: { memo },
    },
    systemPrompt:
      "あなたは管理会計の補助AIです。回答は必ず指定されたJSON形式のみで返し、前後に説明文を付けないでください。",
    userInstruction: `摘要に最も適する分類を、与えられた分類名のリストの中から最大3件まで候補として選び、次のJSONのみで回答してください: {"suggestions":[{"category":"分類名","reason":"理由（30文字以内）"}]}。分類名はリストの値をそのまま使い、リストにない名前を作らないでください。判断できない場合は {"suggestions":[]} としてください。`,
  });
  const parsed = extractJson<{ suggestions?: CategorySuggestion[] }>(content);
  const validNames = new Set(categories.map((category) => category.name));
  const rawSuggestions = parsed?.suggestions;
  const suggestions = (Array.isArray(rawSuggestions) ? rawSuggestions : [])
    .filter(
      (suggestion) =>
        typeof suggestion?.category === "string" &&
        validNames.has(suggestion.category) &&
        typeof suggestion?.reason === "string",
    )
    .slice(0, 3);
  if (suggestions.length > 0) {
    return { suggestions, rawContent: null };
  }
  // JSONとして解釈できない・リスト外の名前だけの場合は、テキストをそのまま推定表示に回す
  return { suggestions: [], rawContent: content.slice(0, 500) };
}

type MonthTotals = {
  incomeTotal: string;
  expenseTotal: string;
  transactionCount: number;
  byCategory: { type: string; categoryName: string; total: string; count: number }[];
};

async function monthTotals(
  organizationId: string,
  month: string,
): Promise<
  MonthTotals & {
    topTransactions: {
      amount: string;
      type: string;
      categoryName: string;
      memo: string;
      occurredOn: string;
    }[];
  }
> {
  const [year, monthNumber] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, monthNumber - 1, 1));
  const end = new Date(Date.UTC(year, monthNumber, 1));
  const transactions = await prisma.transaction.findMany({
    where: { organizationId, occurredOn: { gte: start, lt: end } },
    include: { category: { select: { name: true } } },
    orderBy: { amount: "desc" },
  });
  const byCategoryMap = new Map<
    string,
    { type: string; categoryName: string; total: number; count: number }
  >();
  let incomeTotal = 0;
  let expenseTotal = 0;
  for (const transaction of transactions) {
    const amount = Number(transaction.amount);
    if (transaction.type === "INCOME") {
      incomeTotal += amount;
    } else {
      expenseTotal += amount;
    }
    const key = `${transaction.type}:${transaction.category?.name ?? "未分類"}`;
    const entry = byCategoryMap.get(key) ?? {
      type: transaction.type,
      categoryName: transaction.category?.name ?? "未分類",
      total: 0,
      count: 0,
    };
    entry.total += amount;
    entry.count += 1;
    byCategoryMap.set(key, entry);
  }
  return {
    incomeTotal: incomeTotal.toString(),
    expenseTotal: expenseTotal.toString(),
    transactionCount: transactions.length,
    byCategory: [...byCategoryMap.values()].map((entry) => ({
      ...entry,
      total: entry.total.toString(),
    })),
    topTransactions: transactions.slice(0, 10).map((transaction) => ({
      amount: transaction.amount.toString(),
      type: transaction.type,
      categoryName: transaction.category?.name ?? "未分類",
      memo: transaction.description ?? "",
      occurredOn: transaction.occurredOn.toISOString().slice(0, 10),
    })),
  };
}

function previousMonth(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function explainMonthlyVariance(
  userId: string,
  organizationId: string,
  month: string,
): Promise<{ explanation: string }> {
  const { dataScope } = await requireAiEnabled(userId, organizationId);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    inputError("INVALID_MONTH", "対象月が不正です。");
  }
  const [current, previous] = await Promise.all([
    monthTotals(organizationId, month),
    monthTotals(organizationId, previousMonth(month)),
  ]);
  if (current.transactionCount === 0) {
    inputError("NO_DATA", "対象月に明細がないため説明できません。");
  }
  const { content } = await requestAiCompletion({
    organizationId,
    actorUserId: userId,
    feature: "variance_explanation",
    scope: dataScope,
    payload: {
      aggregates: {
        currentMonth: {
          incomeTotal: current.incomeTotal,
          expenseTotal: current.expenseTotal,
          transactionCount: current.transactionCount,
          byCategory: current.byCategory,
        },
        previousMonth: {
          incomeTotal: previous.incomeTotal,
          expenseTotal: previous.expenseTotal,
          transactionCount: previous.transactionCount,
          byCategory: previous.byCategory,
        },
      },
      freeText: {
        topTransactions: current.topTransactions.map((transaction) => ({
          amount: transaction.amount,
          type: transaction.type,
          categoryName: transaction.categoryName,
          memo: transaction.memo,
        })),
      },
    },
    systemPrompt:
      "あなたは管理会計の補助AIです。数値の集計そのものは入力データをそのまま根拠とし、計算をやり直さないでください。",
    userInstruction:
      "対象月と前月の集計データから、変動の主な要因を200文字以内の日本語で推定説明してください。これは推定であり確定ではないことを冒頭に明示し、分類名と金額の変化に言及してください。",
    targetPeriod: month,
  });
  return { explanation: content.slice(0, 1000) };
}

export async function detectMonthlyAnomalies(
  userId: string,
  organizationId: string,
  month: string,
): Promise<{ anomalies: string }> {
  const { dataScope } = await requireAiEnabled(userId, organizationId);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    inputError("INVALID_MONTH", "対象月が不正です。");
  }
  const current = await monthTotals(organizationId, month);
  if (current.transactionCount === 0) {
    inputError("NO_DATA", "対象月に明細がないため指摘できません。");
  }
  const { content } = await requestAiCompletion({
    organizationId,
    actorUserId: userId,
    feature: "anomaly_detection",
    scope: dataScope,
    payload: {
      aggregates: {
        month,
        transactionCount: current.transactionCount,
        incomeTotal: current.incomeTotal,
        expenseTotal: current.expenseTotal,
        byCategory: current.byCategory,
      },
      // 個別明細は集計値ではなく取引単位の情報なので自由記述側に含め、
      // MINIMALでは送信されない。摘要と金額の対応が分かるよう1件ずつまとめる
      freeText: {
        topTransactions: current.topTransactions.map((transaction) => ({
          amount: transaction.amount,
          type: transaction.type,
          categoryName: transaction.categoryName,
          occurredOn: transaction.occurredOn,
          memo: transaction.memo,
        })),
      },
    },
    systemPrompt:
      "あなたは管理会計の補助AIです。数値の集計そのものは入力データをそのまま根拠とし、計算をやり直さないでください。",
    userInstruction:
      "対象月の明細データから、金額が突出している・分類と摘要が不自然に見えるなど確認すべき点を200文字以内の日本語で指摘してください。これは推定であり、見落としや誤検出がありうることを冒頭に明示してください。特にない場合はその旨を述べてください。",
    targetPeriod: month,
  });
  return { anomalies: content.slice(0, 1000) };
}

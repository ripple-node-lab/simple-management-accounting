import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";

// 利益相反の自動検出（構想書: 評価の偏り・利益相反を考慮する）。
// 決定的なルールベース検出であり、結果は参考情報の表示のみに用いる。
// 自動的な非表示・ペナルティ・スコアへの反映は行わない。

export type ConflictSignalKind =
  "MUTUAL_EVALUATION" | "OUTCOME_INTEREST" | "RATING_SKEW" | "SELF_RELIANCE";

export type ConflictSignal = {
  kind: ConflictSignalKind;
  userNames: string[];
  detail: string;
};

export const conflictSignalKindLabels: Record<ConflictSignalKind, string> = {
  MUTUAL_EVALUATION: "相互評価",
  OUTCOME_INTEREST: "成果への利害",
  RATING_SKEW: "評価の偏り",
  SELF_RELIANCE: "自己評価への依存",
};

const SELF_RELIANCE_MIN_EVENTS = 3;
const SELF_RELIANCE_RATIO = 2 / 3;
const RATING_SKEW_MIN_EVALUATIONS = 3;

export async function detectConflictsOfInterest(
  userId: string,
  organizationId: string,
): Promise<ConflictSignal[]> {
  await requireOrganizationAccess(userId, organizationId, "VIEWER");

  const [trustEvents, outcomeEvaluations, users] = await Promise.all([
    prisma.trustEvent.findMany({
      where: { organizationId },
      select: {
        subjectUserId: true,
        evaluatorId: true,
        evaluatorKind: true,
        outcomeId: true,
      },
    }),
    prisma.outcomeEvaluation.findMany({
      where: { outcome: { organizationId } },
      select: {
        outcomeId: true,
        evaluatorId: true,
        evaluatorKind: true,
        evaluatorName: true,
        rating: true,
      },
    }),
    prisma.user.findMany({
      where: { memberships: { some: { organizationId } } },
      select: { id: true, name: true, email: true },
    }),
  ]);
  const userName = new Map(users.map((user) => [user.id, user.name ?? user.email]));
  const nameOf = (id: string | null | undefined) => (id && userName.get(id)) || "不明なユーザー";

  const outcomes = await prisma.outcome.findMany({
    where: { organizationId },
    select: { id: true, title: true, createdById: true },
  });
  const outcomeById = new Map(outcomes.map((outcome) => [outcome.id, outcome]));

  const signals: ConflictSignal[] = [];

  // 1. 相互評価: AがBを評価し、BもAを評価している組合せ
  const evaluatedPairs = new Set<string>();
  for (const event of trustEvents) {
    if (event.evaluatorKind === "THIRD_PARTY" && event.evaluatorId) {
      evaluatedPairs.add(`${event.evaluatorId}->${event.subjectUserId}`);
    }
  }
  const mutualPairs = new Set<string>();
  for (const pair of evaluatedPairs) {
    const [from, to] = pair.split("->");
    if (from !== to && evaluatedPairs.has(`${to}->${from}`)) {
      mutualPairs.add([from, to].sort().join("<->"));
    }
  }
  for (const pairKey of mutualPairs) {
    const [a, b] = pairKey.split("<->");
    signals.push({
      kind: "MUTUAL_EVALUATION",
      userNames: [nameOf(a), nameOf(b)],
      detail: `${nameOf(a)}と${nameOf(b)}が互いの信用イベントを第三者評価として記録しています。`,
    });
  }

  // 2. 成果への利害: 成果の作成者がその成果に紐づく信用イベント・成果評価を行っている
  const interestCases = new Map<string, number>();
  const noteInterest = (evaluatorId: string | null, outcomeId: string | null) => {
    if (!evaluatorId || !outcomeId) {
      return;
    }
    const outcome = outcomeById.get(outcomeId);
    if (outcome && outcome.createdById === evaluatorId) {
      const key = `${evaluatorId}|${outcomeId}`;
      interestCases.set(key, (interestCases.get(key) ?? 0) + 1);
    }
  };
  for (const event of trustEvents) {
    if (event.evaluatorKind === "THIRD_PARTY") {
      noteInterest(event.evaluatorId, event.outcomeId);
    }
  }
  // 成果の定性評価は代理入力がありうる（evaluatorIdは入力担当者で評価者本人とは限らない）ため、
  // 成果への利害の検出には使わない。評価者名は自由記述で利用者と確実に対応づけられない
  for (const [key, count] of interestCases) {
    const [evaluatorId, outcomeId] = key.split("|");
    const outcome = outcomeById.get(outcomeId);
    signals.push({
      kind: "OUTCOME_INTEREST",
      userNames: [nameOf(evaluatorId)],
      detail: `${nameOf(evaluatorId)}は自身が作成した成果「${outcome?.title ?? "不明"}」を第三者評価として${count}件記録しています。`,
    });
  }

  // 3. 評価の偏り: 第三者評価が一定数以上ありすべて最高評価の評価者。
  // 評価者名（自由記述だが実際の評価者を示す）で集計する。evaluatorIdは入力担当者であり評価者本人とは限らない
  const ratingsByEvaluator = new Map<string, string[]>();
  for (const evaluation of outcomeEvaluations) {
    if (evaluation.evaluatorKind === "THIRD_PARTY" && evaluation.evaluatorName) {
      const key = evaluation.evaluatorName.trim().toLowerCase();
      if (!key) {
        continue;
      }
      const list = ratingsByEvaluator.get(key) ?? [];
      list.push(evaluation.rating);
      ratingsByEvaluator.set(key, list);
    }
  }
  for (const [evaluatorKey, ratings] of ratingsByEvaluator) {
    if (
      ratings.length >= RATING_SKEW_MIN_EVALUATIONS &&
      ratings.every((rating) => rating === "HIGH")
    ) {
      const displayName = outcomeEvaluations
        .find(
          (evaluation) =>
            evaluation.evaluatorKind === "THIRD_PARTY" &&
            evaluation.evaluatorName?.trim().toLowerCase() === evaluatorKey,
        )
        ?.evaluatorName?.trim();
      signals.push({
        kind: "RATING_SKEW",
        userNames: [displayName ?? evaluatorKey],
        detail: `${displayName ?? evaluatorKey}の第三者による定性評価${ratings.length}件がすべて「高」です。`,
      });
    }
  }

  // 4. 自己評価への依存: 信用イベントの大部分が自己評価の対象者
  const eventsBySubject = new Map<string, { total: number; self: number }>();
  for (const event of trustEvents) {
    const entry = eventsBySubject.get(event.subjectUserId) ?? { total: 0, self: 0 };
    entry.total += 1;
    if (event.evaluatorKind === "SELF") {
      entry.self += 1;
    }
    eventsBySubject.set(event.subjectUserId, entry);
  }
  for (const [subjectId, counts] of eventsBySubject) {
    if (
      counts.total >= SELF_RELIANCE_MIN_EVENTS &&
      counts.self / counts.total >= SELF_RELIANCE_RATIO
    ) {
      signals.push({
        kind: "SELF_RELIANCE",
        userNames: [nameOf(subjectId)],
        detail: `${nameOf(subjectId)}の信用イベント${counts.total}件中${counts.self}件が自己評価です。`,
      });
    }
  }

  return signals;
}

"use client";

import { useState } from "react";
import { detectAnomaliesAction, explainVarianceAction } from "@/server/ai/feature-actions";

// ダッシュボードのAI補助（変動の説明・異常値の指摘）。
// いずれも「AI推定」として表示し、確定値である集計数値とは視覚的に分離する。
export function DashboardInsights({
  organizationId,
  month,
}: {
  organizationId: string;
  month: string;
}) {
  const [loadingFeature, setLoadingFeature] = useState<string | null>(null);
  const [variance, setVariance] = useState<string | null>(null);
  const [anomalies, setAnomalies] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(feature: "variance" | "anomalies") {
    setLoadingFeature(feature);
    setError(null);
    try {
      const result =
        feature === "variance"
          ? await explainVarianceAction(organizationId, month)
          : await detectAnomaliesAction(organizationId, month);
      if (result.ok) {
        if (feature === "variance" && "explanation" in result.data) {
          setVariance(result.data.explanation);
        }
        if (feature === "anomalies" && "anomalies" in result.data) {
          setAnomalies(result.data.anomalies);
        }
      } else {
        setError(result.error);
      }
    } finally {
      setLoadingFeature(null);
    }
  }

  return (
    <div className="mt-3 rounded-lg border border-violet-200 bg-violet-50 px-4 py-3">
      <p className="text-xs font-semibold text-violet-800">
        AI分析補助（推定であり確定値ではありません）
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => run("variance")}
          disabled={loadingFeature !== null}
          className="rounded-lg border border-violet-300 bg-white px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-50"
        >
          {loadingFeature === "variance" ? "AIに確認中…" : "変動の説明をAIに求める"}
        </button>
        <button
          type="button"
          onClick={() => run("anomalies")}
          disabled={loadingFeature !== null}
          className="rounded-lg border border-violet-300 bg-white px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-50"
        >
          {loadingFeature === "anomalies" ? "AIに確認中…" : "異常値の指摘をAIに求める"}
        </button>
      </div>
      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
      {variance ? (
        <div className="mt-2">
          <p className="text-xs font-semibold text-slate-700">
            変動の説明（AI推定・対象月: {month}）
          </p>
          <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{variance}</p>
        </div>
      ) : null}
      {anomalies ? (
        <div className="mt-2">
          <p className="text-xs font-semibold text-slate-700">
            異常値の指摘（AI推定・対象月: {month}）
          </p>
          <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{anomalies}</p>
        </div>
      ) : null}
    </div>
  );
}

"use client";

import { useState } from "react";
import { suggestCategoryAction } from "@/server/ai/feature-actions";
import type { CategorySuggestion } from "@/server/ai/features";

// 摘要と収支区分からAIに分類候補を求めるクライアント島。
// 候補を選択するまでは確定データに反映されない（構想書: 利用者が確認・修正できる）。
export function CategorySuggest({ organizationId }: { organizationId: string }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<CategorySuggestion[]>([]);
  const [rawContent, setRawContent] = useState<string | null>(null);
  const [requested, setRequested] = useState(false);

  async function requestSuggestions() {
    const memoInput = document.querySelector<HTMLInputElement>('input[name="description"]');
    const typeSelect = document.querySelector<HTMLSelectElement>('select[name="type"]');
    const memo = memoInput?.value ?? "";
    const type = typeSelect?.value ?? "EXPENSE";
    setLoading(true);
    setError(null);
    setRequested(true);
    try {
      const result = await suggestCategoryAction(organizationId, memo, type);
      if (result.ok) {
        setSuggestions(result.data.suggestions);
        setRawContent(result.data.rawContent);
      } else {
        setError(result.error);
        setSuggestions([]);
        setRawContent(null);
      }
    } finally {
      setLoading(false);
    }
  }

  function applyCategory(categoryName: string) {
    const select = document.querySelector<HTMLSelectElement>('select[name="categoryId"]');
    if (!select) {
      return;
    }
    const option = [...select.options].find((item) => item.text === categoryName);
    if (option) {
      select.value = option.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  return (
    <div className="lg:col-span-6">
      <button
        type="button"
        onClick={requestSuggestions}
        disabled={loading}
        className="rounded-lg border border-violet-300 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-50"
      >
        {loading ? "AIに確認中…" : "AIに分類候補を提案してもらう"}
      </button>
      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
      {requested && !loading && !error ? (
        <div className="mt-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2">
          <p className="text-xs font-semibold text-violet-800">
            AI推定（確定値ではありません。内容を確認して選択してください）
          </p>
          {suggestions.length > 0 ? (
            <ul className="mt-1 space-y-1">
              {suggestions.map((suggestion) => (
                <li key={suggestion.category}>
                  <button
                    type="button"
                    onClick={() => applyCategory(suggestion.category)}
                    className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-violet-800 ring-1 ring-violet-300 hover:bg-violet-100"
                  >
                    {suggestion.category}
                  </button>{" "}
                  <span className="text-xs text-slate-600">{suggestion.reason}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">
              {rawContent ?? "候補を提示できませんでした。"}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

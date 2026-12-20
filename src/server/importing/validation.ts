import { TransactionType } from "@prisma/client";
import { AccountingInputError, parseOccurredOnInput } from "@/server/accounting/validation";

export type ImportMappingInput = {
  dateColumn: string;
  amountColumn: string;
  typeColumn: string;
  categoryColumn?: string | null;
  descriptionColumn?: string | null;
  currencyColumn?: string | null;
  defaultCategoryId?: string | null;
};

export type ImportMapping = {
  dateColumn: number;
  amountColumn: number;
  typeColumn: number;
  categoryColumn: number | null;
  descriptionColumn: number | null;
  currencyColumn: number | null;
  defaultCategoryId: string | null;
};

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

function normalizeDigits(value: string): string {
  return value.replace(/[０-９]/g, (character) => String(character.charCodeAt(0) - 0xff10));
}

function parseRequiredColumn(value: string, label: string, columnCount: number): number {
  const column = Number(value);
  if (!Number.isInteger(column) || column < 0 || column >= columnCount) {
    inputError("INVALID_COLUMN_MAPPING", `${label}の列対応が正しくありません。`);
  }
  return column;
}

function parseOptionalColumn(
  value: string | null | undefined,
  label: string,
  columnCount: number,
): number | null {
  if (!value) {
    return null;
  }
  return parseRequiredColumn(value, label, columnCount);
}

export function normalizeImportMapping(
  input: ImportMappingInput,
  columnCount: number,
): ImportMapping {
  if (columnCount < 1) {
    inputError("EMPTY_CSV", "CSVに列がありません。");
  }

  const mapping: ImportMapping = {
    dateColumn: parseRequiredColumn(input.dateColumn, "日付", columnCount),
    amountColumn: parseRequiredColumn(input.amountColumn, "金額", columnCount),
    typeColumn: parseRequiredColumn(input.typeColumn, "収支区分", columnCount),
    categoryColumn: parseOptionalColumn(input.categoryColumn, "分類", columnCount),
    descriptionColumn: parseOptionalColumn(input.descriptionColumn, "摘要", columnCount),
    currencyColumn: parseOptionalColumn(input.currencyColumn, "通貨", columnCount),
    defaultCategoryId: input.defaultCategoryId?.trim() || null,
  };

  const requiredColumns = [mapping.dateColumn, mapping.amountColumn, mapping.typeColumn];
  if (new Set(requiredColumns).size !== requiredColumns.length) {
    inputError(
      "INVALID_COLUMN_MAPPING",
      "日付・金額・収支区分にはそれぞれ別の列を指定してください。",
    );
  }

  return mapping;
}

function findColumn(headers: string[], candidates: string[]): number | null {
  const normalizedHeaders = headers.map((header) => header.trim().toLowerCase());
  for (const candidate of candidates) {
    const index = normalizedHeaders.indexOf(candidate.toLowerCase());
    if (index >= 0) {
      return index;
    }
  }
  return null;
}

export function guessImportMapping(headers: string[]): Omit<ImportMapping, "defaultCategoryId"> {
  const fallback = (index: number | null, defaultIndex: number) => index ?? defaultIndex;
  return {
    dateColumn: fallback(findColumn(headers, ["日付", "取引日", "計上日", "date"]), 0),
    amountColumn: fallback(
      findColumn(headers, ["金額", "取引金額", "amount"]),
      Math.min(1, Math.max(headers.length - 1, 0)),
    ),
    typeColumn: fallback(
      findColumn(headers, ["収支区分", "収支", "種別", "type"]),
      Math.min(2, Math.max(headers.length - 1, 0)),
    ),
    categoryColumn: findColumn(headers, ["分類", "カテゴリ", "category"]),
    descriptionColumn: findColumn(headers, ["摘要", "説明", "メモ", "description", "memo"]),
    currencyColumn: findColumn(headers, ["通貨", "currency"]),
  };
}

export function parseCsvDateInput(value: string): Date {
  const normalized = normalizeDigits(value.trim());
  const match =
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(normalized) ??
    /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(normalized);
  if (!match) {
    inputError(
      "INVALID_DATE",
      "日付はYYYY-MM-DD、YYYY/MM/DD、YYYY年M月D日形式で入力してください。",
    );
  }

  const isoDate = `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  return parseOccurredOnInput(isoDate);
}

export function parseCsvTransactionType(value: string): TransactionType {
  const normalized = value.trim().toUpperCase();
  if (["INCOME", "収入", "入金", "+"].includes(normalized)) {
    return "INCOME";
  }
  if (["EXPENSE", "支出", "出金", "-"].includes(normalized)) {
    return "EXPENSE";
  }

  inputError("INVALID_TYPE", "収支区分は収入/入金または支出/出金で入力してください。");
}

export function normalizeCsvDescription(value: string): string | null {
  const description = value.trim();
  if (description.length > 200) {
    inputError("DESCRIPTION_TOO_LONG", "摘要は200文字以内で入力してください。");
  }
  return description || null;
}

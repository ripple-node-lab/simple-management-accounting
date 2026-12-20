import { AccountingInputError, parseOccurredOnInput } from "@/server/accounting/validation";

export type DepartmentInput = {
  name: string;
  sortOrder?: string | null;
  isActive?: boolean;
};

export type NormalizedDepartmentInput = {
  name: string;
  sortOrder: number;
  isActive: boolean;
};

export type ProjectInput = {
  name: string;
  description?: string | null;
  startOn?: string | null;
  endOn?: string | null;
  sortOrder?: string | null;
  isActive?: boolean;
};

export type NormalizedProjectInput = {
  name: string;
  description: string | null;
  startOn: Date | null;
  endOn: Date | null;
  sortOrder: number;
  isActive: boolean;
};

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

function normalizeName(value: string, label: string): string {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name) {
    inputError("INVALID_NAME", `${label}名を入力してください。`);
  }
  if (name.length > 50) {
    inputError("NAME_TOO_LONG", `${label}名は50文字以内で入力してください。`);
  }

  return name;
}

function normalizeSortOrder(value: string | null | undefined): number {
  const raw = value?.trim() || "0";
  if (!/^\d{1,4}$/.test(raw) || Number(raw) > 9999) {
    inputError("INVALID_SORT_ORDER", "表示順は0から9999までの整数で入力してください。");
  }

  return Number(raw);
}

function normalizeOptionalDate(value: string | null | undefined, label: string): Date | null {
  const text = value?.trim();
  if (!text) {
    return null;
  }
  try {
    return parseOccurredOnInput(text);
  } catch {
    inputError("INVALID_DATE", `${label}はYYYY-MM-DD形式で入力してください。`);
  }
}

export function normalizeDepartmentInput(input: DepartmentInput): NormalizedDepartmentInput {
  return {
    name: normalizeName(input.name, "部門"),
    sortOrder: normalizeSortOrder(input.sortOrder),
    isActive: input.isActive ?? true,
  };
}

export function normalizeProjectInput(input: ProjectInput): NormalizedProjectInput {
  const description = input.description?.trim() ?? "";
  if (description.length > 200) {
    inputError("DESCRIPTION_TOO_LONG", "説明は200文字以内で入力してください。");
  }

  const startOn = normalizeOptionalDate(input.startOn, "開始日");
  const endOn = normalizeOptionalDate(input.endOn, "終了日");
  if (startOn && endOn && endOn.getTime() < startOn.getTime()) {
    inputError("INVALID_PERIOD", "終了日は開始日以降の日付にしてください。");
  }

  return {
    name: normalizeName(input.name, "プロジェクト"),
    description: description || null,
    startOn,
    endOn,
    sortOrder: normalizeSortOrder(input.sortOrder),
    isActive: input.isActive ?? true,
  };
}

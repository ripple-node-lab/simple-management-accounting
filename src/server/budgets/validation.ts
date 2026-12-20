import { Prisma } from "@prisma/client";
import { AccountingInputError, normalizeDecimalInput } from "@/server/accounting/validation";

export class BudgetInputError extends AccountingInputError {}

export type BudgetVersionInput = {
  fiscalYear: string;
  name: string;
  kind: string;
  copyFromBudgetId?: string | null;
};

export type NormalizedBudgetVersionInput = {
  fiscalYear: number;
  name: string;
  kind: "INITIAL" | "REVISED";
  copyFromBudgetId: string | null;
};

export type BudgetLineInput = {
  categoryId: string;
  month: number;
  amount: string;
  departmentId?: string | null;
  projectId?: string | null;
};

export type NormalizedBudgetLineInput = {
  categoryId: string;
  month: number;
  amount: Prisma.Decimal;
  departmentId: string | null;
  projectId: string | null;
};

const maximumAmount = new Prisma.Decimal("999999999999999.9999");

function inputError(code: string, message: string): never {
  throw new BudgetInputError(code, message);
}

export function parseBudgetAmountInput(value: string): Prisma.Decimal {
  const normalized = normalizeDecimalInput(value);
  if (!/^\d+(\.\d{1,4})?$/.test(normalized)) {
    inputError("INVALID_AMOUNT", "予算額は小数第4位までの0以上の数値で入力してください。");
  }

  const amount = new Prisma.Decimal(normalized);
  if (amount.gt(maximumAmount)) {
    inputError("AMOUNT_TOO_LARGE", "金額が大きすぎます。");
  }

  return amount;
}

export function normalizeBudgetVersionInput(
  input: BudgetVersionInput,
): NormalizedBudgetVersionInput {
  const fiscalYearText = input.fiscalYear.trim();
  if (!/^\d{4}$/.test(fiscalYearText)) {
    inputError("INVALID_FISCAL_YEAR", "年度は4桁の西暦で入力してください。");
  }
  const fiscalYear = Number(fiscalYearText);
  if (fiscalYear < 2000 || fiscalYear > 2100) {
    inputError("INVALID_FISCAL_YEAR", "年度は2000から2100までの範囲で入力してください。");
  }

  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name) {
    inputError("INVALID_NAME", "予算版の名前を入力してください。");
  }
  if (name.length > 50) {
    inputError("NAME_TOO_LONG", "予算版の名前は50文字以内で入力してください。");
  }

  if (input.kind !== "INITIAL" && input.kind !== "REVISED") {
    inputError("INVALID_KIND", "予算版の種別が正しくありません。");
  }

  return {
    fiscalYear,
    name,
    kind: input.kind,
    copyFromBudgetId: input.copyFromBudgetId?.trim() || null,
  };
}

export function normalizeBudgetLineInput(input: BudgetLineInput): NormalizedBudgetLineInput {
  if (!input.categoryId.trim()) {
    inputError("INVALID_CATEGORY", "分類が指定されていません。");
  }
  if (!Number.isInteger(input.month) || input.month < 1 || input.month > 12) {
    inputError("INVALID_MONTH", "月が正しくありません。");
  }

  return {
    categoryId: input.categoryId.trim(),
    month: input.month,
    amount: parseBudgetAmountInput(input.amount),
    departmentId: input.departmentId?.trim() || null,
    projectId: input.projectId?.trim() || null,
  };
}

export function fiscalYearMonths(
  fiscalYear: number,
  startMonth: number,
): { year: number; month: number }[] {
  const months: { year: number; month: number }[] = [];
  for (let index = 0; index < 12; index += 1) {
    const monthIndex = (startMonth - 1 + index) % 12;
    const year = fiscalYear + Math.floor((startMonth - 1 + index) / 12);
    months.push({ year, month: monthIndex + 1 });
  }

  return months;
}

import { Prisma, TransactionType } from "@prisma/client";

export class AccountingInputError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "AccountingInputError";
    this.code = code;
  }
}

export type TransactionInput = {
  type: string;
  occurredOn: string;
  amount: string;
  categoryId?: string | null;
  departmentId?: string | null;
  projectId?: string | null;
  currency?: string | null;
  description?: string | null;
};

export type NormalizedTransactionInput = {
  type: TransactionType;
  occurredOn: Date;
  amount: Prisma.Decimal;
  categoryId: string | null;
  departmentId: string | null;
  projectId: string | null;
  currency: string;
  description: string | null;
};

export type CategoryInput = {
  name: string;
  type: string;
  sortOrder?: string | null;
  isActive?: boolean;
};

export type NormalizedCategoryInput = {
  name: string;
  type: TransactionType;
  sortOrder: number;
  isActive: boolean;
};

const maximumAmount = new Prisma.Decimal("999999999999999.9999");

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

export function normalizeDecimalInput(value: string): string {
  return value
    .trim()
    .replace(/[０-９]/g, (character) => String(character.charCodeAt(0) - 0xff10))
    .replace(/．/g, ".")
    .replace(/[¥￥]/g, "")
    .replace(/[，、]/g, ",")
    .replace(/,/g, "");
}

export function parseMoneyInput(value: string): Prisma.Decimal {
  const normalized = normalizeDecimalInput(value);
  if (!/^\d+(\.\d{1,4})?$/.test(normalized)) {
    inputError("INVALID_AMOUNT", "金額は小数第4位までの正の数値で入力してください。");
  }

  const amount = new Prisma.Decimal(normalized);
  if (amount.lte(0)) {
    inputError("INVALID_AMOUNT", "金額は0より大きい値で入力してください。");
  }
  if (amount.gt(maximumAmount)) {
    inputError("AMOUNT_TOO_LARGE", "金額が大きすぎます。");
  }

  return amount;
}

export function parseOccurredOnInput(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) {
    inputError("INVALID_DATE", "日付はYYYY-MM-DD形式で入力してください。");
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    inputError("INVALID_DATE", "存在する日付を入力してください。");
  }

  return date;
}

export function parseTransactionType(value: string): TransactionType {
  if (value === "INCOME" || value === "EXPENSE") {
    return value;
  }

  inputError("INVALID_TYPE", "収支区分が正しくありません。");
}

export function normalizeCurrencyInput(value: string | null | undefined): string {
  const currency = (value ?? "JPY").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    inputError("INVALID_CURRENCY", "通貨はISO 4217の3文字コードで入力してください。");
  }

  return currency;
}

export function normalizeTransactionInput(input: TransactionInput): NormalizedTransactionInput {
  const description = input.description?.trim() ?? "";
  if (description.length > 200) {
    inputError("DESCRIPTION_TOO_LONG", "摘要は200文字以内で入力してください。");
  }

  return {
    type: parseTransactionType(input.type),
    occurredOn: parseOccurredOnInput(input.occurredOn),
    amount: parseMoneyInput(input.amount),
    categoryId: input.categoryId?.trim() || null,
    departmentId: input.departmentId?.trim() || null,
    projectId: input.projectId?.trim() || null,
    currency: normalizeCurrencyInput(input.currency),
    description: description || null,
  };
}

export function normalizeCategoryInput(input: CategoryInput): NormalizedCategoryInput {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name) {
    inputError("INVALID_CATEGORY_NAME", "分類名を入力してください。");
  }
  if (name.length > 50) {
    inputError("CATEGORY_NAME_TOO_LONG", "分類名は50文字以内で入力してください。");
  }

  const rawSortOrder = input.sortOrder?.trim() || "0";
  if (!/^\d{1,4}$/.test(rawSortOrder)) {
    inputError("INVALID_SORT_ORDER", "表示順は0から9999までの整数で入力してください。");
  }
  const sortOrder = Number(rawSortOrder);
  if (sortOrder > 9999) {
    inputError("INVALID_SORT_ORDER", "表示順は0から9999までの整数で入力してください。");
  }

  return {
    name,
    type: parseTransactionType(input.type),
    sortOrder,
    isActive: input.isActive ?? true,
  };
}

export function formatMoney(value: Prisma.Decimal | string): string {
  const decimal = new Prisma.Decimal(value.toString());
  const negative = decimal.isNegative();
  const fixed = decimal.abs().toFixed(4);
  const [integerPart, fractionPart = ""] = fixed.split(".");
  const groupedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const trimmedFraction = fractionPart.replace(/0+$/, "");

  return `${negative ? "-" : ""}${groupedInteger}${trimmedFraction ? `.${trimmedFraction}` : ""}`;
}

export function formatDateValue(value: Date): string {
  return value.toISOString().slice(0, 10);
}

import { OutcomeKind, OutcomeStatus } from "@prisma/client";
import { AccountingInputError } from "@/server/accounting/validation";

export type OutcomeInput = {
  title: string;
  description?: string;
  kind: string;
  originDepartmentId?: string;
  originProjectId?: string;
  startedOn?: string;
  completedOn?: string;
};

const kindValues = new Set<string>(Object.values(OutcomeKind));
const statusValues = new Set<string>(Object.values(OutcomeStatus));

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

export const outcomeKindLabels: Record<OutcomeKind, string> = {
  TECHNOLOGY: "技術",
  IP: "知財",
  SOFTWARE: "ソフトウェア",
  KNOWLEDGE: "知識",
  CAPABILITY: "能力",
  PRODUCTIVITY: "生産性",
  FUTURE_OPPORTUNITY: "将来機会",
  ORG_CONTRIBUTION: "組織貢献",
};

export const outcomeStatusLabels: Record<OutcomeStatus, string> = {
  PROPOSED: "提案",
  IN_PROGRESS: "進行中",
  DELIVERED: "成果物作成",
  OBSERVING: "効果観測",
  VERIFIED: "検証",
  REALIZED: "実現",
};

function normalizeDate(value: string | undefined, label: string): Date | null {
  if (!value?.trim()) {
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    inputError("INVALID_DATE", `${label}はYYYY-MM-DD形式で入力してください。`);
  }
  const date = new Date(`${value.trim()}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    inputError("INVALID_DATE", `${label}が不正です。`);
  }
  return date;
}

export function normalizeOutcomeInput(input: OutcomeInput): {
  title: string;
  description: string | null;
  kind: OutcomeKind;
  originDepartmentId: string | null;
  originProjectId: string | null;
  startedOn: Date | null;
  completedOn: Date | null;
} {
  const title = input.title.trim();
  if (!title) {
    inputError("INVALID_TITLE", "成果のタイトルを入力してください。");
  }
  if (title.length > 100) {
    inputError("INVALID_TITLE", "タイトルは100文字以内にしてください。");
  }
  if (!kindValues.has(input.kind)) {
    inputError("INVALID_KIND", "成果の種類を選択してください。");
  }
  const description = input.description?.trim() ? input.description.trim().slice(0, 1000) : null;
  const startedOn = normalizeDate(input.startedOn, "開始日");
  const completedOn = normalizeDate(input.completedOn, "完了日");
  if (startedOn && completedOn && completedOn < startedOn) {
    inputError("INVALID_DATE_RANGE", "完了日は開始日以降にしてください。");
  }
  return {
    title,
    description,
    kind: input.kind as OutcomeKind,
    originDepartmentId: input.originDepartmentId?.trim() || null,
    originProjectId: input.originProjectId?.trim() || null,
    startedOn,
    completedOn,
  };
}

export function normalizeOutcomeStatus(value: string): OutcomeStatus {
  if (!statusValues.has(value)) {
    inputError("INVALID_STATUS", "状態を選択してください。");
  }
  return value as OutcomeStatus;
}

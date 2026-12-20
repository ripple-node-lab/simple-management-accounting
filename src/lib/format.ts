const numberFormatter = new Intl.NumberFormat("ja-JP");

export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "算出不可";
  }

  return `${formatNumber(Math.round(value * 1000) / 10)}%`;
}

export function formatUnavailableComparison(): string {
  return "比較不能";
}

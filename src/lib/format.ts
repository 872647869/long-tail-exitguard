/** Deterministic display formatting for USD and percentages. */

export function formatUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (value !== 0 && Math.abs(value) < 0.01) return "<$0.01";
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatUsdRange(low: number | null, high: number | null): string {
  if (low === null || high === null) return "—";
  if (Math.abs(high - low) < 0.01) return formatUsd(low);
  return `${formatUsd(low)} – ${formatUsd(high)}`;
}

export function formatPct(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(digits)}%`;
}

export function formatTokenAmount(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

export function shortAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

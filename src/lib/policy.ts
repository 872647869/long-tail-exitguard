/**
 * One-sentence exit policy, parsed deterministically (no LLM).
 *
 * Supported phrasings (case-insensitive):
 *   "Alert me if realizable value drops below 70% of book value"
 *   "Warn when exit discount is over 30%"
 *   "Alert if realizable value falls under $500"
 * Anything unrecognized falls back to the structured threshold input:
 * alert when realizable value is below N% of book value.
 */

import type { ExitEstimate } from "./exit-model";

export type PolicyKind =
  | "realizable_below_pct_of_book"
  | "exit_discount_above_pct"
  | "realizable_below_usd";

export interface Policy {
  kind: PolicyKind;
  /** Percentage points (0..100) or USD, depending on kind. */
  threshold: number;
  source: "text" | "structured";
  rawText: string;
}

export const DEFAULT_POLICY_TEXT =
  "Alert me if realizable value drops below 70% of book value";
export const DEFAULT_THRESHOLD_PCT = 70;

function pct(value: number): number {
  return Math.min(100, Math.max(0, value));
}

export function parsePolicy(text: string, fallbackPct: number): Policy {
  const rawText = text.trim();
  const t = rawText.toLowerCase();

  // "exit discount over/above/exceeds 30%"
  const discount = t.match(
    /discount[^0-9]{0,24}(?:over|above|exceeds?|greater than|more than|>)\s*(\d+(?:\.\d+)?)\s*%/,
  );
  if (discount) {
    return {
      kind: "exit_discount_above_pct",
      threshold: pct(Number(discount[1])),
      source: "text",
      rawText,
    };
  }

  // "below/under $500"
  const usd = t.match(
    /(?:below|under|less than|<)\s*\$\s*([\d,]+(?:\.\d+)?)/,
  );
  if (usd) {
    return {
      kind: "realizable_below_usd",
      threshold: Number(usd[1].replace(/,/g, "")),
      source: "text",
      rawText,
    };
  }

  // "below 70% of book/value" or "70% of book"
  const ofBook = t.match(
    /(?:below|under|less than|<)?\s*(\d+(?:\.\d+)?)\s*%\s*of\s*(?:book|value|position)/,
  );
  if (ofBook) {
    return {
      kind: "realizable_below_pct_of_book",
      threshold: pct(Number(ofBook[1])),
      source: "text",
      rawText,
    };
  }

  // "drops below 70%" (bare percentage, read as % of book value)
  const bare = t.match(/(?:below|under|less than|<)\s*(\d+(?:\.\d+)?)\s*%/);
  if (bare) {
    return {
      kind: "realizable_below_pct_of_book",
      threshold: pct(Number(bare[1])),
      source: "text",
      rawText,
    };
  }

  return {
    kind: "realizable_below_pct_of_book",
    threshold: pct(fallbackPct),
    source: "structured",
    rawText,
  };
}

export function describePolicy(policy: Policy): string {
  switch (policy.kind) {
    case "realizable_below_pct_of_book":
      return `Alert when realizable value < ${policy.threshold}% of book value`;
    case "exit_discount_above_pct":
      return `Alert when exit discount > ${policy.threshold}%`;
    case "realizable_below_usd":
      return `Alert when realizable value < $${policy.threshold.toLocaleString("en-US")}`;
  }
}

export interface PolicyVerdict {
  alert: boolean;
  message: string;
}

export function evaluatePolicy(
  symbol: string,
  estimate: ExitEstimate,
  policy: Policy,
): PolicyVerdict {
  if (!estimate.priced || estimate.realizableUsd === null || estimate.bookValueUsd === null) {
    return {
      alert: true,
      message: `${symbol}: exit value unverifiable (unpriced) — treat as at risk.`,
    };
  }
  const book = estimate.bookValueUsd;
  const realizable = estimate.realizableUsd;
  switch (policy.kind) {
    case "realizable_below_pct_of_book": {
      const ratioPct = book > 0 ? (realizable / book) * 100 : 100;
      const alert = ratioPct < policy.threshold;
      return {
        alert,
        message: alert
          ? `${symbol}: realizable ${ratioPct.toFixed(1)}% of book — below your ${policy.threshold}% line.`
          : `${symbol}: realizable ${ratioPct.toFixed(1)}% of book — above your ${policy.threshold}% line.`,
      };
    }
    case "exit_discount_above_pct": {
      const discount = estimate.exitDiscountPct ?? 0;
      const alert = discount > policy.threshold;
      return {
        alert,
        message: alert
          ? `${symbol}: exit discount ${discount.toFixed(1)}% — over your ${policy.threshold}% limit.`
          : `${symbol}: exit discount ${discount.toFixed(1)}% — within your ${policy.threshold}% limit.`,
      };
    }
    case "realizable_below_usd": {
      const alert = realizable < policy.threshold;
      return {
        alert,
        message: alert
          ? `${symbol}: realizable $${realizable.toFixed(2)} — below your $${policy.threshold} line.`
          : `${symbol}: realizable $${realizable.toFixed(2)} — above your $${policy.threshold} line.`,
      };
    }
  }
}

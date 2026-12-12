/**
 * One-sentence exit policy, parsed deterministically (no LLM).
 *
 * Supported phrasings (case-insensitive):
 *   "Alert me if realizable value drops below 70% of book value"
 *   "Warn when exit discount is over 30%"
 *   "Alert if realizable value falls under $500"
 * Any of them may carry a materiality floor clause:
 *   "…ignore under $10" / "…ignore dust below $25"
 * Positions whose book value is under the floor never raise individual
 * alerts; they are grouped as dust. Anything unrecognized falls back to
 * the structured threshold input: alert when realizable value is below
 * N% of book value.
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
  /**
   * Materiality floor in USD book value: priced positions under it are
   * grouped as dust and never alert individually. 0 disables the floor.
   */
  dustFloorUsd: number;
  source: "text" | "structured";
  rawText: string;
}

export const DEFAULT_POLICY_TEXT =
  "Alert me if realizable value drops below 70% of book value";
export const DEFAULT_THRESHOLD_PCT = 70;
/** $1–3 dust alerting like a real position is noise, not signal. */
export const DEFAULT_DUST_FLOOR_USD = 10;

function pct(value: number): number {
  return Math.min(100, Math.max(0, value));
}

function floorUsd(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : DEFAULT_DUST_FLOOR_USD;
}

export function parsePolicy(
  text: string,
  fallbackPct: number,
  fallbackFloorUsd: number = DEFAULT_DUST_FLOOR_USD,
): Policy {
  const rawText = text.trim();
  let t = rawText.toLowerCase();

  // Materiality floor clause first, and strip it before the threshold
  // patterns run — otherwise "ignore under $10" would be misread as a
  // realizable-below-$10 policy.
  let dustFloorUsd = floorUsd(fallbackFloorUsd);
  const floorClause = t.match(
    /ignore\s+(?:dust\s+|positions?\s+|anything\s+)?(?:under|below|less than|<)\s*\$\s*([\d,]+(?:\.\d+)?)/,
  );
  if (floorClause) {
    dustFloorUsd = floorUsd(Number(floorClause[1].replace(/,/g, "")));
    t = t.replace(floorClause[0], " ");
  }

  // "exit discount over/above/exceeds 30%"
  const discount = t.match(
    /discount[^0-9]{0,24}(?:over|above|exceeds?|greater than|more than|>)\s*(\d+(?:\.\d+)?)\s*%/,
  );
  if (discount) {
    return {
      kind: "exit_discount_above_pct",
      threshold: pct(Number(discount[1])),
      dustFloorUsd,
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
      dustFloorUsd,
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
      dustFloorUsd,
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
      dustFloorUsd,
      source: "text",
      rawText,
    };
  }

  return {
    kind: "realizable_below_pct_of_book",
    threshold: pct(fallbackPct),
    dustFloorUsd,
    source: "structured",
    rawText,
  };
}

export function describePolicy(policy: Policy): string {
  let base: string;
  switch (policy.kind) {
    case "realizable_below_pct_of_book":
      base = `Alert when realizable value < ${policy.threshold}% of book value`;
      break;
    case "exit_discount_above_pct":
      base = `Alert when exit discount > ${policy.threshold}%`;
      break;
    case "realizable_below_usd":
      base = `Alert when realizable value < $${policy.threshold.toLocaleString("en-US")}`;
      break;
  }
  return policy.dustFloorUsd > 0
    ? `${base}; ignoring positions under $${policy.dustFloorUsd.toLocaleString("en-US")} book value (dust)`
    : base;
}

export interface PolicyVerdict {
  alert: boolean;
  /** True when the position sits under the materiality floor. */
  dust: boolean;
  message: string;
}

export function evaluatePolicy(
  symbol: string,
  estimate: ExitEstimate,
  policy: Policy,
): PolicyVerdict {
  if (!estimate.priced || estimate.realizableUsd === null || estimate.bookValueUsd === null) {
    // Book value unknown, so the dust floor cannot apply — an unpriced
    // position might be worth nothing or might be material. It alerts.
    return {
      alert: true,
      dust: false,
      message: `${symbol}: exit value unverifiable (unpriced) — treat as at risk.`,
    };
  }
  if (policy.dustFloorUsd > 0 && estimate.bookValueUsd < policy.dustFloorUsd) {
    return {
      alert: false,
      dust: true,
      message: `${symbol}: book $${estimate.bookValueUsd.toFixed(2)} is under your $${policy.dustFloorUsd} materiality floor — grouped as dust, no individual alert.`,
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
        dust: false,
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
        dust: false,
        message: alert
          ? `${symbol}: exit discount ${discount.toFixed(1)}% — over your ${policy.threshold}% limit.`
          : `${symbol}: exit discount ${discount.toFixed(1)}% — within your ${policy.threshold}% limit.`,
      };
    }
    case "realizable_below_usd": {
      const alert = realizable < policy.threshold;
      return {
        alert,
        dust: false,
        message: alert
          ? `${symbol}: realizable $${realizable.toFixed(2)} — below your $${policy.threshold} line.`
          : `${symbol}: realizable $${realizable.toFixed(2)} — above your $${policy.threshold} line.`,
      };
    }
  }
}

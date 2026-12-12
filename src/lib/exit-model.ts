/**
 * ExitGuard exit model — OUR estimate of realizable exit value.
 *
 * This is a heuristic model, not a quote. It estimates what a position
 * would actually realize if sold into its liquidity pools today:
 *
 *   1. Price impact: constant-product AMM approximation. Selling a
 *      position worth V (at spot) into a pool whose quote-side reserve
 *      is Q yields proceeds = Q*V/(Q+V). The position is split across
 *      the top pools in proportion to their liquidity (a staged exit);
 *      the low end of the range assumes only the deepest pool is used.
 *   2. Risk penalties (fractions of impact proceeds, summed, capped):
 *      thin volume relative to liquidity, position size relative to
 *      the pool, top-10 holder concentration, mint/freeze authority
 *      not renounced, and net whale selling among top traders.
 *
 * Everything is a pure function of API/fixture data — deterministic,
 * unit-tested, and labeled as an estimate in the UI.
 */

export interface PoolLiquidity {
  reserveUsd: number;
  volume24hUsd: number;
}

export interface ExitModelInput {
  /** Book value in USD; null when the token has no market price. */
  bookValueUsd: number | null;
  pools: PoolLiquidity[];
  /** Top holder shares of supply, each 0..100. */
  topHolderPercentages: number[];
  /** true = authority active, false = renounced, null = unknown. */
  mintAuthorityActive: boolean | null;
  freezeAuthorityActive: boolean | null;
  /** -1..1; positive means top traders are net sellers. null = no data. */
  whaleNetSellRatio: number | null;
}

export interface PenaltyComponent {
  factor: string;
  /** Fraction of impact proceeds deducted, 0..1. */
  fraction: number;
}

export interface ExitEstimate {
  priced: boolean;
  bookValueUsd: number | null;
  /** Point estimate of realizable exit value in USD. */
  realizableUsd: number | null;
  realizableLowUsd: number | null;
  realizableHighUsd: number | null;
  /** (book - realizable) / book, as a percentage 0..100. */
  exitDiscountPct: number | null;
  /** Aggregated top-pool liquidity used by the model. */
  totalLiquidityUsd: number;
  volume24hUsd: number;
  top10ConcentrationPct: number | null;
  penalties: PenaltyComponent[];
  badges: string[];
  /** One-line explanation of the dominant factor. */
  reason: string;
}

const MAX_TOTAL_PENALTY = 0.6;
const TOP_POOLS = 3;

/** Percent for reason copy; never renders a misleading "0.0%". */
function pctCopy(pct: number): string {
  return pct < 0.05 ? "under 0.1%" : `${pct.toFixed(1)}%`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Constant-product proceeds from selling `positionUsd` into quote reserve Q. */
export function constantProductProceeds(
  positionUsd: number,
  quoteReserveUsd: number,
): number {
  if (positionUsd <= 0) return 0;
  if (quoteReserveUsd <= 0) return 0;
  return (quoteReserveUsd * positionUsd) / (quoteReserveUsd + positionUsd);
}

/**
 * Proceeds when the position is split across pools in proportion to
 * their liquidity (staged exit). Quote-side reserve of a pool is
 * approximated as half its total reserve value.
 */
export function stagedSellProceeds(
  positionUsd: number,
  pools: PoolLiquidity[],
): number {
  const usable = pools.filter((p) => p.reserveUsd > 0);
  const totalReserve = usable.reduce((sum, p) => sum + p.reserveUsd, 0);
  if (positionUsd <= 0 || totalReserve <= 0) return 0;
  return usable.reduce((sum, pool) => {
    const share = pool.reserveUsd / totalReserve;
    return sum + constantProductProceeds(positionUsd * share, pool.reserveUsd / 2);
  }, 0);
}

/**
 * Net selling pressure among top traders: (sells - buys) / (sells + buys)
 * across the cohort, in -1..1. null when there is no trade data.
 */
export function whaleNetSellRatio(
  traders: { buys: number | null; sells: number | null }[],
): number | null {
  let buys = 0;
  let sells = 0;
  for (const t of traders) {
    buys += t.buys ?? 0;
    sells += t.sells ?? 0;
  }
  if (buys + sells === 0) return null;
  return clamp((sells - buys) / (sells + buys), -1, 1);
}

/**
 * Cash-like assets (native SOL, canonical dollar stablecoins): no pool,
 * holder or authority checks apply — they exit at book value by
 * definition. Applying long-tail penalties to them would be a modeling
 * error, not caution (it priced real USDC at ~64% of book live).
 */
function estimateCashLike(
  bookValueUsd: number | null,
  label: string,
  reason: string,
): ExitEstimate {
  if (bookValueUsd === null) {
    return {
      priced: false,
      bookValueUsd: null,
      realizableUsd: null,
      realizableLowUsd: null,
      realizableHighUsd: null,
      exitDiscountPct: null,
      totalLiquidityUsd: 0,
      volume24hUsd: 0,
      top10ConcentrationPct: null,
      penalties: [],
      badges: [label, "Unpriced"],
      reason: `${label}, but CoinGecko returned no USD value for it.`,
    };
  }
  const book = Math.max(0, bookValueUsd);
  return {
    priced: true,
    bookValueUsd: book,
    realizableUsd: book,
    realizableLowUsd: book,
    realizableHighUsd: book,
    exitDiscountPct: 0,
    totalLiquidityUsd: 0,
    volume24hUsd: 0,
    top10ConcentrationPct: null,
    penalties: [],
    badges: [label, "Liquid"],
    reason,
  };
}

/** Native SOL: the chain's base asset — exits at book value. */
export function estimateNativeSol(bookValueUsd: number | null): ExitEstimate {
  return estimateCashLike(
    bookValueUsd,
    "Native SOL",
    "Native SOL is the base asset — exits at book value, no pool checks needed.",
  );
}

/**
 * Canonical dollar stablecoin (USDC/USDT by mint, not by symbol):
 * dollar-redeemable, deepest pools on Solana — exits at book value.
 * Holder-concentration and whale-selling penalties do not apply.
 */
export function estimateStablecoin(
  bookValueUsd: number | null,
  symbol: string,
): ExitEstimate {
  return estimateCashLike(
    bookValueUsd,
    "Stablecoin",
    `${symbol} is a canonical dollar stablecoin — exits at book value, no pool checks needed.`,
  );
}

/**
 * A priced position beyond the scan limit: book value is known, exit
 * value was not estimated this run (API budget). Not an alert by itself.
 */
export function estimateNotScanned(bookValueUsd: number | null): ExitEstimate {
  return {
    priced: bookValueUsd !== null,
    bookValueUsd,
    realizableUsd: null,
    realizableLowUsd: null,
    realizableHighUsd: null,
    exitDiscountPct: null,
    totalLiquidityUsd: 0,
    volume24hUsd: 0,
    top10ConcentrationPct: null,
    penalties: [],
    badges: ["Not scanned"],
    reason: "Beyond the scan limit by book value — exit value not estimated this run.",
  };
}

export function estimateExit(input: ExitModelInput): ExitEstimate {
  const topPools = [...input.pools]
    .filter((p) => p.reserveUsd > 0)
    .sort((a, b) => b.reserveUsd - a.reserveUsd)
    .slice(0, TOP_POOLS);
  const totalLiquidityUsd = topPools.reduce((s, p) => s + p.reserveUsd, 0);
  const volume24hUsd = topPools.reduce((s, p) => s + p.volume24hUsd, 0);
  const top10ConcentrationPct =
    input.topHolderPercentages.length > 0
      ? input.topHolderPercentages
          .slice(0, 10)
          .reduce((s, pct) => s + clamp(pct, 0, 100), 0)
      : null;

  const base = {
    totalLiquidityUsd,
    volume24hUsd,
    top10ConcentrationPct,
  };

  if (input.bookValueUsd === null) {
    return {
      ...base,
      priced: false,
      bookValueUsd: null,
      realizableUsd: null,
      realizableLowUsd: null,
      realizableHighUsd: null,
      exitDiscountPct: null,
      penalties: [],
      badges: ["Unpriced"],
      reason: "No market price available — realizable value unknown.",
    };
  }

  const book = Math.max(0, input.bookValueUsd);

  if (topPools.length === 0) {
    return {
      ...base,
      priced: true,
      bookValueUsd: book,
      realizableUsd: 0,
      realizableLowUsd: 0,
      realizableHighUsd: 0,
      exitDiscountPct: book > 0 ? 100 : null,
      penalties: [],
      badges: ["No liquidity"],
      reason: "No liquidity pools found — position may be unsellable.",
    };
  }

  /* ---- risk penalties (fractions of impact proceeds) ---- */
  const penalties: PenaltyComponent[] = [];
  const badges: string[] = [];

  const volumeRatio = totalLiquidityUsd > 0 ? volume24hUsd / totalLiquidityUsd : 0;
  if (volumeRatio < 0.15) {
    penalties.push({
      factor: "Thin volume vs liquidity",
      fraction: 0.15 * (1 - volumeRatio / 0.15),
    });
    badges.push("Thin volume");
  }

  const positionShare = totalLiquidityUsd > 0 ? book / totalLiquidityUsd : 1;
  if (positionShare > 0.02) {
    penalties.push({
      factor: "Position large vs pool",
      fraction: Math.min(0.15, (positionShare - 0.02) * 0.35),
    });
  }
  if (positionShare > 0.1) badges.push("Large vs pool");
  if (totalLiquidityUsd < 25_000) badges.push("Illiquid");

  if (top10ConcentrationPct !== null && top10ConcentrationPct > 40) {
    penalties.push({
      factor: "Top-10 holder concentration",
      fraction: Math.min(0.15, ((top10ConcentrationPct - 40) / 60) * 0.15),
    });
    badges.push(
      top10ConcentrationPct > 60 ? "Concentrated holders" : "Holder concentration",
    );
  }

  if (input.mintAuthorityActive === true) {
    penalties.push({ factor: "Mint authority not renounced", fraction: 0.1 });
    badges.push("Mint authority active");
  } else if (input.mintAuthorityActive === null) {
    penalties.push({ factor: "Mint authority unknown", fraction: 0.02 });
  }
  if (input.freezeAuthorityActive === true) {
    penalties.push({ factor: "Freeze authority not renounced", fraction: 0.1 });
    badges.push("Freeze authority active");
  } else if (input.freezeAuthorityActive === null) {
    penalties.push({ factor: "Freeze authority unknown", fraction: 0.02 });
  }
  if (input.mintAuthorityActive === null && input.freezeAuthorityActive === null) {
    badges.push("Authority unknown");
  }

  if (input.whaleNetSellRatio !== null && input.whaleNetSellRatio > 0.1) {
    penalties.push({
      factor: "Whale net selling",
      fraction: Math.min(0.1, (input.whaleNetSellRatio - 0.1) * 0.15),
    });
    if (input.whaleNetSellRatio > 0.3) badges.push("Whale selling");
  }

  const totalPenalty = Math.min(
    MAX_TOTAL_PENALTY,
    penalties.reduce((s, p) => s + p.fraction, 0),
  );

  /* ---- price impact + range ---- */
  const impactProceeds = stagedSellProceeds(book, topPools);
  const topPoolOnlyProceeds = constantProductProceeds(
    book,
    topPools[0].reserveUsd / 2,
  );
  const realizableUsd = impactProceeds * (1 - totalPenalty);
  const realizableLowUsd = topPoolOnlyProceeds * (1 - totalPenalty);
  const realizableHighUsd = impactProceeds * (1 - totalPenalty / 2);
  const exitDiscountPct = book > 0 ? clamp((1 - realizableUsd / book) * 100, 0, 100) : null;

  if (exitDiscountPct !== null && exitDiscountPct < 2) badges.push("Liquid");

  /* ---- one-line reason: the dominant factor ---- */
  const impactFraction = book > 0 ? 1 - impactProceeds / book : 0;
  const dominantPenalty = [...penalties].sort((a, b) => b.fraction - a.fraction)[0];
  let reason: string;
  if (impactFraction >= 0.02 && impactFraction >= (dominantPenalty?.fraction ?? 0)) {
    reason = `Position is ${pctCopy(positionShare * 100)} of pool liquidity — selling moves the price against you.`;
  } else if (dominantPenalty && dominantPenalty.fraction >= 0.02) {
    switch (dominantPenalty.factor) {
      case "Top-10 holder concentration":
        reason = `Top 10 holders control ${pctCopy(top10ConcentrationPct ?? 0)} of supply — exit liquidity can vanish.`;
        break;
      case "Mint authority not renounced":
        reason = "Mint authority not renounced — supply can be inflated.";
        break;
      case "Freeze authority not renounced":
        reason = "Freeze authority not renounced — transfers can be frozen.";
        break;
      case "Whale net selling":
        reason = "Top traders are net sellers — exit is into selling pressure.";
        break;
      case "Thin volume vs liquidity":
        reason = `24h volume is only ${pctCopy(volumeRatio * 100)} of pool liquidity — a full exit would take days.`;
        break;
      default:
        reason = `${dominantPenalty.factor} reduces realizable exit value.`;
    }
  } else {
    reason = "Liquidity is deep relative to position size; exit near book value.";
  }

  return {
    ...base,
    priced: true,
    bookValueUsd: book,
    realizableUsd,
    realizableLowUsd,
    realizableHighUsd,
    exitDiscountPct,
    penalties,
    badges,
    reason,
  };
}

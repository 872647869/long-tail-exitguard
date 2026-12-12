/**
 * Scan orchestration: wallet balances -> per-token market structure ->
 * exit model -> policy verdicts, with an agent decision log that cites
 * the exact CoinGecko endpoints behind every conclusion.
 *
 * Server-side only (imports the CoinGecko client, which holds the key).
 */

import {
  ENDPOINTS,
  getTokenInfo,
  getTokenPools,
  getTopHolders,
  getTopTraders,
  getWalletBalances,
  getWalletPnl,
  isDemoMode,
  isNativeSolMint,
  isStablecoinMint,
} from "./coingecko/client";
import type { WalletBalance, WalletPnl } from "./coingecko/types";
import {
  estimateExit,
  estimateNativeSol,
  estimateNotScanned,
  estimateStablecoin,
  whaleNetSellRatio,
  type ExitEstimate,
} from "./exit-model";
import { formatPct, formatUsd, shortAddress } from "./format";
import {
  describePolicy,
  evaluatePolicy,
  parsePolicy,
  type Policy,
} from "./policy";

export interface HoldingRow {
  tokenAddress: string;
  symbol: string;
  name: string;
  balance: number;
  /** Token decimals from balances; needed to size a Jupiter exit. */
  decimals: number | null;
  priceUsd: number | null;
  estimate: ExitEstimate;
  alert: boolean;
  /** Under the policy's materiality floor: grouped as dust, never alerts. */
  dust: boolean;
  verdict: string;
}

/** Positions grouped under the materiality floor instead of alerting. */
export interface DustSummary {
  count: number;
  /** Combined book value of the dust positions. */
  bookValueUsd: number;
  symbols: string[];
}

/** One position breaching the user's policy line on this scan. */
export interface AlertEntry {
  tokenAddress: string;
  symbol: string;
  /** Policy verdict sentence, e.g. "FROGGY: realizable 23.6% of book …". */
  message: string;
  bookValueUsd: number | null;
  realizableUsd: number | null;
  exitDiscountPct: number | null;
}

export interface DecisionEntry {
  at: string;
  kind: "scan" | "position" | "alert" | "info";
  message: string;
  /** CoinGecko endpoint paths that back this conclusion. */
  citations: string[];
}

export interface ScanResult {
  address: string;
  demoMode: boolean;
  scannedAt: string;
  policy: Policy;
  policyDescription: string;
  pnl: WalletPnl | null;
  holdings: HoldingRow[];
  /** Positions breaching the policy line, riskiest first. */
  alerts: AlertEntry[];
  /** Sub-floor positions grouped as dust (no individual alerts). */
  dust: DustSummary;
  decisions: DecisionEntry[];
  totals: {
    /** Book value of every priced position, scanned or not. */
    bookValueUsd: number;
    /** Book value of the positions the realizable total actually covers. */
    scannedBookValueUsd: number;
    /** Book value left out of the realizable total (beyond scan limit). */
    unscannedBookValueUsd: number;
    /** Estimated realizable value across scanned positions only. */
    realizableUsd: number;
    alertCount: number;
    unpricedCount: number;
    /** Positions that got a full market-structure scan this run. */
    scannedCount: number;
    /** Positions beyond the scan limits, listed unscanned. */
    skippedCount: number;
  };
}

/**
 * Scan budget: balances can return up to 50 positions and a full scan is
 * 4 calls per position. Cap full scans at the top positions by book value
 * plus a capped slice of unpriced positions (the risky ones; a real
 * wallet checked 2026-12-12 carried 21 unpriced of 50 returned, which
 * uncapped would mean 144 calls and a slow scan) and native SOL, which
 * costs no calls. Unpriced positions skip market-structure calls entirely
 * (their estimate is "unpriced" regardless), so the real worst case is
 * 15 x 4 = 60 calls — far under the Analyst plan's 500 RPM even as a
 * single burst.
 */
export const MAX_SCANNED_POSITIONS = 15;
export const MAX_UNPRICED_SCANNED_POSITIONS = 10;
/**
 * Max CoinGecko requests in flight during a scan. 20 keeps a full
 * 60-call fan-out to ~3 waves; per-request timeouts in the client bound
 * the tail when individual calls hang.
 */
export const SCAN_CONCURRENCY = 20;

export function selectScanPositions(
  balances: WalletBalance[],
  limit: number = MAX_SCANNED_POSITIONS,
  unpricedLimit: number = MAX_UNPRICED_SCANNED_POSITIONS,
): { toScan: WalletBalance[]; skipped: WalletBalance[] } {
  // Cash-like positions (native SOL, canonical stablecoins) cost no API
  // calls, so they are always scanned and never consume the priced limit.
  const cashLike = balances.filter(
    (b) => isNativeSolMint(b.tokenAddress) || isStablecoinMint(b.tokenAddress),
  );
  const rest = balances.filter(
    (b) => !isNativeSolMint(b.tokenAddress) && !isStablecoinMint(b.tokenAddress),
  );
  const unpriced = rest.filter((b) => b.valueUsd === null);
  const priced = rest
    .filter((b) => b.valueUsd !== null)
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
  return {
    toScan: [
      ...cashLike,
      ...priced.slice(0, limit),
      ...unpriced.slice(0, unpricedLimit),
    ],
    skipped: [...priced.slice(limit), ...unpriced.slice(unpricedLimit)],
  };
}

/** Tiny concurrency limiter: at most `max` tasks running at once. */
export function createLimiter(max: number) {
  let inFlight = 0;
  const queue: Array<() => void> = [];
  const acquire = (): Promise<void> =>
    inFlight < max
      ? (inFlight++, Promise.resolve())
      : new Promise((resolve) => queue.push(resolve));
  const release = () => {
    const next = queue.shift();
    if (next) next();
    else inFlight--;
  };
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    await acquire();
    try {
      return await task();
    } finally {
      release();
    }
  };
}

type Limiter = ReturnType<typeof createLimiter>;

/**
 * Totals with matching coverage: the realizable total only covers scanned
 * positions, so the book total it is compared against must exclude the
 * unscanned tail too. Comparing realizable (scanned only) with book (all
 * priced) would overstate the exit discount for wallets over the scan cap.
 */
export function summarizeTotals(
  holdings: HoldingRow[],
  unscannedBookValueUsd: number,
  scannedCount: number,
  skippedCount: number,
): ScanResult["totals"] {
  const bookValueUsd = holdings.reduce(
    (s, h) => s + (h.estimate.bookValueUsd ?? 0),
    0,
  );
  return {
    bookValueUsd,
    scannedBookValueUsd: bookValueUsd - unscannedBookValueUsd,
    unscannedBookValueUsd,
    realizableUsd: holdings.reduce(
      (s, h) => s + (h.estimate.realizableUsd ?? 0),
      0,
    ),
    alertCount: holdings.filter((h) => h.alert).length,
    unpricedCount: holdings.filter((h) => !h.estimate.priced).length,
    scannedCount,
    skippedCount,
  };
}

/**
 * Strategy alerts for one scan: every scanned position whose verdict
 * breached the policy line (including unpriced positions, whose exit
 * value is unverifiable). Unscanned positions never alert — no verdict
 * was computed for them. Deterministic; same input, same alerts.
 */
export function collectAlerts(holdings: HoldingRow[]): AlertEntry[] {
  return holdings
    .filter((h) => h.alert)
    .map((h) => ({
      tokenAddress: h.tokenAddress,
      symbol: h.symbol,
      message: h.verdict,
      bookValueUsd: h.estimate.bookValueUsd,
      realizableUsd: h.estimate.realizableUsd,
      exitDiscountPct: h.estimate.exitDiscountPct,
    }));
}

/**
 * Dust grouping: scanned positions under the materiality floor, reported
 * as one combined line instead of individual alerts. Deterministic.
 */
export function collectDust(holdings: HoldingRow[]): DustSummary {
  const dust = holdings.filter((h) => h.dust);
  return {
    count: dust.length,
    bookValueUsd: dust.reduce(
      (s, h) => s + (h.estimate.bookValueUsd ?? 0),
      0,
    ),
    symbols: dust.map((h) => h.symbol),
  };
}

export async function scanWallet(
  address: string,
  policyText: string,
  thresholdPct: number,
  dustFloorUsd?: number,
): Promise<ScanResult> {
  const demoMode = isDemoMode();
  const scannedAt = new Date().toISOString();
  const policy = parsePolicy(policyText, thresholdPct, dustFloorUsd);
  const decisions: DecisionEntry[] = [];
  const log = (
    kind: DecisionEntry["kind"],
    message: string,
    citations: string[] = [],
  ) => decisions.push({ at: scannedAt, kind, message, citations });

  log(
    "scan",
    demoMode
      ? `Demo mode (no COINGECKO_API_KEY set): scanning fixture wallet ${shortAddress(address)} with recorded data.`
      : `Scanning wallet ${shortAddress(address)} on Solana.`,
    [ENDPOINTS.walletBalances(address)],
  );
  log("info", `Policy: ${describePolicy(policy)}${policy.source === "structured" ? " (structured threshold; sentence not recognized)" : ""}.`);

  const [balances, pnl] = await Promise.all([
    getWalletBalances(address),
    getWalletPnl(address),
  ]);
  log(
    "info",
    `Found ${balances.length} position(s)${pnl?.totalPnlUsd != null ? `; wallet PnL to date ${formatUsd(pnl.totalPnlUsd)}` : ""}.`,
    [ENDPOINTS.walletBalances(address), ENDPOINTS.walletPnl(address)],
  );

  const { toScan, skipped } = selectScanPositions(balances);
  if (skipped.length > 0) {
    log(
      "info",
      `Scanning ${toScan.length} of ${balances.length} position(s) (top ${MAX_SCANNED_POSITIONS} by book value, up to ${MAX_UNPRICED_SCANNED_POSITIONS} unpriced, plus cash-like SOL/stablecoins); ${skipped.length} position(s) listed unscanned to stay within API limits.`,
    );
  }

  // Parallel per-position scans, capped at SCAN_CONCURRENCY requests in
  // flight. Each position buffers its own log lines so the decision log
  // stays in a stable order.
  const limit = createLimiter(SCAN_CONCURRENCY);
  const scanned = await Promise.all(
    toScan.map(async (balance) => {
      const entries: DecisionEntry[] = [];
      const row = await scanPosition(balance, address, policy, limit, (kind, message, citations = []) =>
        entries.push({ at: scannedAt, kind, message, citations }),
      );
      return { row, entries };
    }),
  );
  for (const { entries } of scanned) decisions.push(...entries);

  const holdings: HoldingRow[] = [
    ...scanned.map((s) => s.row),
    ...skipped.map((balance) => ({
      tokenAddress: balance.tokenAddress,
      symbol: balance.tokenSymbol,
      name: balance.tokenName,
      balance: balance.balance,
      decimals: balance.tokenDecimals,
      priceUsd: derivedPriceUsd(balance),
      estimate: estimateNotScanned(balance.valueUsd),
      alert: false,
      dust: false,
      verdict: "Not scanned (outside the scan budget for this run).",
    })),
  ];

  // Riskiest first: alerts, then deepest discount; dust sinks to the end.
  holdings.sort((a, b) => {
    if (a.alert !== b.alert) return a.alert ? -1 : 1;
    if (a.dust !== b.dust) return a.dust ? 1 : -1;
    const da = a.estimate.exitDiscountPct ?? -1;
    const db = b.estimate.exitDiscountPct ?? -1;
    return db - da;
  });

  const totals = summarizeTotals(
    holdings,
    skipped.reduce((s, b) => s + (b.valueUsd ?? 0), 0),
    toScan.length,
    skipped.length,
  );

  const alerts = collectAlerts(holdings);
  if (alerts.length > 0) {
    log(
      "alert",
      `Policy alert: ${alerts.length} position(s) breach your line (${describePolicy(policy)}): ${alerts.map((a) => a.symbol).join(", ")}. Prepare an unsigned Jupiter exit from the holdings table; signing stays with you.`,
      [ENDPOINTS.walletBalances(address)],
    );
  }

  const dust = collectDust(holdings);
  if (dust.count > 0) {
    log(
      "info",
      `Dust below floor: ${dust.count} position(s) under your $${policy.dustFloorUsd} materiality floor (combined book ${formatUsd(dust.bookValueUsd)}: ${dust.symbols.join(", ")}) grouped without individual alerts. Lower the floor to alert on them.`,
      [ENDPOINTS.walletBalances(address)],
    );
  }

  log(
    totals.alertCount > 0 ? "alert" : "scan",
    `Scan complete: scanned book ${formatUsd(totals.scannedBookValueUsd)}, estimated realizable ${formatUsd(totals.realizableUsd)} across scanned positions; ${totals.alertCount} alert(s), ${totals.unpricedCount} unpriced${totals.skippedCount > 0 ? `, ${totals.skippedCount} unscanned (${formatUsd(totals.unscannedBookValueUsd)} book, excluded from both totals above; all-priced book ${formatUsd(totals.bookValueUsd)})` : ""}. Exit values are ExitGuard estimates, not quotes.`,
  );

  return {
    address,
    demoMode,
    scannedAt,
    policy,
    policyDescription: describePolicy(policy),
    pnl,
    holdings,
    alerts,
    dust,
    decisions,
    totals,
  };
}

/**
 * Price per token derived from the wallet balances payload (book value /
 * amount). Token info's price_usd is not guaranteed live, so balances —
 * which we already have — are the primary source.
 */
export function derivedPriceUsd(balance: WalletBalance): number | null {
  if (balance.valueUsd === null || balance.balance <= 0) return null;
  return balance.valueUsd / balance.balance;
}

async function scanPosition(
  balance: WalletBalance,
  walletAddress: string,
  policy: Policy,
  limit: Limiter,
  log: (kind: DecisionEntry["kind"], message: string, citations?: string[]) => void,
): Promise<HoldingRow> {
  const token = balance.tokenAddress;

  // Native SOL: base asset, fully liquid. No pool/holder/trader calls.
  if (isNativeSolMint(token)) {
    const estimate = estimateNativeSol(balance.valueUsd);
    const verdict = evaluatePolicy(balance.tokenSymbol, estimate, policy);
    log(
      verdict.alert ? "alert" : verdict.dust ? "info" : "position",
      `${balance.tokenSymbol}: native SOL, book ${formatUsd(estimate.bookValueUsd)}, realizable at book value. ${verdict.message}`,
      [],
    );
    return {
      tokenAddress: token,
      symbol: balance.tokenSymbol,
      name: balance.tokenName,
      balance: balance.balance,
      decimals: balance.tokenDecimals,
      priceUsd: derivedPriceUsd(balance),
      estimate,
      alert: verdict.alert,
      dust: verdict.dust,
      verdict: verdict.message,
    };
  }

  // Canonical stablecoin (by mint): cash-like, exits at book value.
  // No pool/holder/trader calls; long-tail penalties would misprice it.
  if (isStablecoinMint(token)) {
    const estimate = estimateStablecoin(balance.valueUsd, balance.tokenSymbol);
    const verdict = evaluatePolicy(balance.tokenSymbol, estimate, policy);
    log(
      verdict.alert ? "alert" : verdict.dust ? "info" : "position",
      `${balance.tokenSymbol}: canonical stablecoin, book ${formatUsd(estimate.bookValueUsd)}, realizable at book value. ${verdict.message}`,
      [],
    );
    return {
      tokenAddress: token,
      symbol: balance.tokenSymbol,
      name: balance.tokenName,
      balance: balance.balance,
      decimals: balance.tokenDecimals,
      priceUsd: derivedPriceUsd(balance),
      estimate,
      alert: verdict.alert,
      dust: verdict.dust,
      verdict: verdict.message,
    };
  }

  // Unpriced: the estimate is "realizable unknown" no matter what pools,
  // holders or traders say, so skip the 4 market-structure calls. On a
  // dust-heavy wallet this saves up to 40 calls per scan.
  if (balance.valueUsd === null) {
    const estimate = estimateExit({
      bookValueUsd: null,
      pools: [],
      topHolderPercentages: [],
      mintAuthorityActive: null,
      freezeAuthorityActive: null,
      whaleNetSellRatio: null,
    });
    const verdict = evaluatePolicy(balance.tokenSymbol, estimate, policy);
    log(
      "alert",
      `${balance.tokenSymbol}: unpriced by CoinGecko. ${estimate.reason} ${verdict.message}`,
      [ENDPOINTS.walletBalances(walletAddress)],
    );
    return {
      tokenAddress: token,
      symbol: balance.tokenSymbol,
      name: balance.tokenName,
      balance: balance.balance,
      decimals: balance.tokenDecimals,
      priceUsd: null,
      estimate,
      alert: verdict.alert,
      dust: verdict.dust,
      verdict: verdict.message,
    };
  }

  const [pools, info, holders, traders] = await Promise.all([
    limit(() => getTokenPools(token)),
    limit(() => getTokenInfo(token)),
    limit(() => getTopHolders(token)),
    limit(() => getTopTraders(token)),
  ]);

  const estimate = estimateExit({
    bookValueUsd: balance.valueUsd,
    pools: pools.map((p) => ({
      reserveUsd: p.reserveUsd,
      volume24hUsd: p.volume24hUsd,
    })),
    topHolderPercentages: holders
      .map((h) => h.percentage)
      .filter((pct): pct is number => pct !== null),
    mintAuthorityActive: info ? info.mintAuthorityActive : null,
    freezeAuthorityActive: info ? info.freezeAuthorityActive : null,
    whaleNetSellRatio: whaleNetSellRatio(traders),
  });

  const verdict = evaluatePolicy(balance.tokenSymbol, estimate, policy);
  const citations = [
    ENDPOINTS.tokenPools(token),
    ENDPOINTS.tokenInfo(token),
    ENDPOINTS.topHolders(token),
    ENDPOINTS.topTraders(token),
  ];

  log(
    verdict.alert ? "alert" : verdict.dust ? "info" : "position",
    `${balance.tokenSymbol}: book ${formatUsd(estimate.bookValueUsd)}, estimated realizable ${formatUsd(estimate.realizableUsd)} (exit discount ${formatPct(estimate.exitDiscountPct)}). ${estimate.reason} ${verdict.message}`,
    citations,
  );

  return {
    tokenAddress: token,
    symbol: balance.tokenSymbol,
    name: balance.tokenName,
    balance: balance.balance,
    decimals: balance.tokenDecimals ?? info?.decimals ?? null,
    // Balances-derived price first; token info price only as fallback.
    priceUsd: derivedPriceUsd(balance) ?? info?.priceUsd ?? null,
    estimate,
    alert: verdict.alert,
    dust: verdict.dust,
    verdict: verdict.message,
  };
}

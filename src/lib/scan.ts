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
} from "./coingecko/client";
import type { WalletBalance, WalletPnl } from "./coingecko/types";
import { estimateExit, whaleNetSellRatio, type ExitEstimate } from "./exit-model";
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
  priceUsd: number | null;
  estimate: ExitEstimate;
  alert: boolean;
  verdict: string;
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
  decisions: DecisionEntry[];
  totals: {
    bookValueUsd: number;
    realizableUsd: number;
    alertCount: number;
    unpricedCount: number;
  };
}

export async function scanWallet(
  address: string,
  policyText: string,
  thresholdPct: number,
): Promise<ScanResult> {
  const demoMode = isDemoMode();
  const scannedAt = new Date().toISOString();
  const policy = parsePolicy(policyText, thresholdPct);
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

  const holdings: HoldingRow[] = [];
  for (const balance of balances) {
    holdings.push(await scanPosition(balance, policy, log));
  }

  // Riskiest first: alerts, then deepest discount, unpriced last-but-flagged.
  holdings.sort((a, b) => {
    if (a.alert !== b.alert) return a.alert ? -1 : 1;
    const da = a.estimate.exitDiscountPct ?? -1;
    const db = b.estimate.exitDiscountPct ?? -1;
    return db - da;
  });

  const totals = {
    bookValueUsd: holdings.reduce((s, h) => s + (h.estimate.bookValueUsd ?? 0), 0),
    realizableUsd: holdings.reduce((s, h) => s + (h.estimate.realizableUsd ?? 0), 0),
    alertCount: holdings.filter((h) => h.alert).length,
    unpricedCount: holdings.filter((h) => !h.estimate.priced).length,
  };

  log(
    totals.alertCount > 0 ? "alert" : "scan",
    `Scan complete: book ${formatUsd(totals.bookValueUsd)}, estimated realizable ${formatUsd(totals.realizableUsd)} across priced positions; ${totals.alertCount} alert(s), ${totals.unpricedCount} unpriced. Exit values are ExitGuard estimates, not quotes.`,
  );

  return {
    address,
    demoMode,
    scannedAt,
    policy,
    policyDescription: describePolicy(policy),
    pnl,
    holdings,
    decisions,
    totals,
  };
}

async function scanPosition(
  balance: WalletBalance,
  policy: Policy,
  log: (kind: DecisionEntry["kind"], message: string, citations?: string[]) => void,
): Promise<HoldingRow> {
  const token = balance.tokenAddress;
  const [pools, info, holders, traders] = await Promise.all([
    getTokenPools(token),
    getTokenInfo(token),
    getTopHolders(token),
    getTopTraders(token),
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
    mintAuthorityActive: info
      ? info.authorityKnown
        ? info.mintAuthority !== null
        : null
      : null,
    freezeAuthorityActive: info
      ? info.authorityKnown
        ? info.freezeAuthority !== null
        : null
      : null,
    whaleNetSellRatio: whaleNetSellRatio(traders),
  });

  const verdict = evaluatePolicy(balance.tokenSymbol, estimate, policy);
  const citations = [
    ENDPOINTS.tokenPools(token),
    ENDPOINTS.tokenInfo(token),
    ENDPOINTS.topHolders(token),
    ENDPOINTS.topTraders(token),
  ];

  if (estimate.priced) {
    log(
      verdict.alert ? "alert" : "position",
      `${balance.tokenSymbol}: book ${formatUsd(estimate.bookValueUsd)}, estimated realizable ${formatUsd(estimate.realizableUsd)} (exit discount ${formatPct(estimate.exitDiscountPct)}). ${estimate.reason} ${verdict.message}`,
      citations,
    );
  } else {
    log(
      "alert",
      `${balance.tokenSymbol}: unpriced by CoinGecko, ${pools.length} pool(s) found. ${estimate.reason} ${verdict.message}`,
      citations,
    );
  }

  return {
    tokenAddress: token,
    symbol: balance.tokenSymbol,
    name: balance.tokenName,
    balance: balance.balance,
    priceUsd: info?.priceUsd ?? null,
    estimate,
    alert: verdict.alert,
    verdict: verdict.message,
  };
}

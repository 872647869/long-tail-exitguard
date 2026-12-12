/**
 * Server-side CoinGecko Onchain client.
 *
 * - Base URL: https://pro-api.coingecko.com/api/v3
 * - Auth: `x-cg-pro-api-key` header from the COINGECKO_API_KEY env var.
 *   The key never reaches the browser; this module is only imported by
 *   server components and route handlers.
 * - Demo mode: when no key is set, recorded fixture responses are served
 *   through the exact same parsers, so the UI works end-to-end offline.
 * - Parsing is defensive: missing/malformed fields degrade to null or
 *   empty collections instead of throwing.
 */

import {
  DEMO_WALLET_ADDRESS,
  fixtureTokenInfo,
  fixtureTokenPools,
  fixtureTopHolders,
  fixtureTopTraders,
  fixtureWalletBalances,
  fixtureWalletPnl,
} from "./fixtures";
import type {
  TokenInfo,
  TokenPool,
  TopHolder,
  TopTrader,
  WalletBalance,
  WalletPnl,
} from "./types";

export { DEMO_WALLET_ADDRESS };

/**
 * Real public long-tail wallet prefilled in live mode so a first-time
 * visitor sees a genuine scan immediately instead of an empty page (and
 * instead of the fixture address, which is not a real wallet and errors
 * against the live API). Read-only public on-chain data; the UI labels it
 * as an example and invites pasting your own address or connecting Phantom.
 * Verified 2026-12-12: ~$1,671 scanned book, ~$1,090 estimated realizable,
 * material policy breaches at the default 70% line / $10 floor (largest:
 * an ~$482 position at ~47% of book). The previous example wallet's
 * alerts were all sub-$10 dust once the materiality floor shipped, so it
 * no longer demonstrated a genuine breach.
 */
export const EXAMPLE_WALLET_ADDRESS =
  "orcACRJYTFjTeo2pV8TfYRTpmqfoYgbVi9GeANXTCc8";

/**
 * Native SOL mint (the system program address CoinGecko reports for the
 * chain's base asset). Native SOL has no pools/holders to check — it is
 * fully liquid by definition, so scans skip market-structure calls for it.
 * Note this is NOT wrapped SOL (So111...112), which is scanned normally.
 */
export const NATIVE_SOL_MINT = "11111111111111111111111111111111";

export function isNativeSolMint(tokenAddress: string): boolean {
  return tokenAddress === NATIVE_SOL_MINT;
}

/**
 * Canonical dollar stablecoins (Circle USDC, Tether USDT). These are
 * cash-like: dollar-redeemable with the deepest pools on Solana, so they
 * exit at book value. The long-tail risk penalties (holder concentration,
 * whale selling) are meaningless for them — applied naively they priced
 * real USDC at ~64% of book in a live scan, which is simply wrong.
 * Lookalike tokens with the same symbol but a different mint are NOT
 * exempt and get the full market-structure scan.
 */
export const STABLECOIN_MINTS: ReadonlySet<string> = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);

export function isStablecoinMint(tokenAddress: string): boolean {
  return STABLECOIN_MINTS.has(tokenAddress);
}

const BASE_URL = "https://pro-api.coingecko.com/api/v3";

/** Endpoint paths, also used as citations in the agent decision log. */
export const ENDPOINTS = {
  walletBalances: (address: string) =>
    `/onchain/wallets/${address}/balances?networks=solana`,
  walletPnl: (address: string) =>
    `/onchain/wallets/${address}/pnl?networks=solana`,
  tokenPools: (token: string) => `/onchain/networks/solana/tokens/${token}/pools`,
  tokenInfo: (token: string) => `/onchain/networks/solana/tokens/${token}/info`,
  topHolders: (token: string) =>
    `/onchain/networks/solana/tokens/${token}/top_holders`,
  topTraders: (token: string) =>
    `/onchain/networks/solana/tokens/${token}/top_traders`,
} as const;

export function isDemoMode(): boolean {
  return !process.env.COINGECKO_API_KEY;
}

/* ------------------------------------------------------------------ */
/* Defensive parsing helpers                                           */
/* ------------------------------------------------------------------ */

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Parse a number that may arrive as string | number | null. */
function num(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/** volume_usd arrives either as a number or as { h24: "..." }. */
function volumeH24(value: unknown): number | null {
  const direct = num(value);
  if (direct !== null) return direct;
  return num(asRecord(value).h24);
}

/** Sum the components that are present; null only when none are. */
function sumNullable(values: Array<number | null>): number | null {
  const present = values.filter((v): v is number => v !== null);
  return present.length > 0 ? present.reduce((s, v) => s + v, 0) : null;
}

/**
 * Normalize an authority field. The live token-info payload reports
 * mint_authority / freeze_authority as "yes" / "no" strings (verified
 * 2026-12-12); fixtures use an address string or null. Anything else is
 * unknown rather than silently treated as renounced.
 */
function authorityActive(value: unknown): boolean | null {
  if (value === null) return false;
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (v === "yes" || v === "true" || v === "active") return true;
  if (v === "no" || v === "false" || v === "none" || v === "renounced") {
    return false;
  }
  // A non-empty address-like string means the authority is still held.
  return value.trim() !== "" ? true : null;
}

/* ------------------------------------------------------------------ */
/* Transport                                                           */
/* ------------------------------------------------------------------ */

/**
 * Per-request timeouts: without them one hung CoinGecko call stalls the
 * whole scan until the route's maxDuration kills it (observed live: a
 * cold scan took ~80s against a 60s route limit, 2026-12-12). Token
 * market-structure responses also get a short in-memory cache so repeat
 * scans of the same wallet skip the fan-out; wallet balances/PnL are
 * never cached, so book values are always fresh.
 */
const TOKEN_CACHE_TTL_MS = 60_000;
const responseCache = new Map<
  string,
  { expiresAt: number; promise: Promise<unknown> }
>();

/** Test hook: drop cached/in-flight CoinGecko responses. */
export function clearCoinGeckoCache(): void {
  responseCache.clear();
}

async function cgFetch(path: string, timeoutMs: number): Promise<unknown> {
  const apiKey = process.env.COINGECKO_API_KEY;
  if (!apiKey) throw new Error("COINGECKO_API_KEY is not set");
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { "x-cg-pro-api-key": apiKey, accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`CoinGecko ${path} failed with HTTP ${res.status}`);
  }
  return res.json();
}

function cgGet(
  path: string,
  opts: { timeoutMs: number; cacheTtlMs?: number },
): Promise<unknown> {
  const ttl = opts.cacheTtlMs ?? 0;
  if (ttl <= 0) return cgFetch(path, opts.timeoutMs);
  const hit = responseCache.get(path);
  if (hit && hit.expiresAt > Date.now()) return hit.promise;
  const promise = cgFetch(path, opts.timeoutMs);
  responseCache.set(path, { expiresAt: Date.now() + ttl, promise });
  // Never cache a failure (timeout/HTTP error): next scan retries live.
  promise.catch(() => {
    if (responseCache.get(path)?.promise === promise) {
      responseCache.delete(path);
    }
  });
  return promise;
}

/* ------------------------------------------------------------------ */
/* Parsers (shared by live and fixture payloads)                       */
/* ------------------------------------------------------------------ */

export function parseWalletBalances(raw: unknown): WalletBalance[] {
  const attrs = asRecord(asRecord(asRecord(raw).data).attributes);
  const balances = asArray(attrs.balances);
  return balances.map((entry) => {
    const b = asRecord(entry);
    // Live payload (verified 2026-12-12): network / address / name /
    // symbol / decimals / balance / value_usd. Fixtures use the
    // network_id / token_* spellings; accept both.
    return {
      networkId: str(b.network) ?? str(b.network_id) ?? "solana",
      tokenAddress: str(b.address) ?? str(b.token_address) ?? "",
      tokenName:
        str(b.name) ?? str(b.token_name) ?? str(b.symbol) ?? str(b.token_symbol) ?? "Unknown",
      tokenSymbol: str(b.symbol) ?? str(b.token_symbol) ?? "?",
      tokenDecimals: num(b.decimals) ?? num(b.token_decimals),
      balance: num(b.balance) ?? 0,
      valueUsd: num(b.value_usd) ?? num(b.balance_usd_value) ?? num(b.usd_value),
    };
  }).filter((b) => b.tokenAddress !== "");
}

export function parseWalletPnl(raw: unknown): WalletPnl | null {
  const attrs = asRecord(asRecord(asRecord(raw).data).attributes);
  if (Object.keys(attrs).length === 0) return null;
  // Live payload (verified 2026-12-12): total_realized_pnl_usd /
  // total_unrealized_pnl_usd, no combined total — sum the components.
  const realizedPnlUsd =
    num(attrs.total_realized_pnl_usd) ?? num(attrs.realized_pnl_usd);
  const unrealizedPnlUsd =
    num(attrs.total_unrealized_pnl_usd) ?? num(attrs.unrealized_pnl_usd);
  return {
    totalPnlUsd:
      num(attrs.total_pnl_usd) ??
      num(attrs.pnl_usd) ??
      sumNullable([realizedPnlUsd, unrealizedPnlUsd]),
    realizedPnlUsd,
    unrealizedPnlUsd,
  };
}

export function parseTokenPools(raw: unknown): TokenPool[] {
  return asArray(asRecord(raw).data).map((entry) => {
    const pool = asRecord(entry);
    const attrs = asRecord(pool.attributes);
    const dex = asRecord(asRecord(asRecord(pool.relationships).dex).data);
    const tx = asRecord(asRecord(attrs.transactions).h24);
    return {
      poolAddress: str(attrs.address) ?? "",
      name: str(attrs.name) ?? "Pool",
      dexId: str(dex.id),
      reserveUsd: num(attrs.reserve_in_usd) ?? 0,
      volume24hUsd: volumeH24(attrs.volume_usd) ?? 0,
      baseTokenPriceUsd: num(attrs.base_token_price_usd),
      marketCapUsd: num(attrs.market_cap_usd),
      fdvUsd: num(attrs.fdv_usd),
      buys24h: num(tx.buys),
      sells24h: num(tx.sells),
    };
  });
}

export function parseTokenInfo(raw: unknown): TokenInfo | null {
  const attrs = asRecord(asRecord(asRecord(raw).data).attributes);
  if (Object.keys(attrs).length === 0) return null;
  return {
    address: str(attrs.address) ?? "",
    name: str(attrs.name) ?? "Unknown",
    symbol: str(attrs.symbol) ?? "?",
    decimals: num(attrs.decimals),
    // price_usd / fdv_usd / total_reserve_in_usd are NOT guaranteed in the
    // live token-info payload. They degrade to null here, and callers must
    // not depend on them (scan.ts derives price from wallet balances).
    priceUsd: num(attrs.price_usd),
    fdvUsd: num(attrs.fdv_usd) ?? num(attrs.fdv),
    marketCapUsd: num(attrs.market_cap_usd),
    totalReserveUsd:
      num(attrs.total_reserve_in_usd) ?? num(attrs.total_reserve_usd),
    volume24hUsd: volumeH24(attrs.volume_usd),
    // Live values are "yes"/"no" strings; absent fields stay unknown.
    mintAuthorityActive:
      "mint_authority" in attrs ? authorityActive(attrs.mint_authority) : null,
    freezeAuthorityActive:
      "freeze_authority" in attrs
        ? authorityActive(attrs.freeze_authority)
        : null,
  };
}

export function parseTopHolders(raw: unknown): TopHolder[] {
  const data = asRecord(raw).data;
  // Live payload (verified 2026-12-12): data is a single object whose
  // attributes.holders[] carries rank/address/amount/percentage/value.
  // Fixtures use data[] with attributes per holder; accept both.
  const liveHolders = asArray(
    asRecord(asRecord(data).attributes).holders,
  );
  if (liveHolders.length > 0) {
    return liveHolders.map((entry) => {
      const h = asRecord(entry);
      return {
        address: str(h.address) ?? "",
        balance: num(h.amount) ?? num(h.balance),
        percentage: num(h.percentage),
        valueUsd: num(h.value) ?? num(h.value_usd),
      };
    });
  }
  return asArray(data).map((entry) => {
    const attrs = asRecord(asRecord(entry).attributes);
    return {
      address: str(attrs.address) ?? "",
      balance: num(attrs.balance) ?? num(attrs.amount),
      percentage: num(attrs.percentage),
      valueUsd: num(attrs.value_usd) ?? num(attrs.value),
    };
  });
}

export function parseTopTraders(raw: unknown): TopTrader[] {
  const data = asRecord(raw).data;
  // Live payload (verified 2026-12-12): data.attributes.traders[] with
  // realized/unrealized PnL, total_buy/sell_count and total_buy/sell_usd.
  // Fixtures use data[] with pnl_usd/volume_usd/buys/sells; accept both.
  const liveTraders = asArray(asRecord(asRecord(data).attributes).traders);
  if (liveTraders.length > 0) {
    return liveTraders.map((entry) => {
      const t = asRecord(entry);
      return {
        address: str(t.address) ?? "",
        pnlUsd: sumNullable([
          num(t.realized_pnl_usd),
          num(t.unrealized_pnl_usd),
        ]),
        volumeUsd: sumNullable([num(t.total_buy_usd), num(t.total_sell_usd)]),
        buys: num(t.total_buy_count),
        sells: num(t.total_sell_count),
      };
    });
  }
  return asArray(data).map((entry) => {
    const attrs = asRecord(asRecord(entry).attributes);
    return {
      address: str(attrs.address) ?? "",
      pnlUsd: num(attrs.pnl_usd),
      volumeUsd: num(attrs.volume_usd),
      buys: num(attrs.buys),
      sells: num(attrs.sells),
    };
  });
}

/* ------------------------------------------------------------------ */
/* Public wrappers                                                     */
/* ------------------------------------------------------------------ */

export async function getWalletBalances(address: string): Promise<WalletBalance[]> {
  if (isDemoMode()) return parseWalletBalances(fixtureWalletBalances);
  return parseWalletBalances(
    await cgGet(ENDPOINTS.walletBalances(address), { timeoutMs: 10_000 }),
  );
}

export async function getWalletPnl(address: string): Promise<WalletPnl | null> {
  if (isDemoMode()) return parseWalletPnl(fixtureWalletPnl);
  try {
    return parseWalletPnl(
      await cgGet(ENDPOINTS.walletPnl(address), { timeoutMs: 5_000 }),
    );
  } catch {
    return null; // PnL is context, not critical path.
  }
}

export async function getTokenPools(tokenAddress: string): Promise<TokenPool[]> {
  if (isDemoMode()) {
    return parseTokenPools(fixtureTokenPools[tokenAddress] ?? { data: [] });
  }
  try {
    return parseTokenPools(
      await cgGet(ENDPOINTS.tokenPools(tokenAddress), {
        timeoutMs: 8_000,
        cacheTtlMs: TOKEN_CACHE_TTL_MS,
      }),
    );
  } catch {
    // Degrade this one position (model reads it as no liquidity found)
    // instead of failing the whole scan on a single slow pool lookup.
    return [];
  }
}

export async function getTokenInfo(tokenAddress: string): Promise<TokenInfo | null> {
  if (isDemoMode()) {
    const raw = fixtureTokenInfo[tokenAddress];
    return raw ? parseTokenInfo(raw) : null;
  }
  try {
    return parseTokenInfo(
      await cgGet(ENDPOINTS.tokenInfo(tokenAddress), {
        timeoutMs: 5_000,
        cacheTtlMs: TOKEN_CACHE_TTL_MS,
      }),
    );
  } catch {
    return null;
  }
}

export async function getTopHolders(tokenAddress: string): Promise<TopHolder[]> {
  if (isDemoMode()) {
    return parseTopHolders(fixtureTopHolders[tokenAddress] ?? { data: [] });
  }
  try {
    return parseTopHolders(
      await cgGet(ENDPOINTS.topHolders(tokenAddress), {
        timeoutMs: 5_000,
        cacheTtlMs: TOKEN_CACHE_TTL_MS,
      }),
    );
  } catch {
    return [];
  }
}

export async function getTopTraders(tokenAddress: string): Promise<TopTrader[]> {
  if (isDemoMode()) {
    return parseTopTraders(fixtureTopTraders[tokenAddress] ?? { data: [] });
  }
  try {
    return parseTopTraders(
      await cgGet(ENDPOINTS.topTraders(tokenAddress), {
        timeoutMs: 5_000,
        cacheTtlMs: TOKEN_CACHE_TTL_MS,
      }),
    );
  } catch {
    return [];
  }
}

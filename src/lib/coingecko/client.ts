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
 * Native SOL mint (the system program address CoinGecko reports for the
 * chain's base asset). Native SOL has no pools/holders to check — it is
 * fully liquid by definition, so scans skip market-structure calls for it.
 * Note this is NOT wrapped SOL (So111...112), which is scanned normally.
 */
export const NATIVE_SOL_MINT = "11111111111111111111111111111111";

export function isNativeSolMint(tokenAddress: string): boolean {
  return tokenAddress === NATIVE_SOL_MINT;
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

/* ------------------------------------------------------------------ */
/* Transport                                                           */
/* ------------------------------------------------------------------ */

async function cgGet(path: string): Promise<unknown> {
  const apiKey = process.env.COINGECKO_API_KEY;
  if (!apiKey) throw new Error("COINGECKO_API_KEY is not set");
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { "x-cg-pro-api-key": apiKey, accept: "application/json" },
    // Market data changes constantly; never serve a stale scan.
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`CoinGecko ${path} failed with HTTP ${res.status}`);
  }
  return res.json();
}

/* ------------------------------------------------------------------ */
/* Parsers (shared by live and fixture payloads)                       */
/* ------------------------------------------------------------------ */

export function parseWalletBalances(raw: unknown): WalletBalance[] {
  const attrs = asRecord(asRecord(asRecord(raw).data).attributes);
  const balances = asArray(attrs.balances);
  return balances.map((entry) => {
    const b = asRecord(entry);
    return {
      networkId: str(b.network_id) ?? "solana",
      tokenAddress: str(b.token_address) ?? "",
      tokenName: str(b.token_name) ?? str(b.token_symbol) ?? "Unknown",
      tokenSymbol: str(b.token_symbol) ?? "?",
      tokenDecimals: num(b.token_decimals),
      balance: num(b.balance) ?? 0,
      // Fixtures use value_usd; the live API may use balance_usd_value.
      valueUsd: num(b.value_usd) ?? num(b.balance_usd_value) ?? num(b.usd_value),
    };
  }).filter((b) => b.tokenAddress !== "");
}

export function parseWalletPnl(raw: unknown): WalletPnl | null {
  const attrs = asRecord(asRecord(asRecord(raw).data).attributes);
  if (Object.keys(attrs).length === 0) return null;
  return {
    totalPnlUsd: num(attrs.total_pnl_usd) ?? num(attrs.pnl_usd),
    realizedPnlUsd: num(attrs.realized_pnl_usd),
    unrealizedPnlUsd: num(attrs.unrealized_pnl_usd),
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
  const authorityKnown = "mint_authority" in attrs || "freeze_authority" in attrs;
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
    mintAuthority: str(attrs.mint_authority),
    freezeAuthority: str(attrs.freeze_authority),
    authorityKnown,
  };
}

export function parseTopHolders(raw: unknown): TopHolder[] {
  return asArray(asRecord(raw).data).map((entry) => {
    const attrs = asRecord(asRecord(entry).attributes);
    return {
      address: str(attrs.address) ?? "",
      balance: num(attrs.balance),
      percentage: num(attrs.percentage),
      valueUsd: num(attrs.value_usd),
    };
  });
}

export function parseTopTraders(raw: unknown): TopTrader[] {
  return asArray(asRecord(raw).data).map((entry) => {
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
  return parseWalletBalances(await cgGet(ENDPOINTS.walletBalances(address)));
}

export async function getWalletPnl(address: string): Promise<WalletPnl | null> {
  if (isDemoMode()) return parseWalletPnl(fixtureWalletPnl);
  try {
    return parseWalletPnl(await cgGet(ENDPOINTS.walletPnl(address)));
  } catch {
    return null; // PnL is context, not critical path.
  }
}

export async function getTokenPools(tokenAddress: string): Promise<TokenPool[]> {
  if (isDemoMode()) {
    return parseTokenPools(fixtureTokenPools[tokenAddress] ?? { data: [] });
  }
  return parseTokenPools(await cgGet(ENDPOINTS.tokenPools(tokenAddress)));
}

export async function getTokenInfo(tokenAddress: string): Promise<TokenInfo | null> {
  if (isDemoMode()) {
    const raw = fixtureTokenInfo[tokenAddress];
    return raw ? parseTokenInfo(raw) : null;
  }
  try {
    return parseTokenInfo(await cgGet(ENDPOINTS.tokenInfo(tokenAddress)));
  } catch {
    return null;
  }
}

export async function getTopHolders(tokenAddress: string): Promise<TopHolder[]> {
  if (isDemoMode()) {
    return parseTopHolders(fixtureTopHolders[tokenAddress] ?? { data: [] });
  }
  try {
    return parseTopHolders(await cgGet(ENDPOINTS.topHolders(tokenAddress)));
  } catch {
    return [];
  }
}

export async function getTopTraders(tokenAddress: string): Promise<TopTrader[]> {
  if (isDemoMode()) {
    return parseTopTraders(fixtureTopTraders[tokenAddress] ?? { data: [] });
  }
  try {
    return parseTopTraders(await cgGet(ENDPOINTS.topTraders(tokenAddress)));
  } catch {
    return [];
  }
}

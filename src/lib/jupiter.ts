/**
 * Jupiter Swap API (lite tier, no API key) — quote + unsigned transaction
 * build for a full- or partial-position exit into SOL.
 *
 * Runs in the browser: Jupiter's lite API serves CORS headers, and keeping
 * the build client-side means ExitGuard's server never touches the
 * transaction at all. The returned transaction is UNSIGNED. It only moves
 * funds if the user reviews it and signs in Phantom.
 *
 * Verified live 2026-12-12: GET /quote on lite-api.jup.ag answers without
 * a key (full peanie exit from the test wallet quoted 3.185 SOL out,
 * priceImpactPct 0.00417). priceImpactPct is a fraction, not percent
 * units — 0.00417 means 0.417% impact (cross-checked against the quoted
 * out amount vs spot book value).
 */

export const JUPITER_BASE_URL = "https://lite-api.jup.ag/swap/v1";
export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const SOL_DECIMALS = 9;
/** 1% slippage tolerance on the prepared exit; shown to the user. */
export const EXIT_SLIPPAGE_BPS = 100;

export interface JupiterRouteStep {
  label: string;
  percent: number;
}

export interface JupiterQuote {
  inputMint: string;
  outputMint: string;
  /** Base units, as decimal strings (can exceed Number.MAX_SAFE_INTEGER). */
  inAmount: string;
  outAmount: string;
  /** Minimum out after slippage tolerance, base units. */
  otherAmountThreshold: string;
  /** Price impact as a fraction (0.00417 = 0.417%). */
  priceImpactFraction: number;
  route: JupiterRouteStep[];
  /** Verbatim quote payload, handed back to Jupiter's /swap build. */
  raw: Record<string, unknown>;
}

export interface UnsignedExitTransaction {
  /** Base64 serialized unsigned (versioned) transaction. */
  swapTransaction: string;
  lastValidBlockHeight: number | null;
}

/**
 * UI balance -> base units string, using the token decimals from the
 * CoinGecko balances payload. String math via toFixed avoids float
 * scaling errors on large balances (e.g. 7,500,667.892316 at 6 decimals
 * must become exactly "7500667892316"). Returns null when decimals are
 * unknown or the amount is not positive — the UI then disables exit
 * preparation instead of guessing an amount.
 */
export function toBaseUnits(
  balance: number,
  decimals: number | null,
): string | null {
  if (decimals === null || !Number.isInteger(decimals)) return null;
  if (decimals < 0 || decimals > 18) return null;
  if (!Number.isFinite(balance) || balance <= 0) return null;
  const fixed = balance.toFixed(decimals);
  const digits = fixed.replace(".", "").replace(/^0+(?=\d)/, "");
  if (!/^\d+$/.test(digits) || digits === "0") return null;
  return digits;
}

/** Base units string -> UI amount (display only; may lose precision). */
export function baseUnitsToUi(amount: string, decimals: number): number {
  const n = Number(amount);
  if (!Number.isFinite(n)) return 0;
  return n / 10 ** decimals;
}

/** Partial-exit size choices offered in the UI. */
export const EXIT_SIZE_FRACTIONS = [0.25, 0.5, 1] as const;
export type ExitSizeFraction = (typeof EXIT_SIZE_FRACTIONS)[number];

/**
 * Scale a base-units amount by an exit-size fraction with BigInt math
 * (amounts can exceed Number.MAX_SAFE_INTEGER). Rounds down — never
 * sells more than the chosen share. Returns null when the scaled amount
 * rounds to zero (position too small for that slice).
 */
export function scaleBaseUnits(
  amountBaseUnits: string,
  fraction: number,
): string | null {
  if (!/^\d+$/.test(amountBaseUnits)) return null;
  if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1) return null;
  const scaled =
    (BigInt(amountBaseUnits) * BigInt(Math.round(fraction * 10_000))) /
    10_000n;
  return scaled > 0n ? scaled.toString() : null;
}

/** Base units to sell for a partial exit of `fraction` of the position. */
export function partialExitAmount(
  balance: number,
  decimals: number | null,
  fraction: number,
): string | null {
  const full = toBaseUnits(balance, decimals);
  return full === null ? null : scaleBaseUnits(full, fraction);
}

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/** Defensive parse of a Jupiter quote payload; null when unusable. */
export function parseQuote(raw: unknown): JupiterQuote | null {
  const q = asRecord(raw);
  const inputMint = asString(q.inputMint);
  const outputMint = asString(q.outputMint);
  const inAmount = asString(q.inAmount);
  const outAmount = asString(q.outAmount);
  if (!inputMint || !outputMint || !inAmount || !outAmount) return null;
  if (!/^\d+$/.test(inAmount) || !/^\d+$/.test(outAmount)) return null;

  const routePlan = Array.isArray(q.routePlan) ? q.routePlan : [];
  const route: JupiterRouteStep[] = routePlan.map((step) => {
    const s = asRecord(step);
    const info = asRecord(s.swapInfo);
    return {
      label: asString(info.label) ?? "Unknown venue",
      percent: typeof s.percent === "number" ? s.percent : 0,
    };
  });

  const impact = Number(q.priceImpactPct);
  return {
    inputMint,
    outputMint,
    inAmount,
    outAmount,
    otherAmountThreshold: asString(q.otherAmountThreshold) ?? outAmount,
    priceImpactFraction: Number.isFinite(impact) ? impact : 0,
    route,
    raw: q,
  };
}

async function jupiterFetch(
  path: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${JUPITER_BASE_URL}${path}`, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const timedOut =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    throw new Error(
      timedOut
        ? "Jupiter did not respond in time. Check your connection and retry."
        : "Could not reach Jupiter. Check your connection and retry.",
    );
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const detail =
      asString(asRecord(body).error) ??
      asString(asRecord(body).message) ??
      `HTTP ${res.status}`;
    // The common long-tail case: Jupiter cannot route the token at all.
    // Say what that means instead of echoing a raw mint address — an
    // untradable position is exactly the exit risk ExitGuard flagged.
    if (/not tradable|no routes?|route not found|could not find/i.test(detail)) {
      throw new Error(
        "Jupiter has no route for this token — it is not tradable there. " +
          "That is exactly the exit risk ExitGuard flagged: the position " +
          "may only exit via its original pool, if at all.",
      );
    }
    throw new Error(`Jupiter request failed: ${detail}`);
  }
  return body;
}

/** Quote an exit (full or partial): inputMint -> SOL, exact-in. */
export async function fetchExitQuote(
  inputMint: string,
  amountBaseUnits: string,
  slippageBps: number = EXIT_SLIPPAGE_BPS,
): Promise<JupiterQuote> {
  const params = new URLSearchParams({
    inputMint,
    outputMint: SOL_MINT,
    amount: amountBaseUnits,
    slippageBps: String(slippageBps),
  });
  const body = await jupiterFetch(`/quote?${params}`, { method: "GET" }, 15_000);
  const quote = parseQuote(body);
  if (!quote) {
    throw new Error(
      "Jupiter returned no usable route for this token. It may have no SOL liquidity.",
    );
  }
  return quote;
}

/**
 * Build the unsigned swap transaction for `userPublicKey`. Building is
 * read-only: nothing is signed or sent. Only the user's explicit Phantom
 * approval can execute it.
 */
export async function buildUnsignedExitTransaction(
  quote: JupiterQuote,
  userPublicKey: string,
): Promise<UnsignedExitTransaction> {
  const body = await jupiterFetch(
    "/swap",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        quoteResponse: quote.raw,
        userPublicKey,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
      }),
    },
    25_000,
  );
  const record = asRecord(body);
  const swapTransaction = asString(record.swapTransaction);
  if (!swapTransaction) {
    throw new Error("Jupiter did not return a transaction to sign.");
  }
  return {
    swapTransaction,
    lastValidBlockHeight:
      typeof record.lastValidBlockHeight === "number"
        ? record.lastValidBlockHeight
        : null,
  };
}

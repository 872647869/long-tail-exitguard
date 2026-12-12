import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isStablecoinMint,
  NATIVE_SOL_MINT,
} from "../src/lib/coingecko/client";
import { DEMO_WALLET_ADDRESS, TOKEN } from "../src/lib/coingecko/fixtures";
import type { WalletBalance } from "../src/lib/coingecko/types";
import {
  createLimiter,
  derivedPriceUsd,
  scanWallet,
  selectScanPositions,
  summarizeTotals,
  type HoldingRow,
} from "../src/lib/scan";

function balance(
  tokenAddress: string,
  valueUsd: number | null,
  amount = 100,
): WalletBalance {
  return {
    networkId: "solana",
    tokenAddress,
    tokenName: tokenAddress,
    tokenSymbol: tokenAddress.slice(0, 4).toUpperCase(),
    tokenDecimals: 6,
    balance: amount,
    valueUsd,
  };
}

describe("scan position selection", () => {
  it("caps priced positions at the top N by book value, keeps unpriced + native SOL", () => {
    const balances: WalletBalance[] = [
      balance(NATIVE_SOL_MINT, 10), // tiny native SOL still scanned (free)
      ...Array.from({ length: 50 }, (_, i) =>
        balance(`token${i}`, 1000 - i), // token0 largest
      ),
      balance("unpriced1", null),
      balance("unpriced2", null),
    ];
    const { toScan, skipped } = selectScanPositions(balances, 15);
    assert.equal(toScan.length, 1 + 15 + 2);
    assert.equal(skipped.length, 35);
    assert.ok(toScan.some((b) => b.tokenAddress === NATIVE_SOL_MINT));
    assert.ok(toScan.some((b) => b.tokenAddress === "token0"));
    assert.ok(toScan.some((b) => b.tokenAddress === "token14"));
    assert.ok(!toScan.some((b) => b.tokenAddress === "token15"));
    assert.ok(toScan.some((b) => b.tokenAddress === "unpriced1"));
    // Worst-case live calls: 17 scanned non-native positions x 4 endpoints.
    assert.ok((toScan.length - 1) * 4 <= 68);
  });

  it("caps unpriced positions so a dust-heavy wallet cannot explode call count", () => {
    // A real wallet checked 2026-12-12 returned 21 unpriced of 50.
    const balances: WalletBalance[] = [
      ...Array.from({ length: 29 }, (_, i) => balance(`priced${i}`, 100 - i)),
      ...Array.from({ length: 21 }, (_, i) => balance(`dust${i}`, null)),
    ];
    const { toScan, skipped } = selectScanPositions(balances);
    assert.equal(toScan.length, 15 + 10);
    assert.equal(skipped.length, 14 + 11);
    assert.ok(toScan.some((b) => b.tokenAddress === "dust9"));
    assert.ok(!toScan.some((b) => b.tokenAddress === "dust10"));
    assert.ok(skipped.some((b) => b.tokenAddress === "dust20"));
    // Hard ceiling: 25 non-native positions x 4 endpoints = 100 calls.
    assert.ok(toScan.length * 4 <= 100);
  });

  it("always scans canonical stablecoins without consuming the priced limit", () => {
    const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
    // Lookalike: same symbol, different mint — must NOT be exempt.
    const lookalike = balance("FakeUsdcMint1111111111111111111111111111", 5);
    lookalike.tokenSymbol = "USDC";
    const balances: WalletBalance[] = [
      balance(USDC, 3), // tiny stablecoin still scanned (free)
      balance(USDT, 2),
      lookalike,
      ...Array.from({ length: 20 }, (_, i) => balance(`token${i}`, 1000 - i)),
    ];
    const { toScan, skipped } = selectScanPositions(balances, 15);
    assert.ok(isStablecoinMint(USDC) && isStablecoinMint(USDT));
    assert.ok(!isStablecoinMint(lookalike.tokenAddress));
    assert.ok(toScan.some((b) => b.tokenAddress === USDC));
    assert.ok(toScan.some((b) => b.tokenAddress === USDT));
    // Priced limit still applies to the rest: lookalike is smallest, skipped.
    assert.equal(toScan.length, 2 + 15);
    assert.ok(skipped.some((b) => b.tokenAddress === lookalike.tokenAddress));
  });

  it("scans everything when under the limit", () => {
    const { toScan, skipped } = selectScanPositions(
      [balance("a", 5), balance("b", null)],
      15,
    );
    assert.equal(toScan.length, 2);
    assert.equal(skipped.length, 0);
  });
});

describe("concurrency limiter", () => {
  it("never runs more than the cap at once and preserves results", async () => {
    const limit = createLimiter(5);
    let inFlight = 0;
    let peak = 0;
    const results = await Promise.all(
      Array.from({ length: 23 }, (_, i) =>
        limit(async () => {
          inFlight++;
          peak = Math.max(peak, inFlight);
          await new Promise((r) => setTimeout(r, 5));
          inFlight--;
          return i;
        }),
      ),
    );
    assert.equal(peak, 5);
    assert.deepEqual(results, Array.from({ length: 23 }, (_, i) => i));
  });
});

describe("derived price", () => {
  it("derives price from balances, null when unpriced or zero balance", () => {
    assert.equal(derivedPriceUsd(balance("x", 3570, 850_000)), 0.0042);
    assert.equal(derivedPriceUsd(balance("x", null, 100)), null);
    assert.equal(derivedPriceUsd(balance("x", 100, 0)), null);
  });
});

describe("scanWallet (demo fixtures)", () => {
  it("treats native SOL as fully liquid and derives MOONCAT price from balances", async () => {
    delete process.env.COINGECKO_API_KEY;
    const result = await scanWallet(
      DEMO_WALLET_ADDRESS,
      "Alert me if realizable value drops below 70% of book value",
      70,
    );
    assert.equal(result.demoMode, true);
    assert.equal(result.holdings.length, 5);
    assert.equal(result.totals.scannedCount, 5);
    assert.equal(result.totals.skippedCount, 0);

    const native = result.holdings.find(
      (h) => h.tokenAddress === TOKEN.nativeSol,
    );
    assert.ok(native);
    assert.equal(native.estimate.realizableUsd, 531);
    assert.equal(native.estimate.exitDiscountPct, 0);
    assert.ok(native.estimate.badges.includes("Native SOL"));
    assert.equal(native.alert, false);
    assert.equal(native.priceUsd, 212.4);

    // MOONCAT token info has no price_usd in the fixture; price must come
    // from balances (3570 / 850000).
    const mooncat = result.holdings.find(
      (h) => h.tokenAddress === TOKEN.mooncat,
    );
    assert.equal(mooncat?.priceUsd, 0.0042);

    // Unpriced positions skip market-structure calls but still alert.
    const dust = result.holdings.find(
      (h) => h.tokenAddress === TOKEN.dustpepe,
    );
    assert.equal(dust?.estimate.priced, false);
    assert.equal(dust?.alert, true);
    assert.equal(result.totals.unpricedCount, 1);

    // Totals include native SOL at book value.
    assert.equal(result.totals.bookValueUsd, 11376);
    assert.equal(result.totals.scannedBookValueUsd, 11376);
    assert.equal(result.totals.unscannedBookValueUsd, 0);
    assert.ok(result.totals.realizableUsd > 7000);
    assert.ok(result.totals.realizableUsd < result.totals.bookValueUsd);
  });
});

describe("summarizeTotals", () => {
  it("keeps book and realizable totals on the same scanned coverage", () => {
    const row = (
      bookValueUsd: number | null,
      realizableUsd: number | null,
      alert = false,
    ): HoldingRow =>
      ({
        alert,
        estimate: {
          priced: bookValueUsd !== null,
          bookValueUsd,
          realizableUsd,
        },
      }) as HoldingRow;
    // Scanned: $1,000 book -> $600 realizable. Unscanned tail: $400 book,
    // no realizable estimate. Unpriced: neither.
    const totals = summarizeTotals(
      [row(1000, 600, true), row(400, null), row(null, null, true)],
      400,
      2,
      1,
    );
    assert.equal(totals.bookValueUsd, 1400);
    assert.equal(totals.scannedBookValueUsd, 1000);
    assert.equal(totals.unscannedBookValueUsd, 400);
    assert.equal(totals.realizableUsd, 600);
    assert.equal(totals.alertCount, 2);
    assert.equal(totals.unpricedCount, 1);
  });
});

describe("dust floor grouping", () => {
  it("default $10 floor keeps the demo story: FROGGY + DUSTPEPE alert, no dust", async () => {
    delete process.env.COINGECKO_API_KEY;
    const result = await scanWallet(
      DEMO_WALLET_ADDRESS,
      "Alert me if realizable value drops below 70% of book value",
      70,
    );
    assert.deepEqual(
      result.alerts.map((a) => a.symbol).sort(),
      ["DUSTPEPE", "FROGGY"],
    );
    assert.equal(result.dust.count, 0);
    assert.equal(result.policy.dustFloorUsd, 10);
  });

  it("a high floor groups breaching positions as dust instead of alerting", async () => {
    delete process.env.COINGECKO_API_KEY;
    const result = await scanWallet(
      DEMO_WALLET_ADDRESS,
      "Alert me if realizable value drops below 70% of book value",
      70,
      5000,
    );
    // FROGGY (book $4,620) is under the floor: grouped, not alerting.
    // DUSTPEPE is unpriced (book unknown) and still alerts.
    assert.deepEqual(
      result.alerts.map((a) => a.symbol),
      ["DUSTPEPE"],
    );
    assert.ok(result.dust.symbols.includes("FROGGY"));
    assert.ok(result.dust.bookValueUsd >= 4620);
    const froggy = result.holdings.find((h) => h.symbol === "FROGGY");
    assert.equal(froggy?.dust, true);
    assert.equal(froggy?.alert, false);
    assert.equal(result.totals.alertCount, 1);
    assert.ok(
      result.decisions.some((d) => d.message.startsWith("Dust below floor:")),
    );
  });

  it("policy-sentence floor clause overrides the structured input", async () => {
    delete process.env.COINGECKO_API_KEY;
    const result = await scanWallet(
      DEMO_WALLET_ADDRESS,
      "Alert me if realizable value drops below 70% of book value, ignore under $5000",
      70,
      10,
    );
    assert.equal(result.policy.dustFloorUsd, 5000);
    assert.ok(result.dust.symbols.includes("FROGGY"));
  });
});

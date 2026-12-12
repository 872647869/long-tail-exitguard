import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SOL_MINT,
  baseUnitsToUi,
  parseQuote,
  partialExitAmount,
  scaleBaseUnits,
  toBaseUnits,
} from "../src/lib/jupiter";
import { base58Encode } from "../src/lib/phantom";
import { collectAlerts, scanWallet } from "../src/lib/scan";
import { DEMO_WALLET_ADDRESS } from "../src/lib/coingecko/fixtures";

describe("toBaseUnits", () => {
  it("scales by token decimals exactly, no float drift", () => {
    // Real position verified 2026-12-12: 7,500,667.892316 peanie, 6 dp.
    assert.equal(toBaseUnits(7500667.892316, 6), "7500667892316");
    assert.equal(toBaseUnits(580000, 6), "580000000000");
    assert.equal(toBaseUnits(0.037390543, 9), "37390543");
    assert.equal(toBaseUnits(1.5, 0), "2"); // rounds at 0 dp
    assert.equal(toBaseUnits(0.000001, 6), "1");
  });

  it("refuses to guess when decimals are unknown or amount invalid", () => {
    assert.equal(toBaseUnits(100, null), null);
    assert.equal(toBaseUnits(0, 6), null);
    assert.equal(toBaseUnits(-5, 6), null);
    assert.equal(toBaseUnits(Number.NaN, 6), null);
    assert.equal(toBaseUnits(100, 19), null);
    assert.equal(toBaseUnits(0.0000001, 6), null); // rounds to zero
  });
});

describe("parseQuote", () => {
  // Shape recorded from lite-api.jup.ag 2026-12-12 (peanie -> SOL).
  const live = {
    inputMint: "dekNoN3D8mXa4JHLwTbVXz8aPAyJUkk443UjcSpJKi4",
    inAmount: "7500667892316",
    outputMint: SOL_MINT,
    outAmount: "3185346896",
    otherAmountThreshold: "3153493427",
    swapMode: "ExactIn",
    slippageBps: 100,
    priceImpactPct: "0.004171901739564913694011237",
    routePlan: [
      {
        swapInfo: { label: "Raydium" },
        percent: 100,
      },
    ],
  };

  it("parses a live-shaped quote; impact stays a fraction", () => {
    const quote = parseQuote(live);
    assert.ok(quote);
    assert.equal(quote.outAmount, "3185346896");
    assert.equal(quote.otherAmountThreshold, "3153493427");
    assert.ok(Math.abs(quote.priceImpactFraction - 0.0041719) < 1e-6);
    assert.deepEqual(quote.route, [{ label: "Raydium", percent: 100 }]);
    // 3.185 SOL expected out.
    assert.ok(Math.abs(baseUnitsToUi(quote.outAmount, 9) - 3.185346896) < 1e-9);
  });

  it("rejects malformed payloads instead of fabricating a quote", () => {
    assert.equal(parseQuote(null), null);
    assert.equal(parseQuote({ error: "No routes found" }), null);
    assert.equal(parseQuote({ ...live, outAmount: "1.5" }), null);
    assert.equal(parseQuote({ ...live, inAmount: "" }), null);
  });

  it("degrades missing route/impact fields gracefully", () => {
    const quote = parseQuote({
      inputMint: live.inputMint,
      outputMint: SOL_MINT,
      inAmount: "1000",
      outAmount: "42",
    });
    assert.ok(quote);
    assert.equal(quote.otherAmountThreshold, "42");
    assert.equal(quote.priceImpactFraction, 0);
    assert.deepEqual(quote.route, []);
  });
});

describe("base58Encode", () => {
  it("matches known vectors (Phantom request message encoding)", () => {
    assert.equal(
      base58Encode(new TextEncoder().encode("hello world")),
      "StV1DL6CwTryKyV",
    );
    assert.equal(base58Encode(new Uint8Array([0, 0, 1])), "112");
    assert.equal(base58Encode(new Uint8Array([])), "");
  });
});

describe("strategy alerts", () => {
  it("collects breaching positions from a demo scan, with decimals for exits", async () => {
    delete process.env.COINGECKO_API_KEY;
    const result = await scanWallet(
      DEMO_WALLET_ADDRESS,
      "Alert me if realizable value drops below 70% of book value",
      70,
    );
    assert.equal(result.alerts.length, result.totals.alertCount);
    assert.ok(result.alerts.length >= 2); // FROGGY + unpriced DUSTPEPE
    const symbols = result.alerts.map((a) => a.symbol);
    assert.ok(symbols.includes("FROGGY"));
    assert.ok(symbols.includes("DUSTPEPE"));
    assert.ok(!symbols.includes("SOL"));
    for (const alert of result.alerts) {
      assert.ok(alert.message.includes(alert.symbol));
    }
    // Decision log carries an explicit policy-alert entry.
    assert.ok(
      result.decisions.some(
        (d) => d.kind === "alert" && d.message.startsWith("Policy alert:"),
      ),
    );
    // Holdings carry decimals so exits can be sized.
    for (const h of result.holdings) {
      assert.equal(typeof h.decimals, "number");
    }
    // collectAlerts is a pure projection of alert rows.
    assert.deepEqual(
      collectAlerts(result.holdings).map((a) => a.symbol),
      symbols,
    );
  });

  it("a permissive policy produces no priced alerts", async () => {
    delete process.env.COINGECKO_API_KEY;
    const result = await scanWallet(
      DEMO_WALLET_ADDRESS,
      "Alert me if realizable value drops below 1% of book value",
      1,
    );
    // Only the unpriced position still alerts (exit value unverifiable).
    assert.deepEqual(
      result.alerts.map((a) => a.symbol),
      ["DUSTPEPE"],
    );
  });
});

describe("partial-exit sizing", () => {
  it("scales base units exactly with BigInt math, rounding down", () => {
    // Real position: 7,500,667.892316 peanie at 6 dp.
    const full = "7500667892316";
    assert.equal(scaleBaseUnits(full, 1), full);
    assert.equal(scaleBaseUnits(full, 0.5), "3750333946158");
    assert.equal(scaleBaseUnits(full, 0.25), "1875166973079");
    // Odd amounts round down, never sell more than the chosen share.
    assert.equal(scaleBaseUnits("101", 0.5), "50");
    assert.equal(scaleBaseUnits("7", 0.25), "1");
  });

  it("refuses slices that round to zero or invalid fractions", () => {
    assert.equal(scaleBaseUnits("3", 0.25), null);
    assert.equal(scaleBaseUnits("1000", 0), null);
    assert.equal(scaleBaseUnits("1000", 1.5), null);
    assert.equal(scaleBaseUnits("1.5", 0.5), null);
    assert.equal(scaleBaseUnits("", 0.5), null);
  });

  it("partialExitAmount composes balance scaling and slicing", () => {
    assert.equal(partialExitAmount(7500667.892316, 6, 0.25), "1875166973079");
    assert.equal(partialExitAmount(7500667.892316, 6, 1), "7500667892316");
    assert.equal(partialExitAmount(100, null, 0.5), null);
    assert.equal(partialExitAmount(0.000003, 6, 0.25), null); // 3 base units
  });
});

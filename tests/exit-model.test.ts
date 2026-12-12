import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  constantProductProceeds,
  estimateExit,
  estimateNativeSol,
  estimateStablecoin,
  stagedSellProceeds,
  whaleNetSellRatio,
  type ExitModelInput,
} from "../src/lib/exit-model";

const healthy: ExitModelInput = {
  bookValueUsd: 2655,
  pools: [
    { reserveUsd: 48_200_000, volume24hUsd: 9_400_000 },
    { reserveUsd: 21_500_000, volume24hUsd: 3_900_000 },
  ],
  topHolderPercentages: [2.1, 1.4, 1.1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.5, 0.4],
  mintAuthorityActive: false,
  freezeAuthorityActive: false,
  whaleNetSellRatio: 0.01,
};

const illiquid: ExitModelInput = {
  bookValueUsd: 4620,
  pools: [{ reserveUsd: 7840, volume24hUsd: 612 }],
  topHolderPercentages: [28.5, 16.2, 9.4, 5.8, 3.9, 2.7, 1.9, 1.4, 1.1, 0.9],
  mintAuthorityActive: true,
  freezeAuthorityActive: false,
  whaleNetSellRatio: 0.66,
};

describe("constantProductProceeds", () => {
  it("returns Q*V/(Q+V)", () => {
    assert.equal(constantProductProceeds(100, 100), 50);
    assert.ok(Math.abs(constantProductProceeds(4620, 3920) - 2120.6) < 1);
  });
  it("handles zero inputs", () => {
    assert.equal(constantProductProceeds(0, 100), 0);
    assert.equal(constantProductProceeds(100, 0), 0);
  });
  it("never exceeds the position or the quote reserve", () => {
    const p = constantProductProceeds(1_000_000, 5_000);
    assert.ok(p < 5_000 && p > 0);
  });
});

describe("stagedSellProceeds", () => {
  it("splitting across pools beats dumping into the deepest pool alone", () => {
    const pools = [
      { reserveUsd: 96_400, volume24hUsd: 18_520 },
      { reserveUsd: 31_200, volume24hUsd: 4_180 },
    ];
    const staged = stagedSellProceeds(3570, pools);
    const single = constantProductProceeds(3570, 96_400 / 2);
    assert.ok(staged > single, `${staged} should exceed ${single}`);
    assert.ok(staged < 3570);
  });
  it("returns 0 with no usable pools", () => {
    assert.equal(stagedSellProceeds(100, []), 0);
    assert.equal(stagedSellProceeds(100, [{ reserveUsd: 0, volume24hUsd: 0 }]), 0);
  });
});

describe("whaleNetSellRatio", () => {
  it("is positive when top traders net sell", () => {
    const r = whaleNetSellRatio([
      { buys: 12, sells: 58 },
      { buys: 9, sells: 44 },
    ]);
    assert.ok(r !== null && r > 0.6);
  });
  it("is null with no trade data", () => {
    assert.equal(whaleNetSellRatio([]), null);
    assert.equal(whaleNetSellRatio([{ buys: null, sells: null }]), null);
  });
});

describe("estimateExit", () => {
  it("healthy liquid position exits near book value", () => {
    const est = estimateExit(healthy);
    assert.equal(est.priced, true);
    assert.ok(est.exitDiscountPct !== null && est.exitDiscountPct < 2);
    assert.ok(est.badges.includes("Liquid"));
    assert.ok((est.realizableUsd ?? 0) > 2600);
  });

  it("illiquid position with active mint authority is heavily discounted", () => {
    const est = estimateExit(illiquid);
    assert.ok(est.exitDiscountPct !== null && est.exitDiscountPct > 60);
    assert.ok(est.badges.includes("Illiquid"));
    assert.ok(est.badges.includes("Mint authority active"));
    assert.ok(est.badges.includes("Concentrated holders"));
    assert.ok(est.badges.includes("Whale selling"));
    // Realizable well below a 70%-of-book policy line.
    assert.ok((est.realizableUsd ?? Infinity) < 0.7 * 4620);
    assert.ok(est.reason.length > 0);
  });

  it("range brackets the point estimate", () => {
    const est = estimateExit(illiquid);
    assert.ok((est.realizableLowUsd ?? 0) <= (est.realizableUsd ?? 0));
    assert.ok((est.realizableUsd ?? 0) <= (est.realizableHighUsd ?? 0));
  });

  it("unpriced position reports unknown realizable value", () => {
    const est = estimateExit({ ...illiquid, bookValueUsd: null });
    assert.equal(est.priced, false);
    assert.equal(est.realizableUsd, null);
    assert.equal(est.exitDiscountPct, null);
    assert.ok(est.badges.includes("Unpriced"));
  });

  it("priced position with no pools is treated as unsellable", () => {
    const est = estimateExit({ ...healthy, pools: [] });
    assert.equal(est.realizableUsd, 0);
    assert.equal(est.exitDiscountPct, 100);
    assert.ok(est.badges.includes("No liquidity"));
  });

  it("unknown authority adds a small penalty and a badge", () => {
    const known = estimateExit({ ...healthy, bookValueUsd: 50_000 });
    const unknown = estimateExit({
      ...healthy,
      bookValueUsd: 50_000,
      mintAuthorityActive: null,
      freezeAuthorityActive: null,
    });
    assert.ok((unknown.realizableUsd ?? 0) < (known.realizableUsd ?? 0));
    assert.ok(unknown.badges.includes("Authority unknown"));
  });

  it("penalties are capped", () => {
    const est = estimateExit({
      bookValueUsd: 100_000,
      pools: [{ reserveUsd: 1_000, volume24hUsd: 1 }],
      topHolderPercentages: [95],
      mintAuthorityActive: true,
      freezeAuthorityActive: true,
      whaleNetSellRatio: 1,
    });
    const total = est.penalties.reduce((s, p) => s + p.fraction, 0);
    assert.ok(total > 0.6); // raw components exceed the cap...
    // ...but realizable still respects the 60% cap on top of impact.
    const impactOnly = stagedSellProceeds(100_000, [
      { reserveUsd: 1_000, volume24hUsd: 1 },
    ]);
    assert.ok(Math.abs((est.realizableUsd ?? 0) - impactOnly * 0.4) < 0.01);
  });

  it("is deterministic", () => {
    assert.deepEqual(estimateExit(illiquid), estimateExit(illiquid));
  });
});

describe("cash-like estimates (native SOL, stablecoins)", () => {
  it("prices canonical stablecoins at book value with no penalties", () => {
    const est = estimateStablecoin(50.96, "USDC");
    assert.equal(est.priced, true);
    assert.equal(est.realizableUsd, 50.96);
    assert.equal(est.exitDiscountPct, 0);
    assert.deepEqual(est.penalties, []);
    assert.ok(est.badges.includes("Stablecoin"));
    assert.ok(est.badges.includes("Liquid"));
  });

  it("keeps native SOL at book value", () => {
    const est = estimateNativeSol(128.96);
    assert.equal(est.realizableUsd, 128.96);
    assert.equal(est.exitDiscountPct, 0);
    assert.ok(est.badges.includes("Native SOL"));
  });

  it("degrades to unpriced when CoinGecko gives no USD value", () => {
    const est = estimateStablecoin(null, "USDT");
    assert.equal(est.priced, false);
    assert.equal(est.realizableUsd, null);
    assert.ok(est.badges.includes("Unpriced"));
  });
});

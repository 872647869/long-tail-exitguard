import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { estimateExit } from "../src/lib/exit-model";
import { evaluatePolicy, parsePolicy } from "../src/lib/policy";

describe("parsePolicy", () => {
  it("parses '% of book value' sentences", () => {
    const p = parsePolicy(
      "Alert me if realizable value drops below 70% of book value",
      50,
    );
    assert.equal(p.kind, "realizable_below_pct_of_book");
    assert.equal(p.threshold, 70);
    assert.equal(p.source, "text");
  });

  it("parses exit-discount sentences", () => {
    const p = parsePolicy("Warn me when the exit discount is over 30%", 70);
    assert.equal(p.kind, "exit_discount_above_pct");
    assert.equal(p.threshold, 30);
  });

  it("parses USD floor sentences", () => {
    const p = parsePolicy("Alert if realizable value falls under $1,500", 70);
    assert.equal(p.kind, "realizable_below_usd");
    assert.equal(p.threshold, 1500);
  });

  it("falls back to the structured threshold", () => {
    const p = parsePolicy("keep me safe please", 65);
    assert.equal(p.kind, "realizable_below_pct_of_book");
    assert.equal(p.threshold, 65);
    assert.equal(p.source, "structured");
  });
});

describe("evaluatePolicy", () => {
  const illiquid = estimateExit({
    bookValueUsd: 4620,
    pools: [{ reserveUsd: 7840, volume24hUsd: 612 }],
    topHolderPercentages: [28.5, 16.2, 9.4, 5.8, 3.9, 2.7, 1.9, 1.4, 1.1, 0.9],
    mintAuthorityActive: true,
    freezeAuthorityActive: false,
    whaleNetSellRatio: 0.66,
  });
  const healthy = estimateExit({
    bookValueUsd: 2655,
    pools: [{ reserveUsd: 48_200_000, volume24hUsd: 9_400_000 }],
    topHolderPercentages: [2.1, 1.4, 1.1],
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
    whaleNetSellRatio: 0,
  });

  it("alerts when realizable falls below the policy line", () => {
    const policy = parsePolicy("below 70% of book value", 70);
    assert.equal(evaluatePolicy("FROGGY", illiquid, policy).alert, true);
    assert.equal(evaluatePolicy("SOL", healthy, policy).alert, false);
  });

  it("alerts on unverifiable (unpriced) positions", () => {
    const unpriced = estimateExit({
      bookValueUsd: null,
      pools: [],
      topHolderPercentages: [41],
      mintAuthorityActive: null,
      freezeAuthorityActive: null,
      whaleNetSellRatio: null,
    });
    const policy = parsePolicy("below 70% of book value", 70);
    assert.equal(evaluatePolicy("DUSTPEPE", unpriced, policy).alert, true);
  });
});

describe("materiality floor (dust)", () => {
  it("defaults to $10 and parses 'ignore under $X' clauses", () => {
    assert.equal(parsePolicy("below 70% of book value", 70).dustFloorUsd, 10);
    const p = parsePolicy(
      "Alert me if realizable value drops below 70% of book value, ignore under $25",
      70,
    );
    assert.equal(p.kind, "realizable_below_pct_of_book");
    assert.equal(p.threshold, 70);
    assert.equal(p.dustFloorUsd, 25);
  });

  it("floor clause does not hijack the USD policy pattern", () => {
    const p = parsePolicy(
      "Alert if realizable value falls under $500, ignore dust below $10",
      70,
    );
    assert.equal(p.kind, "realizable_below_usd");
    assert.equal(p.threshold, 500);
    assert.equal(p.dustFloorUsd, 10);
  });

  it("structured floor input applies when the sentence has no clause", () => {
    assert.equal(parsePolicy("below 70% of book value", 70, 3).dustFloorUsd, 3);
    assert.equal(parsePolicy("below 70% of book value", 70, 0).dustFloorUsd, 0);
  });

  const dustEstimate = estimateExit({
    bookValueUsd: 2.5,
    pools: [{ reserveUsd: 900, volume24hUsd: 40 }],
    topHolderPercentages: [55, 20, 10],
    mintAuthorityActive: true,
    freezeAuthorityActive: true,
    whaleNetSellRatio: 0.9,
  });

  it("sub-floor positions never alert, however illiquid", () => {
    const policy = parsePolicy("below 70% of book value", 70);
    const verdict = evaluatePolicy("DUST", dustEstimate, policy);
    assert.equal(verdict.alert, false);
    assert.equal(verdict.dust, true);
    assert.match(verdict.message, /materiality floor/);
  });

  it("floor of $0 re-enables dust alerts; above-floor still alerts", () => {
    const noFloor = parsePolicy("below 70% of book value", 70, 0);
    assert.equal(evaluatePolicy("DUST", dustEstimate, noFloor).alert, true);
    const policy = parsePolicy("below 70% of book value", 70);
    const illiquid = estimateExit({
      bookValueUsd: 4620,
      pools: [{ reserveUsd: 7840, volume24hUsd: 612 }],
      topHolderPercentages: [28.5, 16.2, 9.4],
      mintAuthorityActive: true,
      freezeAuthorityActive: false,
      whaleNetSellRatio: 0.66,
    });
    const verdict = evaluatePolicy("FROGGY", illiquid, policy);
    assert.equal(verdict.alert, true);
    assert.equal(verdict.dust, false);
  });

  it("unpriced positions still alert (book value unknown, floor cannot apply)", () => {
    const unpriced = estimateExit({
      bookValueUsd: null,
      pools: [],
      topHolderPercentages: [],
      mintAuthorityActive: null,
      freezeAuthorityActive: null,
      whaleNetSellRatio: null,
    });
    const policy = parsePolicy("below 70% of book value", 70);
    const verdict = evaluatePolicy("DUSTPEPE", unpriced, policy);
    assert.equal(verdict.alert, true);
    assert.equal(verdict.dust, false);
  });
});

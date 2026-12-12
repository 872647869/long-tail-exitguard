import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getTokenInfo,
  getTokenPools,
  getTopHolders,
  getWalletBalances,
  isDemoMode,
  parseTokenPools,
  parseWalletBalances,
} from "../src/lib/coingecko/client";
import { DEMO_WALLET_ADDRESS, TOKEN } from "../src/lib/coingecko/fixtures";

describe("CoinGecko client (demo/fixture mode)", () => {
  it("runs in demo mode without an API key", () => {
    delete process.env.COINGECKO_API_KEY;
    assert.equal(isDemoMode(), true);
  });

  it("serves the fixture wallet with an unpriced position", async () => {
    const balances = await getWalletBalances(DEMO_WALLET_ADDRESS);
    assert.equal(balances.length, 4);
    const dust = balances.find((b) => b.tokenSymbol === "DUSTPEPE");
    assert.ok(dust);
    assert.equal(dust.valueUsd, null);
    const froggy = balances.find((b) => b.tokenSymbol === "FROGGY");
    assert.equal(froggy?.valueUsd, 4620);
  });

  it("serves fixture pools and token info", async () => {
    const pools = await getTokenPools(TOKEN.froggy);
    assert.equal(pools.length, 1);
    assert.equal(pools[0].reserveUsd, 7840);
    const info = await getTokenInfo(TOKEN.froggy);
    assert.ok(info?.mintAuthority);
    assert.equal(info?.authorityKnown, true);
    const dustInfo = await getTokenInfo(TOKEN.dustpepe);
    assert.equal(dustInfo?.authorityKnown, false);
    assert.equal(dustInfo?.priceUsd, null);
  });

  it("serves fixture top holders", async () => {
    const holders = await getTopHolders(TOKEN.froggy);
    assert.equal(holders.length, 10);
    assert.equal(holders[0].percentage, 28.5);
  });
});

describe("defensive parsing", () => {
  it("survives empty and malformed payloads", () => {
    assert.deepEqual(parseWalletBalances(null), []);
    assert.deepEqual(parseWalletBalances({}), []);
    assert.deepEqual(parseWalletBalances({ data: { attributes: {} } }), []);
    assert.deepEqual(parseTokenPools("nope"), []);
    assert.deepEqual(parseTokenPools({ data: [{ attributes: {} }] }).length, 1);
  });

  it("accepts balance_usd_value as a fallback field", () => {
    const parsed = parseWalletBalances({
      data: {
        attributes: {
          balances: [
            {
              token_address: "abc",
              token_symbol: "ABC",
              balance: "10",
              balance_usd_value: "25.5",
            },
          ],
        },
      },
    });
    assert.equal(parsed[0].valueUsd, 25.5);
  });
});

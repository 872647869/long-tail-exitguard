import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ENDPOINTS,
  getTokenInfo,
  getTokenPools,
  getTopHolders,
  getWalletBalances,
  isDemoMode,
  isNativeSolMint,
  parseTokenInfo,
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
    assert.equal(balances.length, 5);
    const native = balances.find((b) => isNativeSolMint(b.tokenAddress));
    assert.ok(native);
    assert.equal(native.valueUsd, 531);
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
    // MOONCAT fixture omits price/fdv/reserve, as the live payload may.
    const moonInfo = await getTokenInfo(TOKEN.mooncat);
    assert.equal(moonInfo?.priceUsd, null);
    assert.equal(moonInfo?.fdvUsd, null);
    assert.equal(moonInfo?.totalReserveUsd, null);
    assert.equal(moonInfo?.authorityKnown, true);
  });

  it("scopes wallet PnL to Solana", () => {
    assert.match(ENDPOINTS.walletPnl("abc"), /\/pnl\?networks=solana$/);
  });

  it("recognizes only the native SOL mint", () => {
    assert.equal(isNativeSolMint(TOKEN.nativeSol), true);
    assert.equal(isNativeSolMint(TOKEN.sol), false); // wrapped SOL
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

  it("token info without price/fdv/reserve degrades to nulls", () => {
    const parsed = parseTokenInfo({
      data: {
        attributes: {
          address: "abc",
          name: "ABC",
          symbol: "ABC",
          mint_authority: null,
          freeze_authority: null,
        },
      },
    });
    assert.equal(parsed?.priceUsd, null);
    assert.equal(parsed?.fdvUsd, null);
    assert.equal(parsed?.totalReserveUsd, null);
    assert.equal(parsed?.authorityKnown, true);
  });
});

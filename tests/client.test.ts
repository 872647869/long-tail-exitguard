import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clearCoinGeckoCache,
  ENDPOINTS,
  getTokenInfo,
  getTokenPools,
  getTopHolders,
  getWalletBalances,
  isDemoMode,
  isNativeSolMint,
  parseTokenInfo,
  parseTokenPools,
  parseTopHolders,
  parseTopTraders,
  parseWalletBalances,
  parseWalletPnl,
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
    assert.equal(info?.mintAuthorityActive, true);
    assert.equal(info?.freezeAuthorityActive, false);
    const dustInfo = await getTokenInfo(TOKEN.dustpepe);
    assert.equal(dustInfo?.mintAuthorityActive, null);
    assert.equal(dustInfo?.freezeAuthorityActive, null);
    assert.equal(dustInfo?.priceUsd, null);
    // MOONCAT fixture omits price/fdv/reserve, as the live payload may.
    const moonInfo = await getTokenInfo(TOKEN.mooncat);
    assert.equal(moonInfo?.priceUsd, null);
    assert.equal(moonInfo?.fdvUsd, null);
    assert.equal(moonInfo?.totalReserveUsd, null);
    assert.equal(moonInfo?.mintAuthorityActive, false);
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
    assert.equal(parsed?.mintAuthorityActive, false);
    assert.equal(parsed?.freezeAuthorityActive, false);
  });
});

describe("live response shapes (verified 2026-12-12)", () => {
  it("parses live wallet balances (network/address/name/symbol/decimals)", () => {
    const parsed = parseWalletBalances({
      data: {
        id: "wallet",
        type: "wallet_balance",
        attributes: {
          wallet_address: "wallet",
          total_value_usd: "426.42",
          total_holdings: 852,
          balances: [
            {
              network: "solana",
              address: "dekNoN3D8mXa4JHLwTbVXz8aPAyJUkk443UjcSpJKi4",
              token_type: "token",
              name: "peanie",
              symbol: "peanie",
              decimals: 6,
              balance: "7500667.892316",
              price_usd: "0.00002480255161",
              value_usd: "186.035702508638",
              total_reserve_in_usd: "14700.488",
            },
            {
              network: "solana",
              address: "11111111111111111111111111111111",
              token_type: "native",
              name: "Solana",
              symbol: "SOL",
              decimals: 9,
              balance: "0.037390543",
              price_usd: "58.01",
              value_usd: "2.1690638743137",
            },
          ],
        },
      },
    });
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].tokenSymbol, "peanie");
    assert.equal(parsed[0].tokenDecimals, 6);
    assert.ok(Math.abs((parsed[0].valueUsd ?? 0) - 186.0357) < 0.001);
    assert.equal(isNativeSolMint(parsed[1].tokenAddress), true);
  });

  it("parses live wallet PnL (total_realized/unrealized, summed total)", () => {
    const parsed = parseWalletPnl({
      data: {
        attributes: {
          wallet_address: "wallet",
          total_realized_pnl_usd: "23973948.704409923",
          total_unrealized_pnl_usd: "-21167050.392530784",
          total_tokens: 116,
          token_stats: [],
        },
      },
    });
    assert.ok(parsed);
    assert.ok(Math.abs((parsed.realizedPnlUsd ?? 0) - 23973948.7044) < 0.01);
    assert.ok(Math.abs((parsed.totalPnlUsd ?? 0) - 2806898.3119) < 0.01);
  });

  it("parses live token info authority yes/no strings", () => {
    const active = parseTokenInfo({
      data: {
        attributes: {
          address: "abc",
          name: "Gen",
          symbol: "GEN",
          decimals: 6,
          mint_authority: "yes",
          freeze_authority: "no",
          is_honeypot: "unknown",
        },
      },
    });
    assert.equal(active?.mintAuthorityActive, true);
    assert.equal(active?.freezeAuthorityActive, false);
    assert.equal(active?.priceUsd, null);
    const renounced = parseTokenInfo({
      data: {
        attributes: {
          address: "def",
          name: "dogwifhat",
          symbol: "$WIF",
          decimals: 6,
          mint_authority: "no",
          freeze_authority: "no",
        },
      },
    });
    assert.equal(renounced?.mintAuthorityActive, false);
    assert.equal(renounced?.freezeAuthorityActive, false);
  });

  it("parses live top holders (data.attributes.holders)", () => {
    const parsed = parseTopHolders({
      data: {
        id: "solana_token",
        type: "top_holder",
        attributes: {
          last_updated_at: "2026-12-12T11:43:10.283Z",
          holders: [
            {
              rank: 1,
              address: "51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j",
              label: null,
              amount: "175887378.238713",
              percentage: "17.6092",
              value: "19686082.02",
            },
          ],
        },
      },
    });
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].percentage, 17.6092);
    assert.equal(parsed[0].valueUsd, 19686082.02);
    assert.ok((parsed[0].balance ?? 0) > 175_000_000);
  });

  it("parses live top traders (data.attributes.traders)", () => {
    const parsed = parseTopTraders({
      data: {
        id: "solana_token",
        type: "top_trader",
        attributes: {
          traders: [
            {
              address: "DcgVuxrYHCZQUtLgYSddqL12FKYa2qnWcGGyb1H79thc",
              realized_pnl_usd: "10630890.1937",
              unrealized_pnl_usd: "-504368.4912",
              token_balance: "1494269.609639",
              total_buy_count: 212,
              total_sell_count: 272,
              total_buy_usd: "6494291.2836",
              total_sell_usd: "16453567.8183",
            },
          ],
        },
      },
    });
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].buys, 212);
    assert.equal(parsed[0].sells, 272);
    assert.ok(Math.abs((parsed[0].pnlUsd ?? 0) - 10126521.7025) < 0.01);
    assert.ok(Math.abs((parsed[0].volumeUsd ?? 0) - 22947859.1019) < 0.01);
  });
});

describe("transport: timeouts + token response cache", () => {
  it("caches token pools for repeat scans and passes an abort signal", async () => {
    process.env.COINGECKO_API_KEY = "test-key";
    clearCoinGeckoCache();
    const realFetch = globalThis.fetch;
    let calls = 0;
    let sawSignal = false;
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      calls++;
      sawSignal = init?.signal instanceof AbortSignal;
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }) as typeof fetch;
    try {
      await getTokenPools("SomeToken1111111111111111111111111111111");
      await getTokenPools("SomeToken1111111111111111111111111111111");
      assert.equal(calls, 1); // second call served from the 60s cache
      assert.equal(sawSignal, true); // per-request timeout is wired
    } finally {
      globalThis.fetch = realFetch;
      clearCoinGeckoCache();
      delete process.env.COINGECKO_API_KEY;
    }
  });

  it("does not cache failures and degrades pools to empty", async () => {
    process.env.COINGECKO_API_KEY = "test-key";
    clearCoinGeckoCache();
    const realFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response("nope", { status: 503 });
    }) as typeof fetch;
    try {
      assert.deepEqual(await getTokenPools("OtherToken111111111111111111111111111111"), []);
      assert.deepEqual(await getTokenPools("OtherToken111111111111111111111111111111"), []);
      assert.equal(calls, 2); // failure was not cached; retried live
    } finally {
      globalThis.fetch = realFetch;
      clearCoinGeckoCache();
      delete process.env.COINGECKO_API_KEY;
    }
  });
});

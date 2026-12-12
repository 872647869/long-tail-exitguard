/**
 * Recorded-style fixture responses for demo mode (no COINGECKO_API_KEY set).
 *
 * These hand-crafted payloads mirror the documented CoinGecko Onchain
 * response shapes so the exact same parsers run in demo and live mode.
 * The demo wallet holds five positions chosen to exercise the exit model:
 *   - SOL      native SOL (base asset, pool checks skipped) + wrapped SOL
 *              with deep liquidity, exits near book value
 *   - MOONCAT  mid liquidity, moderate exit discount; its token info omits
 *              price_usd/fdv/reserve, as the live payload may
 *   - FROGGY   illiquid, mint authority active, whales selling -> alert
 *   - DUSTPEPE unpriced (value_usd: null), no pools
 *
 * Demo data is clearly labeled in the UI; it is never presented as live.
 */

export const DEMO_WALLET_ADDRESS =
  "ExitGuardDemoWallet1111111111111111111111111";

export const TOKEN = {
  nativeSol: "11111111111111111111111111111111",
  sol: "So11111111111111111111111111111111111111112",
  mooncat: "MoonCat111111111111111111111111111111111111",
  froggy: "Froggy1111111111111111111111111111111111111",
  dustpepe: "DustPepe11111111111111111111111111111111111",
} as const;

export const fixtureWalletBalances = {
  data: {
    id: DEMO_WALLET_ADDRESS,
    type: "wallet_balance",
    attributes: {
      balances: [
        {
          network_id: "solana",
          token_address: TOKEN.nativeSol,
          token_name: "Solana",
          token_symbol: "SOL",
          token_decimals: 9,
          balance: "2.5",
          value_usd: "531.00",
        },
        {
          network_id: "solana",
          token_address: TOKEN.sol,
          token_name: "Wrapped SOL",
          token_symbol: "SOL",
          token_decimals: 9,
          balance: "12.5",
          value_usd: "2655.00",
        },
        {
          network_id: "solana",
          token_address: TOKEN.mooncat,
          token_name: "MoonCat",
          token_symbol: "MOONCAT",
          token_decimals: 6,
          balance: "850000",
          value_usd: "3570.00",
        },
        {
          network_id: "solana",
          token_address: TOKEN.froggy,
          token_name: "Froggy",
          token_symbol: "FROGGY",
          token_decimals: 6,
          balance: "4200000",
          value_usd: "4620.00",
        },
        {
          network_id: "solana",
          token_address: TOKEN.dustpepe,
          token_name: "DustPepe",
          token_symbol: "DUSTPEPE",
          token_decimals: 6,
          balance: "12000000",
          value_usd: null,
        },
      ],
    },
  },
};

export const fixtureWalletPnl = {
  data: {
    id: DEMO_WALLET_ADDRESS,
    type: "wallet_pnl",
    attributes: {
      total_pnl_usd: "-1240.55",
      realized_pnl_usd: "3210.10",
      unrealized_pnl_usd: "-4450.65",
    },
  },
};

function pool(
  address: string,
  name: string,
  dex: string,
  reserveUsd: string,
  volumeH24: string,
  basePriceUsd: string,
  buys: number,
  sells: number,
  marketCapUsd: string | null,
  fdvUsd: string | null,
) {
  return {
    id: `solana_${address}`,
    type: "pool",
    attributes: {
      name,
      address,
      base_token_price_usd: basePriceUsd,
      reserve_in_usd: reserveUsd,
      volume_usd: { h24: volumeH24 },
      market_cap_usd: marketCapUsd,
      fdv_usd: fdvUsd,
      transactions: { h24: { buys, sells, buyers: Math.round(buys * 0.8), sellers: Math.round(sells * 0.8) } },
    },
    relationships: {
      dex: { data: { id: dex, type: "dex" } },
    },
  };
}

export const fixtureTokenPools: Record<string, unknown> = {
  [TOKEN.sol]: {
    data: [
      pool(
        "SolUsdcPool11111111111111111111111111111111",
        "SOL / USDC",
        "raydium",
        "48200000",
        "9400000",
        "212.40",
        182340,
        171205,
        "104000000000",
        "104000000000",
      ),
      pool(
        "SolUsdtPool11111111111111111111111111111111",
        "SOL / USDT",
        "orca",
        "21500000",
        "3900000",
        "212.38",
        96410,
        90233,
        "104000000000",
        "104000000000",
      ),
    ],
  },
  [TOKEN.mooncat]: {
    data: [
      pool(
        "MoonCatSolPool11111111111111111111111111111",
        "MOONCAT / SOL",
        "raydium",
        "96400",
        "18520",
        "0.0042",
        412,
        388,
        "3100000",
        "4200000",
      ),
      pool(
        "MoonCatUsdcPool1111111111111111111111111111",
        "MOONCAT / USDC",
        "orca",
        "31200",
        "4180",
        "0.00418",
        96,
        104,
        "3100000",
        "4200000",
      ),
    ],
  },
  [TOKEN.froggy]: {
    data: [
      pool(
        "FroggySolPool111111111111111111111111111111",
        "FROGGY / SOL",
        "raydium",
        "7840",
        "612",
        "0.0011",
        41,
        97,
        "880000",
        "1100000",
      ),
    ],
  },
  [TOKEN.dustpepe]: { data: [] },
};

export const fixtureTokenInfo: Record<string, unknown> = {
  [TOKEN.sol]: {
    data: {
      id: `solana_${TOKEN.sol}`,
      type: "token",
      attributes: {
        name: "Wrapped SOL",
        symbol: "SOL",
        address: TOKEN.sol,
        decimals: 9,
        price_usd: "212.40",
        fdv_usd: "104000000000",
        market_cap_usd: "104000000000",
        total_reserve_in_usd: "69700000",
        volume_usd: { h24: "13300000" },
        mint_authority: null,
        freeze_authority: null,
      },
    },
  },
  [TOKEN.mooncat]: {
    data: {
      id: `solana_${TOKEN.mooncat}`,
      type: "token",
      attributes: {
        name: "MoonCat",
        symbol: "MOONCAT",
        address: TOKEN.mooncat,
        decimals: 6,
        // price_usd / fdv_usd / total_reserve_in_usd intentionally absent:
        // the live token-info payload may not carry them. Price is derived
        // from wallet balances instead.
        volume_usd: { h24: "22700" },
        mint_authority: null,
        freeze_authority: null,
      },
    },
  },
  [TOKEN.froggy]: {
    data: {
      id: `solana_${TOKEN.froggy}`,
      type: "token",
      attributes: {
        name: "Froggy",
        symbol: "FROGGY",
        address: TOKEN.froggy,
        decimals: 6,
        price_usd: "0.0011",
        fdv_usd: "1100000",
        market_cap_usd: "880000",
        total_reserve_in_usd: "7840",
        volume_usd: { h24: "612" },
        mint_authority: "FroggyDevWallet1111111111111111111111111111",
        freeze_authority: null,
      },
    },
  },
  [TOKEN.dustpepe]: {
    data: {
      id: `solana_${TOKEN.dustpepe}`,
      type: "token",
      attributes: {
        name: "DustPepe",
        symbol: "DUSTPEPE",
        address: TOKEN.dustpepe,
        decimals: 6,
        price_usd: null,
        fdv_usd: null,
        market_cap_usd: null,
        total_reserve_in_usd: "0",
        volume_usd: { h24: "0" },
        // mint_authority / freeze_authority intentionally absent:
        // exercises the "authority unknown" path in the model.
      },
    },
  },
};

function holders(percentages: number[], priceUsd: number | null, supply: number) {
  return {
    data: percentages.map((pct, i) => {
      const balance = (supply * pct) / 100;
      return {
        id: `holder_${i + 1}`,
        type: "top_holder",
        attributes: {
          address: `Holder${i + 1}Wallet1111111111111111111111111111`,
          balance: String(Math.round(balance)),
          percentage: String(pct),
          value_usd: priceUsd === null ? null : (balance * priceUsd).toFixed(2),
        },
      };
    }),
  };
}

export const fixtureTopHolders: Record<string, unknown> = {
  [TOKEN.sol]: holders([2.1, 1.4, 1.1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.5, 0.4], 212.4, 490_000_000),
  [TOKEN.mooncat]: holders([14.2, 9.8, 6.4, 4.1, 3.3, 2.6, 2.1, 1.8, 1.5, 1.2], 0.0042, 1_000_000_000),
  [TOKEN.froggy]: holders([28.5, 16.2, 9.4, 5.8, 3.9, 2.7, 1.9, 1.4, 1.1, 0.9], 0.0011, 1_000_000_000),
  [TOKEN.dustpepe]: holders([41.0, 18.5, 9.2, 6.1, 4.4, 3.0, 2.2, 1.6, 1.2, 1.0], null, 1_000_000_000),
};

function traders(
  rows: { pnl: string; volume: string; buys: number; sells: number }[],
) {
  return {
    data: rows.map((r, i) => ({
      id: `trader_${i + 1}`,
      type: "top_trader",
      attributes: {
        address: `Trader${i + 1}Wallet1111111111111111111111111111`,
        pnl_usd: r.pnl,
        volume_usd: r.volume,
        buys: r.buys,
        sells: r.sells,
      },
    })),
  };
}

export const fixtureTopTraders: Record<string, unknown> = {
  [TOKEN.sol]: traders([
    { pnl: "184200.50", volume: "2400000", buys: 320, sells: 301 },
    { pnl: "96400.20", volume: "1800000", buys: 210, sells: 224 },
    { pnl: "-41200.75", volume: "1500000", buys: 180, sells: 196 },
  ]),
  [TOKEN.mooncat]: traders([
    { pnl: "8420.10", volume: "96400", buys: 64, sells: 71 },
    { pnl: "3910.55", volume: "58200", buys: 41, sells: 52 },
    { pnl: "-2210.30", volume: "44900", buys: 33, sells: 47 },
    { pnl: "1180.00", volume: "28700", buys: 22, sells: 19 },
  ]),
  [TOKEN.froggy]: traders([
    { pnl: "-18450.20", volume: "62400", buys: 12, sells: 58 },
    { pnl: "-9210.40", volume: "38100", buys: 9, sells: 44 },
    { pnl: "640.15", volume: "12900", buys: 6, sells: 21 },
    { pnl: "-3120.90", volume: "17400", buys: 4, sells: 29 },
  ]),
  [TOKEN.dustpepe]: { data: [] },
};

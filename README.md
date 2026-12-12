# ExitGuard Agent

A Solana long-tail holdings guard. ExitGuard connects a Solana wallet (or a
read-only address), computes each long-tail position's **realizable exit
value** — accounting for pool liquidity, sell price impact, holder
concentration and whale selling — versus its book value, alerts you when
realizable value falls below a policy line you set in one sentence, and
prepares an **unsigned** Jupiter exit transaction for you to approve in
Phantom.

The agent watches and computes. Signing always stays with you: ExitGuard
never holds keys and never signs transactions.

Built for the Long Tail hackathon (Solana × CoinGecko). Submission deadline
2026-12-16 07:59 Beijing time.

## Setup

Requirements: Node.js 20+ and npm.

```bash
npm install
cp .env.example .env.local   # then fill in your CoinGecko API key
npm run dev                  # http://localhost:3000
```

Scripts:

- `npm run dev` — development server
- `npm run build` / `npm start` — production build and serve
- `npm test` — unit tests (exit model, policy parser, CoinGecko parsers)
- `npm run typecheck` — TypeScript check

### Environment

| Variable            | Required | Purpose                                                                 |
| ------------------- | -------- | ----------------------------------------------------------------------- |
| `COINGECKO_API_KEY` | No       | CoinGecko Pro / Analyst API key, server-side only. When unset, the app runs in **demo mode** with recorded fixture data so the full UI works offline. |

Never commit a real key. `.env.local` is git-ignored; `.env.example`
(and its identical copy `env.example`) contains only a placeholder.

Scans are budgeted: full market-structure checks run for the top 15
positions by book value plus up to 10 unpriced positions, with at most 10
CoinGecko requests in flight; positions beyond the budget are listed
unscanned. Headline book and realizable totals cover the same scanned
positions only, with the unscanned tail's book value reported separately,
so the exit discount is never overstated by mismatched coverage. Native
SOL skips pool/holder checks entirely — it exits at book value by
definition.

## How CoinGecko API is used

All market data comes from the CoinGecko Onchain API
(`https://pro-api.coingecko.com/api/v3`, authenticated with the
`x-cg-pro-api-key` header, server-side only). ExitGuard uses:

| Endpoint | What it provides |
| --- | --- |
| `GET /onchain/wallets/{address}/balances?networks=solana` | Wallet positions: token, balance, book value in USD (null when unpriced) |
| `GET /onchain/wallets/{address}/pnl?networks=solana` | Wallet realized/unrealized PnL context |
| `GET /onchain/networks/solana/tokens/{token}/pools` | Pool reserves (liquidity), 24h volume, buy/sell counts — the exit-impact inputs |
| `GET /onchain/networks/solana/tokens/{token}/info` | Mint/freeze authority (price/FDV/reserve when present; token price is derived from wallet balances, not assumed here) |
| `GET /onchain/networks/solana/tokens/{token}/top_holders` | Holder concentration (top-10 share of supply) |
| `GET /onchain/networks/solana/tokens/{token}/top_traders` | Whale behavior: net buying vs net selling pressure |

Every conclusion in the agent decision log cites the exact endpoints behind
it. All figures shown are computed deterministically from this data — no
language-model-generated numbers anywhere.

Market data by [CoinGecko](https://www.coingecko.com).

## How Solana is used

- **Wallet**: read-only Solana address paste today; Phantom connect for the
  user's own wallet (wiring in progress). ExitGuard only ever reads public
  on-chain state via CoinGecko's Solana network data.
- **Exit preparation**: when a position breaches the policy line, ExitGuard
  prepares an unsigned Jupiter swap transaction (token → SOL/USDC) sized to
  the position. The user reviews and signs it in Phantom. ExitGuard cannot
  move funds.
- **No custody**: no private keys are requested, stored, or used.

## The exit model (our estimate)

Realizable exit value is **ExitGuard's own estimate, not a quote**. The
model (`src/lib/exit-model.ts`, pure functions with unit tests):

1. **Price impact** — constant-product AMM approximation. Selling a
   position worth V at spot into a pool with quote-side reserve Q yields
   `Q·V/(Q+V)`. The position is split across the top pools in proportion to
   liquidity (staged exit); the low end of the range assumes only the
   deepest pool is used.
2. **Risk penalties** — fractions of impact proceeds, summed and capped:
   thin 24h volume relative to liquidity, position size relative to the
   pool, top-10 holder concentration, mint/freeze authority not renounced,
   and net whale selling among top traders.

Output per position: realizable value range, exit discount %, risk badges,
and a one-line reason naming the dominant factor.

## Demo mode

Without `COINGECKO_API_KEY`, the app serves recorded fixture responses
(`src/lib/coingecko/fixtures.ts`) through the same parsers as live data. The
demo wallet holds five positions — native SOL, liquid wrapped SOL,
mid-liquidity MOONCAT, illiquid FROGGY (mint authority active, whales
selling, triggers the alert), and unpriced DUSTPEPE. Demo data is labeled
in the UI and is never presented as live.

## Roadmap to submission

- Dec 12: real CoinGecko Analyst key wired; live response shapes verified
  and parsers tuned against a real long-tail wallet (50 positions returned,
  16 scanned, 11 alerts).
- Dec 14: Phantom connect + unsigned Jupiter exit transaction preparation.
- Dec 15: polish, demo video, submit.

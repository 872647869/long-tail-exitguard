# ExitGuard Agent

A Solana long-tail holdings guard. ExitGuard connects a Solana wallet (or a
read-only address), computes each long-tail position's **realizable exit
value** — accounting for pool liquidity, sell price impact, holder
concentration and whale selling — versus its book value, alerts you when
realizable value falls below a policy line you set in one sentence, and
prepares an **unsigned** Jupiter exit transaction for you to approve in
Phantom.

**Watch mode** keeps the guard on duty: toggle "Watch this wallet" and
ExitGuard re-scans every 1/5/15 minutes while the tab is open (paused
when hidden), diffs each scan against the last, highlights new breaches
in the alert banner, keeps a watch log of breach changes and realizable
deltas, and can send a browser notification on a new breach. Watching
runs entirely in your browser tab — no server custody, closing the tab
stops it. A **materiality floor** (default $10 book value, adjustable, or
"…ignore under $25" in the policy sentence) groups dust positions
instead of alerting on each $2 bag. Exits can be sized **25% / 50% /
100%** with a live Jupiter quote per slice, so you see price impact
shrink before choosing how much to sell.

The agent watches and computes. Signing always stays with you: ExitGuard
never holds keys and never signs transactions.

Built for the Long Tail hackathon (Solana × CoinGecko), AI Agents track.

**Live demo:** https://long-tail-exitguard.vercel.app — opens with a live
scan of an example long-tail wallet; paste your own address or connect
Phantom to guard yours.
**Repo:** https://github.com/872647869/long-tail-exitguard

## Screenshots

Live scan of the example long-tail wallet (real CoinGecko Onchain data,
2026-12-12): book value ~$1,671 across scanned positions, estimated
realizable exit value ~$1,090. At the default policy (alert below 70%
of book, ignore sub-$10 dust) four positions breach — the largest,
~$884 book, realizes an estimated 67% of book, and an ~$482 position
only 47% — while 10 dust positions (~$25 combined) are grouped under
the materiality floor instead of alerting. Native SOL and canonical
USDC/USDT exit at book value.

![Wallet, one-sentence policy and alert banner](docs/screenshots/01-policy-and-alerts.png)

![Holdings table: book value vs estimated realizable exit value, exit discount, risk badges](docs/screenshots/02-holdings-book-vs-realizable.png)

![Agent decision log citing the exact CoinGecko endpoints behind every verdict](docs/screenshots/03-decision-log.png)

![Unsigned Jupiter exit prepared: expected SOL out, price impact, route, awaiting user signature](docs/screenshots/04-jupiter-exit-panel.png)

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
- `npm test` — unit tests (exit model, policy parser + strategy alerts +
  dust floor, watch diffing, CoinGecko parsers, Jupiter quote parsing /
  partial-exit sizing, base58)
- `npm run typecheck` — TypeScript check

### Environment

| Variable            | Required | Purpose                                                                 |
| ------------------- | -------- | ----------------------------------------------------------------------- |
| `COINGECKO_API_KEY` | No       | CoinGecko Pro / Analyst API key, server-side only. When unset, the app runs in **demo mode** with recorded fixture data so the full UI works offline. |

Never commit a real key. `.env.local` is git-ignored; `.env.example`
(and its identical copy `env.example`) contains only a placeholder.

Scans are budgeted: full market-structure checks run for the top 15
positions by book value plus up to 10 unpriced positions, with at most 20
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

- **Wallet connect**: Phantom connect via the injected provider
  (`window.phantom.solana`), read-only — it reveals the public address,
  auto-fills the scan, and never requests a signature on connect. A
  read-only address paste works without Phantom installed. Market data
  itself comes from CoinGecko's Solana network data (above).
- **Strategy alerts**: every scan evaluates each position against the
  user's one-sentence policy. Breaching positions raise an in-app alert
  banner and explicit `Policy alert` entries in the decision log, each
  citing the CoinGecko endpoints behind the verdict. Positions under
  the materiality floor (default $10 book value) are grouped as dust in
  the banner and log instead of alerting individually; unpriced
  positions still alert, since their book value is unknown.
- **Watch mode**: interval re-scans (1/5/15 min) in the browser tab,
  paused while the tab is hidden with a catch-up scan on return. Each
  scan is diffed against the previous one — new breaches are
  highlighted in the banner, cleared breaches and the realizable-value
  delta go to the watch log, and a browser notification fires on a new
  breach (permission requested only on the toggle-on click). Changing
  the wallet address stops watching. No server custody: the server only
  answers scan requests; closing the tab stops the watch.
- **Exit preparation (Jupiter)**: for an alerted (or any selected)
  position, ExitGuard quotes 25% / 50% / 100% exits into SOL on the
  Jupiter Swap API (lite tier, `lite-api.jup.ag`, no key, called from
  the browser), showing expected SOL out and price impact per slice,
  and builds the **unsigned** swap transaction for the chosen size and
  the user's public key, sized from the balance and token decimals in
  the CoinGecko payload. Switching size re-quotes that slice fresh and
  rebuilds the transaction. The UI shows input amount, expected SOL
  out, minimum out at 1% slippage, Jupiter price impact and route
  before anything is signed.
- **User signing only**: signing happens solely when the user clicks
  "Review & sign in Phantom" and approves in Phantom's own screen.
  ExitGuard never holds keys, never signs, and cannot move funds.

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

## Status

- Dec 12: real CoinGecko Analyst key wired; live response shapes verified
  and parsers tuned against a real long-tail wallet (50 positions returned,
  16 scanned, 11 alerts). Public repo + live demo deployed.
- Dec 12 (ahead of schedule): Phantom connect, strategy alert banner, and
  unsigned Jupiter exit preparation (quote verified live against a real
  long-tail wallet; transaction build runs in the browser).
- Dec 12: first-visit experience — the live demo auto-scans a real example
  wallet on load, so the holdings table, alerts and decision log are
  visible within seconds, no setup needed to evaluate.
- Dec 12: simulated-judge optimization round — watch mode (interval
  re-scans, breach diffing, watch log, notifications), dust materiality
  floor (default $10), partial exits (25/50/100% Jupiter quotes with
  per-slice price impact), MIT LICENSE.
- Dec 12: example wallet swapped for one with genuine material breaches
  at the default policy (the previous wallet's alerts were all sub-$10
  dust once the floor shipped); canonical USDC/USDT now priced cash-like
  at book value (long-tail penalties had mispriced real USDC at ~64%);
  README screenshots re-captured on the current UI. 75 unit tests.
- Next: demo video, final submission (deadline 2026-12-16 07:59 Beijing).

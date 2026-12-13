# ExitGuard — Long Tail submission prep

Deadline: 2026-12-16 07:59 Beijing. Plan: submit evening of 2026-12-15.
Updated 2026-12-13 after the user approved the demo video draft.

## Status (done 2026-12-12)

- [x] Public GitHub repo: https://github.com/872647869/long-tail-exitguard
      (`.env.local` git-ignored, `.env.example`/`env.example` placeholders)
- [x] Live demo: https://long-tail-exitguard.vercel.app (key in Vercel
      server-side env only, never in git)
- [x] Analyst key wired; live response shapes verified; parsers tuned
      against a real long-tail wallet (50 positions returned, 16 scanned)
- [x] Phantom connect (read-only) + strategy alert banner + unsigned
      Jupiter exit preparation (quote + tx build verified live in browser;
      signing only via Phantom approval)
- [x] First-visit experience: live demo auto-scans a real example wallet
      on load (~8–10s), so judges see holdings/alerts/log with zero setup.
      (Before this, landing was empty and the prefilled fixture address
      errored against the live API — simulated-judge round's top fix.)
- [x] README screenshots: 4 real captures in `docs/screenshots/`, embedded
      in README (policy+alerts, holdings, decision log, Jupiter panel)
- [x] Tests/typecheck/build green (75 tests)
- [x] Submission text + video script drafted (below)
- [x] Simulated-judge optimization round (Dec 12 late): watch mode
      (1/5/15-min in-tab re-scans, breach diffing + banner highlight,
      watch log, browser notification on new breach, pauses when tab
      hidden, stops on address change); dust materiality floor
      (default $10, UI control + "ignore under $X" policy clause,
      grouped in banner/log, unpriced still alerts); partial exits
      (25/50/100% Jupiter quotes, per-slice SOL out + price impact,
      unsigned tx rebuilt per chosen size); MIT LICENSE added
- [x] Example wallet swapped (Dec 12 night): the old wallet had 0
      material alerts under the $10 floor (all 11 were dust). New
      example orcACRJYTFjTeo2pV8TfYRTpmqfoYgbVi9GeANXTCc8, found via
      top-holders/traders of long-tail tokens + full scans: scanned
      book ~$1,671, realizable ~$1,090, 4 alerts at default policy —
      Aiyana ~$482 book at 47% of book, $BC ~$884 at 67% — plus 10
      dust positions (~$25) grouped. Red banner shows on load, no
      threshold tricks.
- [x] Canonical USDC/USDT priced cash-like at book value (by mint, not
      symbol): long-tail penalties had mispriced real USDC at ~64% of
      book in the new example wallet's first scan. Lookalike mints
      still get the full scan. Tests 75 green.
- [x] README screenshots re-captured on current UI (watch mode, dust
      grouping, partial-exit sizes, red alert banner) with the new
      example wallet
- [x] Demo video decided (2026-12-13): user approved the 175s
      screenshot+subtitle draft as-is
      (`docs/video-draft/exitguard-demo-draft.mp4`). Backup public copy
      hosted at https://long-tail-exitguard.vercel.app/demo.mp4
      (from `public/demo.mp4`) — fallback only; the official
      submission link must be YouTube/Loom/X. Upload title/description/
      tags prepared below.

## Remaining — needs the user

- [ ] Manual Jupiter click-through in a real browser with Phantom:
      connect, Prepare exit on a tradable position, confirm Phantom shows
      the unsigned tx for review (do NOT need to sign; cancel is fine).
      Everything up to the Phantom prompt is verified; the prompt itself
      can only be checked with the real extension + wallet.
- [ ] Upload the approved video draft to X or YouTube for the official
      public link (upload text below); check the link plays logged out.
      Backup copy: https://long-tail-exitguard.vercel.app/demo.mp4
- [ ] Final numbers re-check before submit: re-scan the example wallet
      on the live demo and confirm book/realizable/alert figures still
      roughly match the video + submission text (~$1,671 → ~$1,090,
      4 alerts); update text if they drifted materially.
- [ ] Confirm team X handle for the submission form (@johncptiu?).
- [ ] Optional: X build-in-public post linking demo + repo.
- [ ] Submit on Superteam Earn (AI Agents track) evening of Dec 15;
      screenshot the confirmation.

## Screenshot capture notes (for re-capture if UI changes)

Current screenshots re-captured 2026-12-12 night on the current UI
(watch mode, dust floor, partial exits, red alert banner) with the new
example wallet. Re-capture again only if the UI changes before submit.

Captured from the local production build with live data
(example wallet scan; Jupiter quote/tx from lite-api.jup.ag) via headless
Chrome + CDP. Sandbox Chrome has no direct egress and the egress proxy
MITMs TLS with a CA Chrome lacks, so capture used a local CONNECT-chain
proxy + `--ignore-certificate-errors` in the screenshot browser only;
app code and data are untouched. On a normal machine: open the live demo,
wait for the auto-scan, screenshot (1) top of page, (2) holdings table,
(3) decision log, (4) click Prepare exit on a tradable alert row
(some illiquid alerts may genuinely have no Jupiter route, which the
UI explains) and screenshot the unsigned-exit panel.

## Demo video script (≤3:00)

- 0:00–0:20 Hook with live numbers, red banner already on screen:
  "This wallet shows about $1,671 book value. ExitGuard estimates only
  about $1,090 actually exits. Four positions breach the 70% policy
  line — the biggest, $884 on paper, realizes about 67 cents on the
  dollar, and this $482 bag only 47 — while 10 dust bags totaling $25
  are grouped below the materiality floor instead of crying wolf."
  (Re-check numbers at record time; the demo auto-scans the example
  wallet on load and the breach banner shows at the default policy —
  no live threshold changes needed.)
- 0:20–0:45 The scan: CoinGecko Onchain balances, pools, top holders,
  top traders per position; totals cover scanned positions only, the
  unscanned tail is reported separately — no overstated discount.
- 0:45–1:25 Walk the table: SOL and USDC/USDT exit at book; illiquid
  rows show 33–53% exit discounts with the dominant reason named (thin
  volume, holder concentration, whale selling, large vs pool). Point
  at the dust line: "the $2 bags are grouped, not alerted —
  materiality floor."
- 1:25–1:55 One-sentence policy; alert banner; decision log cites the
  exact endpoints behind every number. No model-generated figures.
- 1:55–2:20 Watch mode: toggle "Watch this wallet" (1-min interval for
  the demo), show the watch log baseline; explain breach diffing —
  new breaches highlight in the banner and notify, cleared ones are
  logged with the realizable delta. "It keeps watching while the tab
  is open; no server custody."
- 2:20–2:50 Prepare exit → 25/50/100% live Jupiter quotes, price impact
  shrinking with smaller slices → pick a size → unsigned transaction →
  user signs in Phantom. "The agent watches and computes. Signing
  always stays with you." Bonus beat: a not-tradable token — Jupiter
  has no route at all, which is the exit risk made concrete.
- 2:50–3:00 Close: demo + GitHub links, CoinGecko attribution.

## Submission text draft (fill brackets at submit time)

ExitGuard Agent guards Solana long-tail holdings. It computes each
position's realizable exit value — accounting for pool liquidity, sell
price impact, holder concentration, whale selling, and mint/freeze
authority — against its book value, using CoinGecko Onchain wallet, pool,
top-holder and top-trader data as the core input. When realizable value
falls below a policy line the user sets in one sentence (with a
materiality floor so $2 dust doesn't alert like a real position), the
agent alerts and prepares an unsigned Jupiter exit transaction — sized
25%, 50% or 100%, with live per-slice price impact — for the user to
approve in Phantom; it never holds keys and never signs. Watch mode
re-scans on an interval in the browser tab, diffs breaches between
scans, logs what changed, and notifies on new breaches. Every figure in
the decision log is computed deterministically from cited API responses.
The live demo opens with a real scan of an example long-tail wallet — no
setup needed to evaluate.

- Live demo: https://long-tail-exitguard.vercel.app
- GitHub: https://github.com/872647869/long-tail-exitguard
- Demo video: [YouTube/X URL after upload]
  (backup copy: https://long-tail-exitguard.vercel.app/demo.mp4)
- Team X: [handle]

## Video upload text (ready to paste)

### Title

YouTube:
`ExitGuard Agent — What Your Solana Long-Tail Bags Actually Exit For | CoinGecko Long Tail Hackathon`

X post text (attach the mp4):
`Your wallet says $1,671. Only ~$1,090 actually exits. ExitGuard Agent computes the realizable exit value of every Solana long-tail position, alerts when it breaches your policy line, and prepares an unsigned Jupiter exit for you to sign. Built for the CoinGecko Long Tail hackathon.`

### Description (YouTube; trim for X if needed)

```
ExitGuard Agent guards Solana long-tail holdings. Book value lies: a
position marked $884 may only realize about 67 cents on the dollar once
pool liquidity, sell price impact, holder concentration, whale selling,
and mint/freeze authority are accounted for. ExitGuard computes each
position's realizable exit value against its book value, alerts when it
falls below a policy line you set in one sentence (with a materiality
floor so $2 dust doesn't alert like a real position), and prepares an
unsigned Jupiter exit transaction — sized 25%, 50% or 100% with live
per-slice price impact — for you to approve in Phantom. It never holds
keys and never signs. Watch mode re-scans on an interval in the browser
tab, diffs breaches between scans, and notifies on new ones.

In this demo, a real example wallet shows about $1,671 in book value;
ExitGuard estimates only about $1,090 actually exits, with 4 positions
breaching the 70% policy line — the biggest, ~$884 on paper, realizes
about 67%, and a ~$482 bag only about 47%.

CoinGecko API usage (core input, server-side): Onchain wallet balances
and PnL (/onchain/wallets/{address}/balances, /pnl), token pools
(/onchain/networks/solana/tokens/{token}/pools), token info incl.
mint/freeze authority (.../info), top holders (.../top_holders) and
top traders (.../top_traders). Every figure in the decision log is
computed deterministically from cited API responses — no
language-model-generated numbers.

Solana integration: Phantom wallet connect (read-only, no signature on
connect), CoinGecko Solana onchain data, and Jupiter quote + unsigned
swap transaction preparation; signing always stays with the user in
Phantom.

Live demo: https://long-tail-exitguard.vercel.app
GitHub: https://github.com/872647869/long-tail-exitguard
Built for the CoinGecko Long Tail hackathon (AI Agents track).
Market data by CoinGecko (https://www.coingecko.com).
```

### Tags / hashtags

YouTube tags: `Solana, CoinGecko, AI agent, DeFi, Jupiter, Phantom wallet, long-tail tokens, hackathon`
X hashtags: `#Solana #CoinGecko #AIAgents #DeFi #BuildInPublic`

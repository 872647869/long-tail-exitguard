# ExitGuard — Long Tail submission prep

Deadline: 2026-12-16 07:59 Beijing. Plan: submit evening of 2026-12-15.
Updated 2026-12-12 late evening after simulated-judge round.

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
- [x] Tests/typecheck/build green (52 tests)
- [x] Submission text + video script drafted (below)

## Remaining — needs the user

- [ ] Manual Jupiter click-through in a real browser with Phantom:
      connect, Prepare exit on a tradable position, confirm Phantom shows
      the unsigned tx for review (do NOT need to sign; cancel is fine).
      Everything up to the Phantom prompt is verified; the prompt itself
      can only be checked with the real extension + wallet.
- [ ] Record + publish ≤3-minute demo video (script below); check the
      public link plays logged out.
- [ ] Confirm team X handle for the submission form (@johncptiu?).
- [ ] Optional: X build-in-public post linking demo + repo.
- [ ] Submit on Superteam Earn (AI Agents track) evening of Dec 15;
      screenshot the confirmation.
- [ ] Optional: add a LICENSE file (none currently).

## Screenshot capture notes (for re-capture if UI changes)

Captured 2026-12-12 from the local production build with live data
(example wallet scan; Jupiter quote/tx from lite-api.jup.ag) via headless
Chrome + CDP. Sandbox Chrome has no direct egress and the egress proxy
MITMs TLS with a CA Chrome lacks, so capture used a local CONNECT-chain
proxy + `--ignore-certificate-errors` in the screenshot browser only;
app code and data are untouched. On a normal machine: open the live demo,
wait for the auto-scan, screenshot (1) top of page, (2) holdings table,
(3) decision log, (4) click Prepare exit on a tradable alert row
(e.g. ROOD — several top alerts are genuinely not tradable on Jupiter,
which the UI now explains) and screenshot the unsigned-exit panel.

## Demo video script (≤3:00)

- 0:00–0:20 Hook with live numbers: "This wallet's book value is $370.
  ExitGuard estimates you can actually exit with about $292 — and 9
  positions breach the policy line." (Re-check numbers at record time;
  the demo auto-scans the example wallet on load.)
- 0:20–0:50 The scan: CoinGecko Onchain balances, pools, top holders,
  top traders per position; totals cover scanned positions only, the
  unscanned tail is reported separately — no overstated discount.
- 0:50–1:40 Walk the table: liquid SOL exits at book; illiquid rows show
  70–98% exit discounts with the dominant reason named (thin volume,
  holder concentration, mint authority, whale selling).
- 1:40–2:15 One-sentence policy; alert banner; decision log cites the
  exact endpoints behind every number. No model-generated figures.
- 2:15–2:45 Prepare exit → live Jupiter quote (expected out, price
  impact, route) → unsigned transaction → user signs in Phantom.
  "The agent watches and computes. Signing always stays with you."
  Bonus beat: a not-tradable token — Jupiter has no route at all, which
  is the exit risk made concrete.
- 2:45–3:00 Close: demo + GitHub links, CoinGecko attribution.

## Submission text draft (fill brackets at submit time)

ExitGuard Agent guards Solana long-tail holdings. It computes each
position's realizable exit value — accounting for pool liquidity, sell
price impact, holder concentration, whale selling, and mint/freeze
authority — against its book value, using CoinGecko Onchain wallet, pool,
top-holder and top-trader data as the core input. When realizable value
falls below a policy line the user sets in one sentence, the agent alerts
and prepares an unsigned Jupiter exit transaction for the user to approve
in Phantom; it never holds keys and never signs. Every figure in the
decision log is computed deterministically from cited API responses. The
live demo opens with a real scan of an example long-tail wallet — no
setup needed to evaluate.

- Live demo: https://long-tail-exitguard.vercel.app
- GitHub: https://github.com/872647869/long-tail-exitguard
- Demo video: [URL]
- Team X: [handle]

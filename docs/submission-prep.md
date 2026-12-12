# ExitGuard — Long Tail submission prep

Prepared 2026-12-12 (Asia/Shanghai). Deadline: 2026-12-16 07:59 Beijing.
Plan remains: submit on the evening of 2026-12-15, keeping one night of buffer.
Verified 2026-12-12: `npm test` — 35 tests, all passing.

## Why this file exists

The product work is sequenced (real CoinGecko data when the Analyst key
arrives, Phantom + unsigned Jupiter exit on Dec 14), but four submission
artifacts were all parked on Dec 15: public GitHub repo, online demo link,
README screenshots, and the ≤3-minute demo video. Any one of those can stall
on an account, deploy, or upload problem. Front-load what does not need the
key; leave only the key-dependent verification for when it arrives.

## Checklist

### Can be done now, without the key
- [ ] Create the public GitHub repo and push (currently local git only,
      HEAD `60ac6c4`). Confirm `.env.local` / real keys are not tracked;
      `.env.example` and `env.example` contain placeholders only.
- [ ] Deploy the demo-mode build to a public URL and smoke-test it logged
      out. Demo mode must stay clearly labeled as fixture data.
- [ ] Confirm the team X account handle to put on the submission.
- [ ] Draft the submission text (below) and the video script (below).

### Needs the Analyst key (applied 2026-12-12, awaiting email)
- [ ] Verify live response shapes listed in `NOTES.md`: balances value
      fields, PnL structure, top_traders fields, token-info mint/freeze
      authority (Solana RPC fallback if absent).
- [ ] Re-run tests + build against live data; scan 2–3 real wallets with
      long-tail positions and sanity-check realizable values by hand.
- [ ] Set the key only in the deployment's server-side env, never in git.

### Dec 14–15
- [ ] Phantom connect + unsigned Jupiter exit transaction preparation;
      user reviews and signs — the agent never holds keys.
- [ ] README: add 2–4 screenshots from real-data scans (see shot list).
- [ ] Record and publish the ≤3-minute demo video (script below); check the
      public link plays logged out.
- [ ] Final pass: online demo link, GitHub link, video link, X handle,
      README install steps / `.env.example` / "How CoinGecko API is used" /
      "How Solana is used", CoinGecko attribution visible in UI and README.
- [ ] Submit on the evening of Dec 15; screenshot the confirmation.

## Screenshot shot list (2–4 for README)
1. Portfolio overview: book value vs realizable exit value, demo/live badge.
2. The illiquid position that triggers the alert, with exit discount and the
   dominant-factor reason line.
3. Policy line set in one sentence + agent decision log citing endpoints.
4. Unsigned Jupiter exit transaction prepared for Phantom approval (Dec 14+).

## Demo video script (≤3:00)
- 0:00–0:20 Hook: "Your wallet says $11,376. You can actually exit with
  about $7,589. ExitGuard shows the difference before you need the money."
  (Demo-fixture numbers re-verified 2026-12-12 after native SOL was added
  to the fixture wallet; use live numbers once the key lands and keep demo
  numbers labeled as demo.)
- 0:20–0:50 Paste/connect a Solana wallet; scan runs on CoinGecko Onchain
  data (balances, pools, top holders, top traders).
- 0:50–1:40 Walk the positions: liquid SOL exits at book value; the illiquid
  long-tail position shows a ~76% exit discount — pool depth, holder
  concentration, whale selling, mint authority named as the reasons.
- 1:40–2:15 Set the policy in one sentence; the agent alerts when realizable
  value crosses the line, and the decision log cites the exact endpoints
  behind every number. No model-generated figures.
- 2:15–2:45 Breach → unsigned Jupiter exit transaction prepared → user
  reviews and signs in Phantom. "The agent watches and computes. Signing
  always stays with you."
- 2:45–3:00 Close: what it is, GitHub + demo links, CoinGecko attribution.

## Submission text draft (fill brackets at submit time)
ExitGuard Agent guards Solana long-tail holdings. It computes each
position's realizable exit value — accounting for pool liquidity, sell price
impact, holder concentration, whale selling, and mint/freeze authority —
against its book value, using CoinGecko Onchain wallet, pool, top-holder and
top-trader data as the core input. When realizable value falls below a policy
line the user sets in one sentence, the agent alerts and prepares an unsigned
Jupiter exit transaction for the user to approve in Phantom; it never holds
keys and never signs. Every figure in the decision log is computed
deterministically from cited API responses.

- Live demo: [URL]
- GitHub: [URL]
- Demo video: [URL]
- Team X: [handle]

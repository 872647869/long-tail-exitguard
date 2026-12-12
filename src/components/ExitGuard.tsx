"use client";

import { useState } from "react";
import {
  formatPct,
  formatTokenAmount,
  formatUsd,
  formatUsdRange,
  shortAddress,
} from "@/lib/format";
import { DEFAULT_POLICY_TEXT, DEFAULT_THRESHOLD_PCT } from "@/lib/policy";
import type { ScanResult } from "@/lib/scan";

interface Props {
  initial: ScanResult | null;
  demoAddress: string;
  demoMode: boolean;
}

export default function ExitGuard({ initial, demoAddress, demoMode }: Props) {
  const [address, setAddress] = useState(demoAddress);
  const [policyText, setPolicyText] = useState(DEFAULT_POLICY_TEXT);
  const [thresholdPct, setThresholdPct] = useState(DEFAULT_THRESHOLD_PCT);
  const [result, setResult] = useState<ScanResult | null>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runScan() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address, policyText, thresholdPct }),
      });
      const data = (await res.json()) as ScanResult & { error?: string };
      if (!res.ok) throw new Error(data.error ?? `Scan failed (HTTP ${res.status})`);
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <header className="top">
        <h1>ExitGuard Agent</h1>
        {demoMode && <span className="badge demo">Demo mode — fixture data</span>}
      </header>
      <p className="tagline" style={{ color: "var(--muted)", marginTop: 6 }}>
        Your long-tail bags have a book value. ExitGuard estimates what you
        would actually realize if you sold today — pool liquidity, price
        impact, holder concentration and whale selling included — and alerts
        you when realizable value crosses your policy line. The agent watches
        and computes; signing always stays with you.
      </p>

      <section className="panel">
        <h2>Wallet &amp; policy</h2>
        <div className="controls">
          <label className="field">
            Solana wallet address (read-only)
            <input
              className="mono"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Paste a Solana address"
              spellCheck={false}
            />
          </label>
          <label className="field">
            Exit policy (one sentence)
            <input
              type="text"
              value={policyText}
              onChange={(e) => setPolicyText(e.target.value)}
              placeholder="Alert me if realizable value drops below 70% of book value"
            />
          </label>
          <label className="field">
            Threshold % (fallback)
            <input
              type="number"
              min={0}
              max={100}
              value={thresholdPct}
              onChange={(e) => setThresholdPct(Number(e.target.value))}
            />
          </label>
          <button onClick={runScan} disabled={loading || address.trim() === ""}>
            {loading ? "Scanning…" : "Scan wallet"}
          </button>
          <button
            className="ghost"
            disabled
            title="Phantom connect wiring lands Dec 14; read-only address paste works today."
          >
            Connect Phantom
          </button>
        </div>
        {result && (
          <p className="hint">
            Active policy: {result.policyDescription}
            {result.policy.source === "structured"
              ? " (sentence not recognized — structured threshold used)"
              : ""}
            {" · "}Scanned {new Date(result.scannedAt).toLocaleString()}
            {result.demoMode ? " · fixture data, not live" : ""}
          </p>
        )}
        {error && <p className="error">{error}</p>}
      </section>

      {result ? (
        <>
          <section className="panel">
            <div className="totals">
              <div className="stat">
                <div className="label">
                  Book value{result.totals.skippedCount > 0 ? " (scanned)" : ""}
                </div>
                <div className="value">
                  {formatUsd(result.totals.scannedBookValueUsd)}
                </div>
              </div>
              <div className="stat">
                <div className="label">Est. realizable exit value</div>
                <div className="value">{formatUsd(result.totals.realizableUsd)}</div>
              </div>
              <div className="stat">
                <div className="label">Alerts</div>
                <div className={`value${result.totals.alertCount > 0 ? " danger" : ""}`}>
                  {result.totals.alertCount}
                </div>
              </div>
              <div className="stat">
                <div className="label">Unpriced</div>
                <div className="value">{result.totals.unpricedCount}</div>
              </div>
            </div>
            {result.totals.skippedCount > 0 && (
              <p className="hint">
                Totals cover the {result.totals.scannedCount} scanned
                position(s) only. {result.totals.skippedCount} position(s)
                beyond the scan budget ({formatUsd(result.totals.unscannedBookValueUsd)}{" "}
                priced book) are listed below unscanned; all-priced book value is{" "}
                {formatUsd(result.totals.bookValueUsd)}.
              </p>
            )}
          </section>

          <section className="panel">
            <h2>Holdings — book vs realizable</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Token</th>
                    <th className="num">Balance</th>
                    <th className="num">Book value</th>
                    <th className="num">Realizable (est.)</th>
                    <th className="num">Exit discount</th>
                    <th>Risk</th>
                    <th>Why</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {result.holdings.map((h) => {
                    const discount = h.estimate.exitDiscountPct;
                    return (
                      <tr key={h.tokenAddress} className={h.alert ? "alert-row" : undefined}>
                        <td>
                          <div className="token-symbol">{h.symbol}</div>
                          <div className="token-sub" title={h.tokenAddress}>
                            {h.name} · {shortAddress(h.tokenAddress)}
                          </div>
                        </td>
                        <td className="num">{formatTokenAmount(h.balance)}</td>
                        <td className="num">{formatUsd(h.estimate.bookValueUsd)}</td>
                        <td className="num">
                          {formatUsd(h.estimate.realizableUsd)}
                          <div className="range">
                            {formatUsdRange(
                              h.estimate.realizableLowUsd,
                              h.estimate.realizableHighUsd,
                            )}
                          </div>
                        </td>
                        <td
                          className={`num${
                            discount !== null && discount >= 30
                              ? " discount-high"
                              : discount !== null && discount >= 10
                                ? " discount-mid"
                                : ""
                          }`}
                        >
                          {formatPct(discount)}
                        </td>
                        <td>
                          <div className="badges">
                            {h.estimate.badges.map((badge) => (
                              <span
                                key={badge}
                                className={`badge ${badge === "Liquid" ? "ok" : "risk"}`}
                              >
                                {badge}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="reason">{h.estimate.reason}</td>
                        <td>
                          {h.alert ? (
                            <span className="badge alert">ALERT</span>
                          ) : (
                            <span className="badge ok">OK</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="hint">
              Realizable values are ExitGuard&apos;s own estimate (constant-product
              price impact + risk penalties), not a quote or a guarantee. Market
              data by CoinGecko.
            </p>
          </section>

          <section className="panel">
            <h2>Agent decision log</h2>
            <ul className="log">
              {result.decisions.map((entry, i) => (
                <li key={i} className={entry.kind}>
                  <div className="msg">{entry.message}</div>
                  {entry.citations.length > 0 && (
                    <div className="cites">
                      Sources: {entry.citations.join("  ·  ")}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : (
        <section className="panel">
          <p style={{ margin: 0 }}>
            Paste a Solana wallet address and scan. ExitGuard reads balances,
            pools, holders and traders from CoinGecko and estimates what each
            position would actually realize on exit.
          </p>
        </section>
      )}

      <footer>
        <span>
          Market data by{" "}
          <a href="https://www.coingecko.com" style={{ color: "var(--accent)" }}>
            CoinGecko
          </a>
          . Exit values are ExitGuard estimates, not financial advice.
        </span>
        <span>
          ExitGuard never holds keys and never signs. When an exit is prepared,
          you approve the unsigned Jupiter transaction in Phantom yourself.
        </span>
      </footer>
    </main>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import {
  formatPct,
  formatTokenAmount,
  formatUsd,
  formatUsdRange,
  shortAddress,
} from "@/lib/format";
import {
  EXIT_SLIPPAGE_BPS,
  SOL_DECIMALS,
  baseUnitsToUi,
  buildUnsignedExitTransaction,
  fetchExitQuote,
  toBaseUnits,
  type JupiterQuote,
} from "@/lib/jupiter";
import {
  PHANTOM_INSTALL_URL,
  getPhantomProvider,
  phantomErrorMessage,
  signAndSendUnsignedTransaction,
} from "@/lib/phantom";
import { DEFAULT_POLICY_TEXT, DEFAULT_THRESHOLD_PCT } from "@/lib/policy";
import type { HoldingRow, ScanResult } from "@/lib/scan";

// Native SOL pseudo-mint in CoinGecko balances (mirrors coingecko/client.ts,
// which is server-side and must not be bundled into the browser).
const NATIVE_SOL_MINT = "11111111111111111111111111111111";

interface Props {
  initial: ScanResult | null;
  /** Prefilled wallet: fixture address in demo mode, real example in live. */
  initialAddress: string;
  demoMode: boolean;
}

type ExitStatus = "quoting" | "ready" | "signing" | "sent" | "error";

interface ExitState {
  status: ExitStatus;
  quote?: JupiterQuote;
  swapTransaction?: string;
  lastValidBlockHeight?: number | null;
  /** Wallet the unsigned transaction was built for. */
  forAddress?: string;
  signature?: string;
  error?: string;
}

export default function ExitGuard({ initial, initialAddress, demoMode }: Props) {
  const [address, setAddress] = useState(initialAddress);
  const [policyText, setPolicyText] = useState(DEFAULT_POLICY_TEXT);
  const [thresholdPct, setThresholdPct] = useState(DEFAULT_THRESHOLD_PCT);
  const [result, setResult] = useState<ScanResult | null>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [phantomAddress, setPhantomAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [phantomError, setPhantomError] = useState<string | null>(null);
  const [phantomMissing, setPhantomMissing] = useState(false);

  const [exits, setExits] = useState<Record<string, ExitState>>({});

  // Eager reconnect if the user already trusted this site in Phantom.
  // onlyIfTrusted never prompts.
  useEffect(() => {
    const provider = getPhantomProvider();
    if (!provider) return;
    provider
      .connect({ onlyIfTrusted: true })
      .then(({ publicKey }) => {
        const addr = publicKey.toString();
        setPhantomAddress(addr);
        setAddress(addr);
      })
      .catch(() => {
        /* not trusted yet — the Connect button handles it */
      });
    const onDisconnect = () => setPhantomAddress(null);
    provider.on?.("disconnect", onDisconnect);
    return () => provider.removeListener?.("disconnect", onDisconnect);
  }, []);

  async function connectPhantom() {
    setPhantomError(null);
    const provider = getPhantomProvider();
    if (!provider) {
      setPhantomMissing(true);
      return;
    }
    setPhantomMissing(false);
    setConnecting(true);
    try {
      const { publicKey } = await provider.connect();
      const addr = publicKey.toString();
      setPhantomAddress(addr);
      setAddress(addr);
    } catch (err) {
      setPhantomError(phantomErrorMessage(err));
    } finally {
      setConnecting(false);
    }
  }

  async function disconnectPhantom() {
    const provider = getPhantomProvider();
    try {
      await provider?.disconnect();
    } catch {
      /* local state clears regardless */
    }
    setPhantomAddress(null);
  }

  async function runScan() {
    setLoading(true);
    setError(null);
    setExits({});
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

  // Live mode has no server-rendered scan (it would block first paint for
  // ~10s), so auto-scan the prefilled example wallet once on mount. The
  // visitor sees a genuine live result within seconds instead of an empty
  // page; pasting their own address and clicking Scan takes over from there.
  const autoScannedRef = useRef(false);
  useEffect(() => {
    if (!initial && !autoScannedRef.current) {
      autoScannedRef.current = true;
      void runScan();
    }
    // Mount-only: runScan reads the initial address/policy state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Quote the full position into SOL via Jupiter and build the UNSIGNED
   * swap transaction for the scanned (or connected) wallet. Nothing is
   * signed here; signing is a separate explicit click.
   */
  async function prepareExit(holding: HoldingRow) {
    const amount = toBaseUnits(holding.balance, holding.decimals);
    if (!amount) return;
    const forAddress = phantomAddress ?? result?.address ?? address.trim();
    setExits((prev) => ({
      ...prev,
      [holding.tokenAddress]: { status: "quoting", forAddress },
    }));
    try {
      const quote = await fetchExitQuote(holding.tokenAddress, amount);
      const built = await buildUnsignedExitTransaction(quote, forAddress);
      setExits((prev) => ({
        ...prev,
        [holding.tokenAddress]: {
          status: "ready",
          quote,
          swapTransaction: built.swapTransaction,
          lastValidBlockHeight: built.lastValidBlockHeight,
          forAddress,
        },
      }));
    } catch (err) {
      setExits((prev) => ({
        ...prev,
        [holding.tokenAddress]: {
          status: "error",
          forAddress,
          error: err instanceof Error ? err.message : "Exit preparation failed",
        },
      }));
    }
  }

  /** Explicit user click only: Phantom shows its own approval screen. */
  async function signExit(holding: HoldingRow) {
    const state = exits[holding.tokenAddress];
    if (!state?.swapTransaction) return;
    const provider = getPhantomProvider();
    if (!provider || !phantomAddress) {
      setExits((prev) => ({
        ...prev,
        [holding.tokenAddress]: {
          ...state,
          status: "error",
          error: "Connect Phantom first, then sign.",
        },
      }));
      return;
    }
    const connectedAddress: string = phantomAddress;
    if (state.forAddress && state.forAddress !== connectedAddress) {
      const builtFor: string = state.forAddress;
      setExits((prev) => ({
        ...prev,
        [holding.tokenAddress]: {
          ...state,
          status: "error",
          error: `This transaction was built for ${shortAddress(builtFor)}, but Phantom is connected as ${shortAddress(connectedAddress)}. Re-prepare the exit.`,
        },
      }));
      return;
    }
    setExits((prev) => ({
      ...prev,
      [holding.tokenAddress]: { ...state, status: "signing", error: undefined },
    }));
    try {
      const signature = await signAndSendUnsignedTransaction(
        provider,
        state.swapTransaction,
      );
      setExits((prev) => ({
        ...prev,
        [holding.tokenAddress]: { ...state, status: "sent", signature },
      }));
    } catch (err) {
      setExits((prev) => ({
        ...prev,
        [holding.tokenAddress]: {
          ...state,
          status: "error",
          error: `${phantomErrorMessage(err)} If the quote expired, prepare the exit again for a fresh transaction.`,
        },
      }));
    }
  }

  const alerts = result?.alerts ?? [];

  return (
    <main>
      <header className="top">
        <h1>ExitGuard Agent</h1>
        {demoMode && <span className="badge demo">Demo mode — fixture data</span>}
        {phantomAddress && (
          <span className="badge ok">
            Phantom connected · {shortAddress(phantomAddress)}
          </span>
        )}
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
          <label
            className="field"
            title="Fallback threshold, used only when the policy sentence is not recognized"
          >
            Threshold %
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
          {phantomAddress ? (
            <button className="ghost" onClick={disconnectPhantom}>
              Disconnect {shortAddress(phantomAddress)}
            </button>
          ) : (
            <button
              className="ghost"
              onClick={connectPhantom}
              disabled={connecting}
              title="Read-only connect: ExitGuard sees your public address only."
            >
              {connecting ? "Connecting…" : "Connect Phantom"}
            </button>
          )}
        </div>
        {!demoMode && address === initialAddress && (
          <p className="hint">
            Prefilled with an example long-tail wallet so you can see a live
            scan right away — paste your own address or connect Phantom to
            guard yours.
          </p>
        )}
        {loading && (
          <p className="hint">
            Scanning CoinGecko Onchain data — balances, pools, top holders,
            top traders. Usually under 15 seconds.
          </p>
        )}
        {result && !loading && address.trim() !== result.address && (
          <p className="hint">
            Showing the scan for {shortAddress(result.address)} — click Scan
            wallet to scan the address above.
          </p>
        )}
        {phantomMissing && (
          <p className="hint">
            Phantom wallet not detected in this browser.{" "}
            <a href={PHANTOM_INSTALL_URL} style={{ color: "var(--accent)" }}>
              Install Phantom
            </a>{" "}
            to connect and sign exits — or keep using a read-only address paste.
          </p>
        )}
        {phantomError && <p className="error">{phantomError}</p>}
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

      {result && alerts.length > 0 && (
        <section className="panel alert-banner" role="alert">
          <h2>
            ⚠ {alerts.length} position{alerts.length === 1 ? "" : "s"} breach
            {alerts.length === 1 ? "es" : ""} your policy line
          </h2>
          <p className="hint" style={{ marginTop: 0 }}>
            {result.policyDescription}. ExitGuard can prepare an unsigned
            Jupiter exit for each — you review and sign in Phantom.
          </p>
          <ul className="alert-list">
            {alerts.map((a) => (
              <li key={a.tokenAddress}>
                <strong>{a.symbol}</strong> — book {formatUsd(a.bookValueUsd)},
                est. realizable {formatUsd(a.realizableUsd)}
                {a.exitDiscountPct !== null
                  ? ` (exit discount ${formatPct(a.exitDiscountPct)})`
                  : " (unpriced)"}
                . {a.message}
              </li>
            ))}
          </ul>
        </section>
      )}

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
                    <th>Exit</th>
                  </tr>
                </thead>
                <tbody>
                  {result.holdings.length === 0 && (
                    <tr>
                      <td colSpan={9} className="hint">
                        No positions returned for this wallet — it may be
                        empty, or CoinGecko has no balances for it yet.
                      </td>
                    </tr>
                  )}
                  {result.holdings.map((h) => {
                    const discount = h.estimate.exitDiscountPct;
                    const exit = exits[h.tokenAddress];
                    const canExit =
                      h.tokenAddress !== NATIVE_SOL_MINT &&
                      toBaseUnits(h.balance, h.decimals) !== null;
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
                          ) : h.estimate.badges.includes("Not scanned") ? (
                            <span className="badge risk">Not scanned</span>
                          ) : (
                            <span className="badge ok">OK</span>
                          )}
                        </td>
                        <td>
                          {canExit ? (
                            <button
                              className={h.alert ? "small" : "ghost small"}
                              onClick={() => prepareExit(h)}
                              disabled={
                                exit?.status === "quoting" ||
                                exit?.status === "signing"
                              }
                              title="Quote the full position into SOL on Jupiter and build an unsigned transaction. Nothing is signed until you approve in Phantom."
                            >
                              {exit?.status === "quoting"
                                ? "Quoting…"
                                : "Prepare exit"}
                            </button>
                          ) : (
                            <span className="hint">
                              {h.tokenAddress === NATIVE_SOL_MINT
                                ? "Already SOL"
                                : "Decimals unknown"}
                            </span>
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
              data by CoinGecko. Prepared exits use a live Jupiter quote.
            </p>

            {result.holdings
              .filter((h) => exits[h.tokenAddress])
              .map((h) => {
                const exit = exits[h.tokenAddress];
                const quote = exit.quote;
                return (
                  <div className="exit-panel" key={h.tokenAddress}>
                    <h3>
                      Exit {h.symbol} → SOL
                      {exit.status === "ready" && (
                        <span className="badge demo" style={{ marginLeft: 8 }}>
                          Unsigned — awaiting your signature
                        </span>
                      )}
                      {exit.status === "sent" && (
                        <span className="badge ok" style={{ marginLeft: 8 }}>
                          Sent
                        </span>
                      )}
                    </h3>
                    {exit.status === "quoting" && (
                      <p className="hint">
                        Quoting {formatTokenAmount(h.balance)} {h.symbol} on
                        Jupiter and building the unsigned transaction…
                      </p>
                    )}
                    {quote && (
                      <ul className="exit-facts">
                        <li>
                          You sell:{" "}
                          <strong>
                            {formatTokenAmount(h.balance)} {h.symbol}
                          </strong>{" "}
                          (full position, book {formatUsd(h.estimate.bookValueUsd)})
                        </li>
                        <li>
                          Expected out:{" "}
                          <strong>
                            {baseUnitsToUi(quote.outAmount, SOL_DECIMALS).toFixed(6)}{" "}
                            SOL
                          </strong>{" "}
                          · minimum after {(EXIT_SLIPPAGE_BPS / 100).toFixed(1)}%
                          slippage:{" "}
                          {baseUnitsToUi(
                            quote.otherAmountThreshold,
                            SOL_DECIMALS,
                          ).toFixed(6)}{" "}
                          SOL
                        </li>
                        <li>
                          Jupiter price impact:{" "}
                          <strong>
                            {(quote.priceImpactFraction * 100).toFixed(2)}%
                          </strong>{" "}
                          · route:{" "}
                          {quote.route
                            .map((r) => `${r.label} ${r.percent}%`)
                            .join(" + ") || "direct"}
                        </li>
                        <li>
                          Built for wallet {shortAddress(exit.forAddress ?? "")}
                          {exit.lastValidBlockHeight
                            ? ` · valid until block ${exit.lastValidBlockHeight.toLocaleString("en-US")}`
                            : ""}
                          . Quotes expire in about a minute — sign promptly or
                          re-prepare.
                        </li>
                      </ul>
                    )}
                    {exit.status === "ready" && (
                      <>
                        <p className="hint">
                          This transaction is unsigned. ExitGuard never holds
                          keys and cannot move your funds — only your Phantom
                          approval executes it.
                          {!phantomAddress &&
                            " Connect Phantom (as the wallet above) to sign."}
                        </p>
                        <button
                          onClick={() => signExit(h)}
                          disabled={!phantomAddress}
                        >
                          Review &amp; sign in Phantom
                        </button>
                      </>
                    )}
                    {exit.status === "signing" && (
                      <p className="hint">Waiting for Phantom approval…</p>
                    )}
                    {exit.status === "sent" && exit.signature && (
                      <p className="hint">
                        Transaction sent:{" "}
                        <a
                          href={`https://solscan.io/tx/${exit.signature}`}
                          style={{ color: "var(--accent)" }}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {shortAddress(exit.signature)}
                        </a>
                      </p>
                    )}
                    {exit.error && <p className="error">{exit.error}</p>}
                  </div>
                );
              })}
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
            Connect Phantom or paste a Solana wallet address and scan.
            ExitGuard reads balances, pools, holders and traders from
            CoinGecko and estimates what each position would actually realize
            on exit.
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

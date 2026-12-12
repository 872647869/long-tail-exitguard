/**
 * Watch-mode diffing: compare consecutive scans of the same wallet and
 * report what changed — new policy breaches, cleared breaches, and the
 * realizable-value delta. Pure and deterministic; the watching itself
 * runs in the browser tab (interval re-scans while the tab is open),
 * never on a server with custody of anything.
 */

export interface WatchAlertRef {
  tokenAddress: string;
  symbol: string;
}

/** The slice of a scan result watch diffing needs. */
export interface WatchSnapshot {
  scannedAt: string;
  /** Scanned book value (same coverage as realizableUsd). */
  bookUsd: number;
  realizableUsd: number;
  alerts: WatchAlertRef[];
}

export interface WatchDiff {
  /** Breaching now, not breaching on the previous scan. */
  newBreaches: WatchAlertRef[];
  /** Breaching on the previous scan, clear now. */
  clearedBreaches: WatchAlertRef[];
  /** Realizable change since the previous scan (USD, signed). */
  realizableDeltaUsd: number;
  bookDeltaUsd: number;
}

/** One line in the watch log (newest first in the UI). */
export interface WatchLogEntry {
  at: string;
  bookUsd: number;
  realizableUsd: number;
  alertCount: number;
  /** Symbols that newly breached on this scan (empty on baseline). */
  newBreaches: string[];
  clearedBreaches: string[];
  /** Null on the baseline entry (nothing to diff against). */
  realizableDeltaUsd: number | null;
  note: string;
}

export function diffWatch(
  prev: WatchSnapshot,
  next: WatchSnapshot,
): WatchDiff {
  const prevByToken = new Map(prev.alerts.map((a) => [a.tokenAddress, a]));
  const nextByToken = new Map(next.alerts.map((a) => [a.tokenAddress, a]));
  return {
    newBreaches: next.alerts.filter((a) => !prevByToken.has(a.tokenAddress)),
    clearedBreaches: prev.alerts.filter(
      (a) => !nextByToken.has(a.tokenAddress),
    ),
    realizableDeltaUsd: next.realizableUsd - prev.realizableUsd,
    bookDeltaUsd: next.bookUsd - prev.bookUsd,
  };
}

export function watchLogEntry(
  snapshot: WatchSnapshot,
  diff: WatchDiff | null,
): WatchLogEntry {
  const parts: string[] = [];
  if (diff === null) {
    parts.push("Watch baseline established.");
  } else {
    if (diff.newBreaches.length > 0) {
      parts.push(
        `New breach: ${diff.newBreaches.map((a) => a.symbol).join(", ")}.`,
      );
    }
    if (diff.clearedBreaches.length > 0) {
      parts.push(
        `Cleared: ${diff.clearedBreaches.map((a) => a.symbol).join(", ")}.`,
      );
    }
    if (diff.newBreaches.length === 0 && diff.clearedBreaches.length === 0) {
      parts.push("No breach changes.");
    }
  }
  return {
    at: snapshot.scannedAt,
    bookUsd: snapshot.bookUsd,
    realizableUsd: snapshot.realizableUsd,
    alertCount: snapshot.alerts.length,
    newBreaches: diff?.newBreaches.map((a) => a.symbol) ?? [],
    clearedBreaches: diff?.clearedBreaches.map((a) => a.symbol) ?? [],
    realizableDeltaUsd: diff?.realizableDeltaUsd ?? null,
    note: parts.join(" "),
  };
}

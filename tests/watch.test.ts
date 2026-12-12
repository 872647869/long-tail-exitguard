import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  diffWatch,
  watchLogEntry,
  type WatchSnapshot,
} from "../src/lib/watch";

function snapshot(
  alerts: Array<[string, string]>,
  bookUsd = 400,
  realizableUsd = 300,
): WatchSnapshot {
  return {
    scannedAt: "2026-12-12T12:00:00.000Z",
    bookUsd,
    realizableUsd,
    alerts: alerts.map(([tokenAddress, symbol]) => ({ tokenAddress, symbol })),
  };
}

describe("diffWatch", () => {
  it("reports new and cleared breaches by token address", () => {
    const prev = snapshot([
      ["MintA", "AAA"],
      ["MintB", "BBB"],
    ]);
    const next = snapshot(
      [
        ["MintB", "BBB"],
        ["MintC", "CCC"],
      ],
      380,
      250,
    );
    const diff = diffWatch(prev, next);
    assert.deepEqual(
      diff.newBreaches.map((a) => a.symbol),
      ["CCC"],
    );
    assert.deepEqual(
      diff.clearedBreaches.map((a) => a.symbol),
      ["AAA"],
    );
    assert.equal(diff.realizableDeltaUsd, -50);
    assert.equal(diff.bookDeltaUsd, -20);
  });

  it("same symbol at a different mint counts as new + cleared", () => {
    const prev = snapshot([["MintOld", "PEPE"]]);
    const next = snapshot([["MintNew", "PEPE"]]);
    const diff = diffWatch(prev, next);
    assert.equal(diff.newBreaches.length, 1);
    assert.equal(diff.clearedBreaches.length, 1);
  });

  it("no changes means empty diff and zero delta", () => {
    const s = snapshot([["MintA", "AAA"]]);
    const diff = diffWatch(s, s);
    assert.deepEqual(diff.newBreaches, []);
    assert.deepEqual(diff.clearedBreaches, []);
    assert.equal(diff.realizableDeltaUsd, 0);
  });

  it("first breach from a clean baseline is new", () => {
    const diff = diffWatch(snapshot([]), snapshot([["MintA", "AAA"]]));
    assert.deepEqual(
      diff.newBreaches.map((a) => a.symbol),
      ["AAA"],
    );
    assert.deepEqual(diff.clearedBreaches, []);
  });
});

describe("watchLogEntry", () => {
  it("baseline entry has no delta and says so", () => {
    const entry = watchLogEntry(snapshot([["MintA", "AAA"]]), null);
    assert.equal(entry.realizableDeltaUsd, null);
    assert.equal(entry.alertCount, 1);
    assert.match(entry.note, /baseline/);
    assert.deepEqual(entry.newBreaches, []);
  });

  it("change entry names new and cleared symbols", () => {
    const prev = snapshot([["MintA", "AAA"]]);
    const next = snapshot([["MintC", "CCC"]], 400, 280);
    const entry = watchLogEntry(next, diffWatch(prev, next));
    assert.deepEqual(entry.newBreaches, ["CCC"]);
    assert.deepEqual(entry.clearedBreaches, ["AAA"]);
    assert.equal(entry.realizableDeltaUsd, -20);
    assert.match(entry.note, /New breach: CCC/);
    assert.match(entry.note, /Cleared: AAA/);
  });

  it("quiet entry reports no breach changes", () => {
    const s = snapshot([]);
    const entry = watchLogEntry(s, diffWatch(s, s));
    assert.match(entry.note, /No breach changes/);
  });
});

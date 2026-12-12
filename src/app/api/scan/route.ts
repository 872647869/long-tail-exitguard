import { NextResponse } from "next/server";
import {
  DEFAULT_DUST_FLOOR_USD,
  DEFAULT_POLICY_TEXT,
  DEFAULT_THRESHOLD_PCT,
} from "@/lib/policy";
import { scanWallet } from "@/lib/scan";

export const dynamic = "force-dynamic";
// A live scan fans out to ~60-100 CoinGecko calls; allow time for it.
export const maxDuration = 60;

// Solana addresses are base58, 32-44 chars (demo fixture address included).
const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const input = (body ?? {}) as Record<string, unknown>;
  const address = typeof input.address === "string" ? input.address.trim() : "";
  if (!ADDRESS_RE.test(address)) {
    return NextResponse.json(
      { error: "Enter a valid Solana wallet address (base58, 32-44 chars)." },
      { status: 400 },
    );
  }
  const policyText =
    typeof input.policyText === "string" && input.policyText.trim() !== ""
      ? input.policyText
      : DEFAULT_POLICY_TEXT;
  const thresholdPct =
    typeof input.thresholdPct === "number" && Number.isFinite(input.thresholdPct)
      ? Math.min(100, Math.max(0, input.thresholdPct))
      : DEFAULT_THRESHOLD_PCT;
  const dustFloorUsd =
    typeof input.dustFloorUsd === "number" && Number.isFinite(input.dustFloorUsd)
      ? Math.min(1_000_000, Math.max(0, input.dustFloorUsd))
      : DEFAULT_DUST_FLOOR_USD;

  try {
    const result = await scanWallet(address, policyText, thresholdPct, dustFloorUsd);
    return NextResponse.json(result);
  } catch (err) {
    // Never leak the API key or upstream internals to the browser.
    const message =
      err instanceof Error && err.message.includes("HTTP")
        ? "CoinGecko request failed. Check the API key and try again."
        : "Scan failed. Please try again.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

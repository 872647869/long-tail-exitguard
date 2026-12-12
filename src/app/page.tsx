import ExitGuard from "@/components/ExitGuard";
import {
  DEMO_WALLET_ADDRESS,
  EXAMPLE_WALLET_ADDRESS,
  isDemoMode,
} from "@/lib/coingecko/client";
import { DEFAULT_POLICY_TEXT, DEFAULT_THRESHOLD_PCT } from "@/lib/policy";
import { scanWallet, type ScanResult } from "@/lib/scan";

// The scan depends on the COINGECKO_API_KEY env var (demo vs live mode),
// so render per-request rather than at build time.
export const dynamic = "force-dynamic";

export default async function Page() {
  const demoMode = isDemoMode();
  // In demo mode, pre-render the fixture holdings so the table is visible
  // immediately. In live mode, prefill a real example long-tail wallet and
  // let the client auto-scan it on mount: the page paints instantly, then
  // fills with a genuine live scan instead of greeting judges with an
  // empty state (or an error from scanning the fixture address).
  let initial: ScanResult | null = null;
  if (demoMode) {
    initial = await scanWallet(
      DEMO_WALLET_ADDRESS,
      DEFAULT_POLICY_TEXT,
      DEFAULT_THRESHOLD_PCT,
    );
  }
  return (
    <ExitGuard
      initial={initial}
      initialAddress={demoMode ? DEMO_WALLET_ADDRESS : EXAMPLE_WALLET_ADDRESS}
      demoMode={demoMode}
    />
  );
}

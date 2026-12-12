import ExitGuard from "@/components/ExitGuard";
import { DEMO_WALLET_ADDRESS, isDemoMode } from "@/lib/coingecko/client";
import { DEFAULT_POLICY_TEXT, DEFAULT_THRESHOLD_PCT } from "@/lib/policy";
import { scanWallet, type ScanResult } from "@/lib/scan";

// The scan depends on the COINGECKO_API_KEY env var (demo vs live mode),
// so render per-request rather than at build time.
export const dynamic = "force-dynamic";

export default async function Page() {
  const demoMode = isDemoMode();
  // In demo mode, pre-render the fixture holdings so the table is visible
  // immediately. In live mode, wait for the user to paste a real address.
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
      demoAddress={DEMO_WALLET_ADDRESS}
      demoMode={demoMode}
    />
  );
}

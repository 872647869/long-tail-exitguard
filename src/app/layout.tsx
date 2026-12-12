import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://long-tail-exitguard.vercel.app"),
  title: "ExitGuard Agent — Solana long-tail exit guard",
  description:
    "Computes realizable exit value vs book value for Solana long-tail holdings, alerts against your policy line, and prepares unsigned Jupiter exit transactions for your approval.",
  openGraph: {
    title: "ExitGuard Agent — Solana long-tail exit guard",
    description:
      "Your wallet's book value is not what you can exit with. ExitGuard estimates realizable exit value from CoinGecko Onchain data, alerts against your policy line, and prepares unsigned Jupiter exits you sign yourself.",
    url: "https://long-tail-exitguard.vercel.app",
    siteName: "ExitGuard Agent",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "ExitGuard Agent — Solana long-tail exit guard",
    description:
      "Realizable exit value vs book value for Solana long-tail holdings, powered by CoinGecko Onchain data. The agent watches and computes; signing always stays with you.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

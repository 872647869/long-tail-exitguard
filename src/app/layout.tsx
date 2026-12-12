import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ExitGuard Agent — Solana long-tail exit guard",
  description:
    "Computes realizable exit value vs book value for Solana long-tail holdings, alerts against your policy line, and prepares unsigned Jupiter exit transactions for your approval.",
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

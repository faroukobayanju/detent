import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Detent — Post-Quantum Treasury & Blind ZK Smart Accounts on Stellar",
  description:
    "Institutional smart-account treasury on Stellar Protocol 30 (Bell): memo-less CAP-84 W… virtual IBANs, Protocol 25 BN254 Groth16 blind spending policies, and FIPS 204 ML-DSA-65 custody with a live Quantum Canary circuit breaker.",
  icons: {
    icon: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body>{children}</body>
    </html>
  );
}

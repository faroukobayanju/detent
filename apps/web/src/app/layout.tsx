import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BellVault — Protocol 30 Virtual IBANs & Post-Quantum Treasury",
  description:
    "One Soroban smart contract. Unlimited memo-less CAP-84 W... deposit addresses, policy-capped delegated ops, and FIPS 204 ML-DSA-65 post-quantum master custody on Stellar Protocol 30.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

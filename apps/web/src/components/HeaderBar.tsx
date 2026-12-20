"use client";

import {
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  Lock,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { formatXlm, shortAddr, stellarExpertContractUrl } from "@/lib/format";
import type { BrowserWalletInfo, SandboxSession } from "@/lib/wallet";

export type ConsoleTab = "ibans" | "policies" | "blind" | "redteam" | "inspector";

interface HeaderBarProps {
  vaultId: string;
  isDemoVault: boolean;
  balanceStroops: bigint;
  isFrozen: boolean;
  isQuantumEmergency: boolean;
  loading: boolean;
  sandbox: SandboxSession | null;
  provisioning: string | null;
  browserWallet: BrowserWalletInfo | null;
  onRefresh: () => void;
  onLaunchSandbox: () => void;
  onSwitchToDemo: () => void;
  onSwitchToSandbox: () => void;
  onConnectWallet: () => void;
  onJumpToLab: () => void;
}

export function HeaderBar({
  vaultId,
  isDemoVault,
  balanceStroops,
  isFrozen,
  isQuantumEmergency,
  loading,
  sandbox,
  provisioning,
  browserWallet,
  onRefresh,
  onLaunchSandbox,
  onSwitchToDemo,
  onSwitchToSandbox,
  onConnectWallet,
  onJumpToLab,
}: HeaderBarProps) {
  const statusBadge = isQuantumEmergency ? (
    <span className="dt-badge dt-badge-orange font-mono-tabular">
      <AlertTriangle className="h-3 w-3" />
      Q-DAY · PQ-ONLY
    </span>
  ) : isFrozen ? (
    <span className="dt-badge dt-badge-orange">
      <Lock className="h-3 w-3" />
      Frozen
    </span>
  ) : (
    <span className="dt-badge dt-badge-green">
      <span
        className="h-1.5 w-1.5 rounded-full status-dot-live"
        style={{ backgroundColor: "var(--accent-green)" }}
      />
      PQ Ready
    </span>
  );

  return (
    <div className="w-full">
      {/* Top announcement strip — solid phosphor green (#7fee64) with #040804 text */}
      <div
        className="w-full px-4 py-1.5 text-center text-[11px] sm:text-xs font-medium"
        style={{ backgroundColor: "var(--accent-green)", color: "var(--bg-canvas)" }}
      >
        <div className="mx-auto flex max-w-6xl items-center justify-center gap-2 flex-wrap">
          <span>
            Live on Stellar Protocol 30 (&quot;Bell&quot;) Testnet — CAP-84 W… IBANs · BN254 Groth16 · FIPS 204 ML-DSA-65 Canary
          </span>
          <button
            type="button"
            onClick={onJumpToLab}
            className="inline-flex items-center gap-1 underline underline-offset-2 font-semibold cursor-pointer"
          >
            Run 60s Proof Lab
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Compact sticky translucent navbar */}
      <header
        className="sticky top-0 z-40 border-b"
        style={{
          backgroundColor: "var(--bg-surface-glass)",
          backdropFilter: "blur(12px)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/logo-mark.svg"
              alt="Detent"
              width={26}
              height={26}
              className="h-[26px] w-[26px] shrink-0"
            />
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="text-[15px] font-medium tracking-[-0.02em]"
                style={{ color: "var(--text-primary)" }}
              >
                Detent
              </span>
              <a
                href={stellarExpertContractUrl(vaultId)}
                target="_blank"
                rel="noreferrer"
                className="hidden md:inline-flex items-center gap-1 font-mono-tabular text-[11px] transition-colors hover:text-white"
                style={{ color: "var(--text-muted)" }}
                title={vaultId}
              >
                {shortAddr(vaultId, 5, 4)}
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
              <div className="hidden sm:inline-flex">{statusBadge}</div>
            </div>
          </div>

          {/* Center vault switcher (desktop) */}
          {sandbox && (
            <div
              className="hidden lg:inline-flex items-center rounded-full border p-0.5 text-xs"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--bg-elevated)",
              }}
            >
              <button
                type="button"
                onClick={onSwitchToDemo}
                className="rounded-full px-3 py-1 font-medium transition-colors cursor-pointer"
                style={{
                  backgroundColor: isDemoVault ? "var(--bg-interactive-hover)" : "transparent",
                  color: isDemoVault ? "var(--text-primary)" : "var(--text-muted)",
                }}
              >
                Demo Vault
              </button>
              <button
                type="button"
                onClick={onSwitchToSandbox}
                className="rounded-full px-3 py-1 font-medium transition-colors cursor-pointer"
                style={{
                  backgroundColor: !isDemoVault ? "var(--bg-interactive-hover)" : "transparent",
                  color: !isDemoVault ? "var(--text-primary)" : "var(--text-muted)",
                }}
              >
                My Sandbox
              </button>
            </div>
          )}

          {/* Right actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div
              className="hidden md:flex items-center rounded-full border px-2.5 py-1 text-[11px] font-mono-tabular"
              style={{
                borderColor: "var(--border-hairline)",
                backgroundColor: "var(--bg-elevated)",
                color: "var(--text-secondary)",
              }}
            >
              {formatXlm(balanceStroops)} XLM
            </div>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="dt-btn dt-btn-ghost dt-btn-sm"
              aria-label="Sync on-chain vault state"
              title="Sync on-chain state"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Sync</span>
            </button>

            <button
              type="button"
              onClick={onConnectWallet}
              className="hidden sm:inline-flex dt-btn dt-btn-ghost dt-btn-sm"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>
                {browserWallet ? shortAddr(browserWallet.publicKey, 4, 3) : "Varial"}
              </span>
            </button>

            <button
              type="button"
              onClick={onLaunchSandbox}
              disabled={Boolean(provisioning)}
              data-state={provisioning ? "loading" : "default"}
              className="dt-btn dt-btn-primary dt-btn-sm"
            >
              {provisioning ? (
                <>
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  <span className="hidden sm:inline">Deploying…</span>
                  <span className="sm:hidden">…</span>
                </>
              ) : (
                <>
                  <span className="hidden sm:inline">
                    {sandbox ? "New Sandbox" : "Launch Sandbox"}
                  </span>
                  <span className="sm:hidden">Sandbox</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Compact mobile-only secondary status/switcher row when needed */}
        <div
          className="flex lg:hidden items-center justify-between gap-2 border-t px-4 py-1.5 text-[11px]"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="sm:hidden">{statusBadge}</span>
            <span className="font-mono-tabular truncate" style={{ color: "var(--text-secondary)" }}>
              {formatXlm(balanceStroops)} XLM · {shortAddr(vaultId, 4, 4)}
            </span>
          </div>
          {sandbox && (
            <div className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onSwitchToDemo}
                className="rounded-full px-2 py-0.5 font-medium cursor-pointer"
                style={{
                  backgroundColor: isDemoVault ? "var(--bg-interactive-hover)" : "transparent",
                  color: isDemoVault ? "var(--text-primary)" : "var(--text-muted)",
                }}
              >
                Demo
              </button>
              <button
                type="button"
                onClick={onSwitchToSandbox}
                className="rounded-full px-2 py-0.5 font-medium cursor-pointer"
                style={{
                  backgroundColor: !isDemoVault ? "var(--bg-interactive-hover)" : "transparent",
                  color: !isDemoVault ? "var(--text-primary)" : "var(--text-muted)",
                }}
              >
                Sandbox
              </button>
            </div>
          )}
        </div>
      </header>
    </div>
  );
}

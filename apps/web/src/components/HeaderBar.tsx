"use client";

import {
  AlertTriangle,
  ExternalLink,
  EyeOff,
  FlaskConical,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { shortAddr, stellarExpertContractUrl } from "@/lib/format";
import type { BrowserWalletInfo, SandboxSession } from "@/lib/wallet";

export type ConsoleTab = "ibans" | "policies" | "blind" | "redteam" | "inspector";

interface HeaderBarProps {
  activeTab: ConsoleTab;
  onSelectTab: (tab: ConsoleTab) => void;
  vaultId: string;
  isDemoVault: boolean;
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
}

const TABS: Array<{ id: ConsoleTab; label: string }> = [
  { id: "ibans", label: "Virtual IBANs (W…)" },
  { id: "policies", label: "Delegated Policies" },
  { id: "blind", label: "ZK Blind Policy" },
  { id: "redteam", label: "60s Red-Team Lab" },
  { id: "inspector", label: "Protocol Inspector" },
];

export function HeaderBar({
  activeTab,
  onSelectTab,
  vaultId,
  isDemoVault,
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
}: HeaderBarProps) {
  return (
    <header
      className="sticky top-0 z-30 border-b"
      style={{
        backgroundColor: "var(--color-surface)",
        borderColor: "var(--color-border)",
      }}
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
              style={{
                backgroundColor: "var(--color-accent)",
                color: "var(--color-accent-ink)",
              }}
            >
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight">BellVault</h1>
                <span
                  className="font-mono-tabular rounded px-1.5 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: "var(--color-pq-soft)",
                    color: "var(--color-pq)",
                  }}
                >
                  Protocol 30 · Bell
                </span>
                {isQuantumEmergency && (
                  <span
                    className="font-mono-tabular inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold"
                    style={{
                      backgroundColor: "var(--color-danger-soft)",
                      borderColor: "var(--color-danger)",
                      color: "var(--color-danger)",
                    }}
                  >
                    <AlertTriangle className="h-3 w-3" />
                    Q-DAY · PQ-ONLY MODE
                  </span>
                )}
                {isFrozen ? (
                  <span
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: "var(--color-danger-soft)",
                      color: "var(--color-danger)",
                    }}
                  >
                    <Lock className="h-3 w-3" />
                    Vault Frozen
                  </span>
                ) : (
                  <span
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: "var(--color-success-soft)",
                      color: "var(--color-success)",
                    }}
                  >
                    Active
                  </span>
                )}
              </div>
              <div
                className="mt-0.5 flex flex-wrap items-center gap-2 text-xs"
                style={{ color: "var(--color-muted)" }}
              >
                <a
                  href={stellarExpertContractUrl(vaultId)}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono-tabular inline-flex items-center gap-1 hover:underline"
                  style={{ color: "var(--color-ink-2)" }}
                >
                  {shortAddr(vaultId, 7, 7)}
                  <ExternalLink className="h-3 w-3" />
                </a>
                <span>·</span>
                <span>{isDemoVault ? "Pre-Seeded Testnet Vault" : "Your Sandbox Vault"}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sandbox && (
              <div
                className="inline-flex rounded-md border p-0.5 text-xs"
                style={{
                  borderColor: "var(--color-border-strong)",
                  backgroundColor: "var(--color-surface-2)",
                }}
              >
                <button
                  type="button"
                  onClick={onSwitchToDemo}
                  className="rounded px-2.5 py-1 font-medium transition-colors"
                  style={{
                    backgroundColor: isDemoVault ? "var(--color-surface)" : "transparent",
                    color: isDemoVault ? "var(--color-ink)" : "var(--color-muted)",
                  }}
                >
                  Demo Vault
                </button>
                <button
                  type="button"
                  onClick={onSwitchToSandbox}
                  className="rounded px-2.5 py-1 font-medium transition-colors"
                  style={{
                    backgroundColor: !isDemoVault ? "var(--color-surface)" : "transparent",
                    color: !isDemoVault ? "var(--color-ink)" : "var(--color-muted)",
                  }}
                >
                  My Sandbox
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="bv-btn bv-btn-secondary"
              aria-label="Refresh on-chain vault state"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Sync</span>
            </button>

            <button
              type="button"
              onClick={onConnectWallet}
              className="bv-btn bv-btn-secondary"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>
                {browserWallet ? shortAddr(browserWallet.publicKey, 4, 4) : "Varial / Freighter"}
              </span>
            </button>

            <button
              type="button"
              onClick={onLaunchSandbox}
              disabled={Boolean(provisioning)}
              data-state={provisioning ? "loading" : "default"}
              className="bv-btn bv-btn-primary"
            >
              {provisioning ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{sandbox ? "New Sandbox Vault" : "Launch Sandbox Vault"}</span>
            </button>
          </div>
        </div>

        <nav
          className="flex gap-1 overflow-x-auto pb-0"
          aria-label="Treasury Console Sections"
        >
          {TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTab(t.id)}
                className="relative inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2.5 text-sm font-medium transition-colors"
                style={{
                  color: active ? "var(--color-accent)" : "var(--color-muted)",
                  borderBottom: active
                    ? "2px solid var(--color-accent)"
                    : "2px solid transparent",
                }}
              >
                {t.id === "blind" && <EyeOff className="h-3.5 w-3.5" />}
                {t.id === "redteam" && <FlaskConical className="h-3.5 w-3.5" />}
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

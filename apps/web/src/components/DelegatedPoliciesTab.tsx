"use client";

import { useState } from "react";
import { Ban, ExternalLink, KeyRound, Lock, Send, Unlock } from "lucide-react";
import {
  BellVaultClient,
  TESTNET_RPC_URL,
  TESTNET_XLM_SAC,
  type OnChainDelegatePolicy,
  type OnChainSpendWindow,
} from "@bellvault/sdk";
import {
  formatXlm,
  parseXlmToStroops,
  shortAddr,
  stellarExpertTxUrl,
} from "@/lib/format";
import { getSandboxKeys, type SandboxSession } from "@/lib/wallet";

interface DelegatedPoliciesTabProps {
  vaultId: string;
  isFrozen: boolean;
  delegates: OnChainDelegatePolicy[];
  spendWindows: Record<string, OnChainSpendWindow>;
  sandbox: SandboxSession | null;
  isOwnSandboxVault: boolean;
  onRefresh: () => Promise<void>;
  onLaunchSandbox: () => void;
}

export function DelegatedPoliciesTab({
  vaultId,
  isFrozen,
  delegates,
  spendWindows,
  sandbox,
  isOwnSandboxVault,
  onRefresh,
  onLaunchSandbox,
}: DelegatedPoliciesTabProps) {
  const [payoutAmount, setPayoutAmount] = useState("15");
  const [payoutRecipient, setPayoutRecipient] = useState(sandbox?.vendorPublic ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string; tx?: string } | null>(null);

  const runPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sandbox || !isOwnSandboxVault) return;
    setFeedback(null);
    setBusy("payout");
    try {
      const target = payoutRecipient.trim() || sandbox.vendorPublic;
      const amount = parseXlmToStroops(payoutAmount);
      const { payer, opsBot } = getSandboxKeys(sandbox);
      const client = new BellVaultClient(vaultId, TESTNET_RPC_URL);
      const res = await client.executeDelegatedPayout(
        payer,
        opsBot,
        TESTNET_XLM_SAC,
        target,
        amount,
      );
      setFeedback({
        kind: "ok",
        text: `Ops Bot payout (${payoutAmount} XLM) authorized on-chain by __check_auth.`,
        tx: res.hash,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(null);
    }
  };

  const toggleFreeze = async () => {
    if (!sandbox || !isOwnSandboxVault) return;
    setFeedback(null);
    setBusy("freeze");
    try {
      const { payer, pqSecretKey } = getSandboxKeys(sandbox);
      const client = new BellVaultClient(vaultId, TESTNET_RPC_URL);
      const next = !isFrozen;
      const res = await client.setFrozen(payer, pqSecretKey, next);
      setFeedback({
        kind: "ok",
        text: `${next ? "Emergency Freeze activated" : "Vault unfrozen"} via ${res.mlDsaSignature?.length ?? 3309}B FIPS 204 ML-DSA-65 signature.`,
        tx: res.hash,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRevoke = async (signer: string) => {
    if (!sandbox || !isOwnSandboxVault) return;
    setFeedback(null);
    setBusy(`revoke-${signer}`);
    try {
      const { payer, pqSecretKey } = getSandboxKeys(sandbox);
      const client = new BellVaultClient(vaultId, TESTNET_RPC_URL);
      const res = await client.revokeDelegate(payer, pqSecretKey, signer);
      setFeedback({
        kind: "ok",
        text: `Revoked delegate ${shortAddr(signer)} using 3,309B ML-DSA-65 master signature.`,
        tx: res.hash,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className="rounded-lg border px-4 py-3 text-sm"
          style={{
            backgroundColor:
              feedback.kind === "ok" ? "var(--color-success-soft)" : "var(--color-danger-soft)",
            borderColor:
              feedback.kind === "ok" ? "var(--color-success)" : "var(--color-danger)",
            color: feedback.kind === "ok" ? "var(--color-success)" : "var(--color-danger)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{feedback.text}</span>
            {feedback.tx && (
              <a
                href={stellarExpertTxUrl(feedback.tx)}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tabular inline-flex items-center gap-1 underline"
              >
                {shortAddr(feedback.tx, 8, 8)}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Master Post-Quantum Control Banner */}
      <section className="bv-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">Master Post-Quantum Root Policy Control</h2>
            <span
              className="font-mono-tabular rounded px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: "var(--color-pq-soft)",
                color: "var(--color-pq)",
              }}
            >
              ML-DSA-65 · 1,952B PK · 3,309B SIG
            </span>
          </div>
          <p className="text-xs" style={{ color: "var(--color-muted)" }}>
            All vault admin actions (`set_delegate`, `revoke_delegate`, `set_frozen`, `rotate_pq_root`, `upgrade`) reject delegated signers with `SelfCallRequiresMaster (#14)`.
          </p>
        </div>

        {isOwnSandboxVault ? (
          <button
            type="button"
            onClick={toggleFreeze}
            disabled={Boolean(busy)}
            className={`bv-btn ${isFrozen ? "bv-btn-primary" : "bv-btn-danger"}`}
          >
            {isFrozen ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            <span>
              {busy === "freeze"
                ? "Signing 3,309B ML-DSA-65…"
                : isFrozen
                  ? "Unfreeze Vault (ML-DSA-65)"
                  : "Emergency Freeze (ML-DSA-65)"}
            </span>
          </button>
        ) : (
          <button type="button" onClick={onLaunchSandbox} className="bv-btn bv-btn-primary">
            Launch Sandbox to Manage Policies
          </button>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        {/* Registered Delegated Signers */}
        <section className="bv-card p-5 space-y-4">
          <h2 className="text-base font-semibold">On-Chain Delegated Signers</h2>

          {delegates.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--color-muted)" }}>
              No delegated signers configured on this vault.
            </p>
          ) : (
            <div className="space-y-4">
              {delegates.map((d) => {
                const win = spendWindows[d.signer] ?? { windowStart: 0n, windowSpent: 0n };
                const pct =
                  d.dailyLimit > 0n
                    ? Math.min(100, Number((win.windowSpent * 100n) / d.dailyLimit))
                    : 0;
                return (
                  <div
                    key={d.signer}
                    className="rounded-lg border p-4 space-y-3"
                    style={{
                      backgroundColor: "var(--color-surface-2)",
                      borderColor: "var(--color-border)",
                    }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <KeyRound className="h-4 w-4 shrink-0" style={{ color: "var(--color-accent)" }} />
                          <span className="font-semibold text-sm">{d.label}</span>
                          <span
                            className="font-mono-tabular rounded px-1.5 py-0.5 text-[11px]"
                            style={{
                              backgroundColor: "var(--color-surface-3)",
                              color: "var(--color-ink-2)",
                            }}
                          >
                            {d.authMode === "Ed25519" ? "ED25519 · 64B" : "CAP-71 DELEGATED"}
                          </span>
                          {d.revoked && (
                            <span
                              className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                              style={{
                                backgroundColor: "var(--color-danger-soft)",
                                color: "var(--color-danger)",
                              }}
                            >
                              Revoked
                            </span>
                          )}
                        </div>
                        <div className="font-mono-tabular mt-1 text-xs strkey-wrap" style={{ color: "var(--color-muted)" }}>
                          {d.signer}
                        </div>
                      </div>

                      {isOwnSandboxVault && !d.revoked && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(d.signer)}
                          disabled={Boolean(busy)}
                          className="bv-btn bv-btn-danger text-xs py-1 px-2.5"
                        >
                          <Ban className="h-3 w-3" />
                          <span>Revoke</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="rounded border p-2.5" style={{ backgroundColor: "var(--color-surface)", borderColor: "var(--color-border)" }}>
                        <div style={{ color: "var(--color-muted)" }}>Per-Tx Limit</div>
                        <div className="font-mono-tabular mt-0.5 text-sm font-semibold">
                          {formatXlm(d.perTxLimit)} XLM
                        </div>
                      </div>
                      <div className="rounded border p-2.5" style={{ backgroundColor: "var(--color-surface)", borderColor: "var(--color-border)" }}>
                        <div style={{ color: "var(--color-muted)" }}>Rolling 24h Cap</div>
                        <div className="font-mono-tabular mt-0.5 text-sm font-semibold">
                          {formatXlm(win.windowSpent)} / {formatXlm(d.dailyLimit)} XLM
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] mb-1" style={{ color: "var(--color-muted)" }}>
                        <span>24h Rolling Spend Window (CAP-88 safe)</span>
                        <span className="font-mono-tabular">{pct}% used</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full overflow-hidden" style={{ backgroundColor: "var(--color-border)" }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: pct > 80 ? "var(--color-warning)" : "var(--color-accent)",
                          }}
                        />
                      </div>
                    </div>

                    <div className="text-xs">
                      <span style={{ color: "var(--color-muted)" }}>Recipient Allowlist: </span>
                      <span className="font-mono-tabular strkey-wrap">
                        {d.allowedRecipients.length === 0
                          ? "Any address"
                          : d.allowedRecipients.map((a) => shortAddr(a, 6, 6)).join(", ")}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Live Delegated Payout Runner */}
        <section className="bv-card p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold">Execute Delegated Payout</h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--color-muted)" }}>
              Calls standard `XLM_SAC.transfer(from: vault, to, amount)` directly. Soroban invokes `bellvault.__check_auth` to enforce caps and allowlists on-chain.
            </p>
          </div>

          {!isOwnSandboxVault ? (
            <div
              className="rounded-lg border border-dashed p-5 text-center space-y-3"
              style={{ borderColor: "var(--color-border-strong)" }}
            >
              <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                You are viewing the pre-seeded Testnet vault (read-only). Launch your own Instant Testnet Sandbox vault in one click to execute live payouts and trigger on-chain policy rejections.
              </p>
              <button type="button" onClick={onLaunchSandbox} className="bv-btn bv-btn-primary">
                Launch Sandbox Vault
              </button>
            </div>
          ) : (
            <form onSubmit={runPayout} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-2)" }}>
                  Recipient (`G…` or `C…`)
                </label>
                <input
                  type="text"
                  value={payoutRecipient || sandbox?.vendorPublic || ""}
                  onChange={(e) => setPayoutRecipient(e.target.value)}
                  className="bv-input font-mono-tabular text-xs"
                  placeholder={sandbox?.vendorPublic}
                />
                <div className="mt-1.5 flex flex-wrap gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPayoutRecipient(sandbox?.vendorPublic ?? "")}
                    className="underline"
                    style={{ color: "var(--color-success)" }}
                  >
                    Use Allowlisted Vendor
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayoutRecipient(sandbox?.attackerPublic ?? "")}
                    className="underline"
                    style={{ color: "var(--color-danger)" }}
                  >
                    Use Rogue Attacker (Blocked!)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-2)" }}>
                  Amount (XLM) — Policy Cap is 50 XLM/tx
                </label>
                <input
                  type="text"
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                  className="bv-input font-mono-tabular"
                />
              </div>

              <button
                type="submit"
                disabled={Boolean(busy)}
                data-state={busy === "payout" ? "loading" : "default"}
                className="bv-btn bv-btn-primary w-full"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{busy === "payout" ? "Verifying __check_auth…" : "Submit Delegated Payout"}</span>
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}

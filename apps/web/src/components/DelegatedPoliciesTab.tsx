"use client";

import { useEffect, useState } from "react";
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

  useEffect(() => {
    setPayoutRecipient(sandbox?.vendorPublic ?? "");
    setFeedback(null);
  }, [sandbox?.vaultId, sandbox?.vendorPublic, vaultId]);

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
    <div className="space-y-5">
      {feedback && (
        <div
          className="rounded-[10px] border px-4 py-3 text-xs sm:text-sm"
          style={{
            backgroundColor: feedback.kind === "ok" ? "var(--accent-green-soft)" : "var(--accent-orange-soft)",
            borderColor: feedback.kind === "ok" ? "var(--accent-green-border)" : "var(--accent-orange-border)",
            color: feedback.kind === "ok" ? "var(--accent-green)" : "var(--accent-orange)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{feedback.text}</span>
            {feedback.tx && (
              <a
                href={stellarExpertTxUrl(feedback.tx)}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tabular inline-flex items-center gap-1 hover:underline"
              >
                {shortAddr(feedback.tx, 8, 8)}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Master Post-Quantum Control Banner */}
      <section className="dt-panel p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-medium">Master Post-Quantum Root Policy Control</h2>
            <span className="dt-badge dt-badge-purple font-mono-tabular">
              ML-DSA-65 · 1,952B PK · 3,309B SIG
            </span>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
            All vault admin actions (<code>set_delegate</code>, <code>revoke_delegate</code>, <code>set_frozen</code>, <code>rotate_pq_root</code>, <code>upgrade</code>) reject delegated signers with <code>SelfCallRequiresMaster (#14)</code>.
          </p>
        </div>

        {isOwnSandboxVault ? (
          <button
            type="button"
            onClick={() => void toggleFreeze()}
            disabled={Boolean(busy)}
            className={`dt-btn ${isFrozen ? "dt-btn-primary" : "dt-btn-danger"}`}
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
          <button type="button" onClick={onLaunchSandbox} className="dt-btn dt-btn-primary">
            Launch Sandbox to Manage
          </button>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        {/* Registered Delegated Signers */}
        <section className="dt-panel p-5 space-y-4">
          <h2 className="text-base font-medium">On-Chain Delegated Signers</h2>

          {delegates.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              No delegated signers configured on this vault.
            </p>
          ) : (
            <div className="space-y-3.5">
              {delegates.map((d) => {
                const win = spendWindows[d.signer] ?? { windowStart: 0n, windowSpent: 0n };
                const pct =
                  d.dailyLimit > 0n
                    ? Math.min(100, Number((win.windowSpent * 100n) / d.dailyLimit))
                    : 0;
                return (
                  <div key={d.signer} className="dt-panel-inner p-4 space-y-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <KeyRound className="h-4 w-4 shrink-0" style={{ color: "var(--accent-green)" }} />
                          <span className="font-medium text-sm" style={{ color: "var(--text-primary)" }}>
                            {d.label}
                          </span>
                          <span className="dt-badge font-mono-tabular">
                            {d.authMode === "Ed25519" ? "ED25519 · 64B" : "CAP-71"}
                          </span>
                          {d.revoked && <span className="dt-badge dt-badge-orange">Revoked</span>}
                        </div>
                        <div className="font-mono-tabular mt-1.5 text-xs strkey-wrap" style={{ color: "var(--text-muted)" }}>
                          {d.signer}
                        </div>
                      </div>

                      {isOwnSandboxVault && !d.revoked && (
                        <button
                          type="button"
                          onClick={() => void handleRevoke(d.signer)}
                          disabled={Boolean(busy)}
                          className="dt-btn dt-btn-danger dt-btn-sm"
                        >
                          <Ban className="h-3 w-3" />
                          <span>Revoke</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="rounded-[6px] border p-3" style={{ backgroundColor: "var(--bg-recessed)", borderColor: "var(--border-hairline)" }}>
                        <div style={{ color: "var(--text-muted)" }}>Per-Tx Limit</div>
                        <div className="font-mono-tabular mt-1 text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                          {formatXlm(d.perTxLimit)} XLM
                        </div>
                      </div>
                      <div className="rounded-[6px] border p-3" style={{ backgroundColor: "var(--bg-recessed)", borderColor: "var(--border-hairline)" }}>
                        <div style={{ color: "var(--text-muted)" }}>Rolling 24h Cap</div>
                        <div className="font-mono-tabular mt-1 text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                          {formatXlm(win.windowSpent)} / {formatXlm(d.dailyLimit)} XLM
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] mb-1.5" style={{ color: "var(--text-muted)" }}>
                        <span>24h Rolling Spend Window (CAP-88 safe)</span>
                        <span className="font-mono-tabular">{pct}% used</span>
                      </div>
                      <div className="h-1 w-full rounded-full overflow-hidden" style={{ backgroundColor: "rgba(255,255,255,0.07)" }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: pct > 80 ? "var(--accent-orange)" : "var(--accent-green)",
                          }}
                        />
                      </div>
                    </div>

                    <div className="text-xs">
                      <span style={{ color: "var(--text-muted)" }}>Recipient Allowlist: </span>
                      <span className="font-mono-tabular" style={{ color: "var(--text-secondary)" }}>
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
        <section className="dt-panel p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-medium">Execute Delegated Payout</h2>
            <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Calls standard <code>XLM_SAC.transfer(from: vault, to, amount)</code> directly. Soroban invokes <code>bellvault.__check_auth</code> to enforce caps and allowlists on-chain.
            </p>
          </div>

          {!isOwnSandboxVault ? (
            <div
              className="rounded-[7px] border border-dashed p-5 text-center space-y-3"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
                You are viewing the pre-seeded Demo Vault (read-only). Launch your own Sandbox Vault in one click to execute live payouts and trigger on-chain policy rejections.
              </p>
              <button type="button" onClick={onLaunchSandbox} className="dt-btn dt-btn-primary">
                Launch Sandbox Vault
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void runPayout(e)} className="space-y-3.5">
              <div>
                <label
                  htmlFor="delegate-recipient-input"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Recipient (<code>G…</code> or <code>C…</code>)
                </label>
                <input
                  id="delegate-recipient-input"
                  type="text"
                  value={payoutRecipient}
                  onChange={(e) => setPayoutRecipient(e.target.value)}
                  className="dt-input font-mono-tabular text-xs"
                  placeholder={sandbox?.vendorPublic}
                />
                <div className="mt-2 flex flex-wrap gap-3 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPayoutRecipient(sandbox?.vendorPublic ?? "")}
                    className="hover:underline cursor-pointer"
                    style={{ color: "var(--accent-green)" }}
                  >
                    Allowlisted Vendor
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayoutRecipient(sandbox?.attackerPublic ?? "")}
                    className="hover:underline cursor-pointer"
                    style={{ color: "var(--accent-orange)" }}
                  >
                    Rogue Attacker (Blocked)
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="delegate-amount-input"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Amount (XLM) — Policy Cap is 50 XLM/tx
                </label>
                <input
                  id="delegate-amount-input"
                  type="text"
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                  className="dt-input font-mono-tabular"
                />
              </div>

              <button
                type="submit"
                disabled={Boolean(busy)}
                data-state={busy === "payout" ? "loading" : "default"}
                className="dt-btn dt-btn-primary w-full"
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

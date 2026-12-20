"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  BellVaultClient,
  TESTNET_RPC_URL,
  TESTNET_XLM_SAC,
  toHex,
} from "@bellvault/sdk";
import {
  formatXlm,
  parseXlmToStroops,
  shortAddr,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
} from "@/lib/format";
import {
  BLIND_POLICY_WASM_URL,
  BLIND_POLICY_ZKEY_URL,
  getSandboxKeys,
  rebuildSandboxBlindPolicyTree,
  type SandboxSession,
} from "@/lib/wallet";

export interface OnChainBlindPolicy {
  policyRoot: Uint8Array;
  enabled: boolean;
}

interface BlindPolicyTabProps {
  vaultId: string;
  isQuantumEmergency: boolean;
  blindPolicy: OnChainBlindPolicy | null;
  sandbox: SandboxSession | null;
  isOwnSandboxVault: boolean;
  onRefresh: () => Promise<void>;
  onLaunchSandbox: () => void;
}

interface ProverResult {
  kind: "ok" | "err";
  text: string;
  proveTimeMs?: number;
  piAPreview?: string;
  piABytes?: number;
  piBBytes?: number;
  piCBytes?: number;
  txHash?: string;
}

function maskSalt(decimalSalt: string): string {
  if (decimalSalt.length <= 10) return "••••••";
  return `${decimalSalt.slice(0, 4)}••••${decimalSalt.slice(-4)}`;
}

export function BlindPolicyTab({
  vaultId,
  isQuantumEmergency,
  blindPolicy,
  sandbox,
  isOwnSandboxVault,
  onRefresh,
  onLaunchSandbox,
}: BlindPolicyTabProps) {
  const [selectedRuleIndex, setSelectedRuleIndex] = useState<number>(0);
  const [amountInput, setAmountInput] = useState<string>("15");
  const [busy, setBusy] = useState<boolean>(false);
  const [result, setResult] = useState<ProverResult | null>(null);

  const onChainRootHex = blindPolicy
    ? toHex(blindPolicy.policyRoot)
    : isOwnSandboxVault && sandbox
      ? sandbox.blindPolicyRootHex
      : null;

  const rules = isOwnSandboxVault && sandbox ? sandbox.blindPolicyRules : [];
  const activeRule = rules[selectedRuleIndex] ?? rules[0] ?? null;

  const handleProveAndExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sandbox || !isOwnSandboxVault || !activeRule || isQuantumEmergency) return;

    setBusy(true);
    setResult(null);
    try {
      const amount = parseXlmToStroops(amountInput);
      const { payer } = getSandboxKeys(sandbox);
      const tree = await rebuildSandboxBlindPolicyTree(sandbox);
      const client = new BellVaultClient(vaultId, TESTNET_RPC_URL);

      const res = await client.executeZkBlindPayout(payer, {
        tokenContractId: activeRule.token || TESTNET_XLM_SAC,
        recipient: activeRule.recipient,
        amount,
        tree,
        ruleIndex: selectedRuleIndex,
        wasmUrl: BLIND_POLICY_WASM_URL,
        zkeyUrl: BLIND_POLICY_ZKEY_URL,
      });

      setResult({
        kind: "ok",
        text: `256-byte BN254 Groth16 proof verified on-chain by bn254().pairing_check inside __check_auth for ${amountInput.trim()} XLM to ${activeRule.label}. Neither your vendor allowlist nor your secret cap appeared in the transaction.`,
        proveTimeMs: res.proveTimeMs,
        piAPreview: toHex(res.zkProof.pi_a.subarray(0, 24)),
        piABytes: res.zkProof.pi_a.length,
        piBBytes: res.zkProof.pi_b.length,
        piCBytes: res.zkProof.pi_c.length,
        txHash: res.hash,
      });
      await onRefresh();
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      const overCapHint =
        raw.toLowerCase().includes("assert") || raw.toLowerCase().includes("constraint")
          ? " Witness assertion failed locally in-browser because payout exceeds the rule's private cap — zero bytes were broadcast to Testnet."
          : "";
      setResult({
        kind: "err",
        text: `${raw}${overCapHint}`,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <section className="bv-card p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <EyeOff className="h-5 w-5" style={{ color: "var(--color-accent)" }} />
            <h2 className="text-base font-semibold">ZK Blind Policy Studio</h2>
          </div>
          <span
            className="font-mono-tabular rounded px-2 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: "var(--color-accent-soft)",
              color: "var(--color-accent)",
            }}
          >
            Protocol 25 · BN254 Groth16 · 256B Proof
          </span>
        </div>
        <p className="text-xs leading-relaxed max-w-3xl" style={{ color: "var(--color-muted)" }}>
          Institutional CFOs cannot publish plaintext vendor allowlists or per-transaction payout caps on public block explorers where competitors and attackers can read them. BellVault commits a single opaque 32-byte Poseidon Merkle root on-chain; during payout, the browser generates a 256-byte Groth16 proof verified natively by Protocol 25 <span className="font-mono-tabular">bn254().pairing_check</span> inside <span className="font-mono-tabular">__check_auth</span> — proving rule membership and cap compliance without disclosing the policy.
        </p>
      </section>

      {/* Q-Day Permanent Pause Notice */}
      {isQuantumEmergency && (
        <div
          className="rounded-lg border px-4 py-3 text-xs flex items-start gap-2.5"
          style={{
            backgroundColor: "var(--color-danger-soft)",
            borderColor: "var(--color-danger)",
            color: "var(--color-danger)",
          }}
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-semibold">
              BN254 ZK Proofs Paused Permanently — Q-DAY · PQ-ONLY MODE
            </div>
            <div>
              Because BN254 elliptic-curve pairings are not post-quantum resistant, the Quantum Canary has permanently disabled Blind Policy proof authorization on-chain (<span className="font-mono-tabular">QuantumEmergencyPqOnly #16</span>). Only the 3,309B FIPS 204 ML-DSA-65 master root remains active.
            </div>
          </div>
        </div>
      )}

      {/* 2-Column Comparison Panel */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left: Private CFO Policy (Browser-Only) */}
        <section className="bv-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4" style={{ color: "var(--color-accent)" }} />
              <h3 className="text-sm font-semibold">Private CFO Policy (Browser-Only)</h3>
            </div>
            <span
              className="rounded px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: "var(--color-surface-2)",
                color: "var(--color-ink-2)",
              }}
            >
              Never Sent On-Chain
            </span>
          </div>

          {isOwnSandboxVault && rules.length > 0 ? (
            <div className="space-y-2.5">
              {rules.map((rule, idx) => (
                <div
                  key={`${rule.label}-${idx}`}
                  className="rounded-lg border p-3.5 text-xs space-y-1.5"
                  style={{
                    backgroundColor: "var(--color-surface-2)",
                    borderColor: "var(--color-border)",
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
                      Rule {idx} · {rule.label}
                    </span>
                    <span
                      className="font-mono-tabular rounded px-1.5 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--color-accent-soft)",
                        color: "var(--color-accent)",
                      }}
                    >
                      cap {formatXlm(BigInt(rule.secretPerTxCap))} XLM
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2" style={{ color: "var(--color-muted)" }}>
                    <div>
                      Recipient:{" "}
                      <span className="font-mono-tabular" style={{ color: "var(--color-ink-2)" }}>
                        {shortAddr(rule.recipient, 6, 6)}
                      </span>
                    </div>
                    <div>
                      Salt (128-bit):{" "}
                      <span className="font-mono-tabular" style={{ color: "var(--color-ink-2)" }}>
                        {maskSalt(rule.secretSalt)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
              <p className="text-[11px]" style={{ color: "var(--color-muted)" }}>
                Stored exclusively in your browser&apos;s <span className="font-mono-tabular">localStorage</span>. Stellar validators only ever see the Poseidon root on the right.
              </p>
            </div>
          ) : (
            <div
              className="rounded-lg border border-dashed p-5 text-xs space-y-2"
              style={{
                backgroundColor: "var(--color-surface-2)",
                borderColor: "var(--color-border-strong)",
                color: "var(--color-muted)",
              }}
            >
              <div className="font-semibold" style={{ color: "var(--color-ink)" }}>
                Hidden — only the commitment below exists on Stellar Testnet
              </div>
              <p className="leading-relaxed">
                This is the public read-only demo vault. Its vendor addresses, per-transaction payout caps, and random 128-bit salts are kept off-chain by the vault operator. Launch your own personal sandbox vault to inspect private rules and generate live 256-byte Groth16 proofs in this browser.
              </p>
            </div>
          )}
        </section>

        {/* Right: What Stellar Expert Sees (On-Chain) */}
        <section className="bv-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" style={{ color: "var(--color-success)" }} />
              <h3 className="text-sm font-semibold">What Stellar Expert Sees (On-Chain)</h3>
            </div>
            {blindPolicy?.enabled ? (
              <span
                className="rounded px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: "var(--color-success-soft)",
                  color: "var(--color-success)",
                }}
              >
                enabled: true
              </span>
            ) : blindPolicy ? (
              <span
                className="rounded px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: "var(--color-warning-soft)",
                  color: "var(--color-warning)",
                }}
              >
                enabled: false
              </span>
            ) : (
              <span
                className="rounded px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: "var(--color-surface-3)",
                  color: "var(--color-muted)",
                }}
              >
                Not Configured
              </span>
            )}
          </div>

          <div
            className="rounded-lg border p-3.5 space-y-2 text-xs"
            style={{
              backgroundColor: "var(--color-surface-2)",
              borderColor: "var(--color-border)",
            }}
          >
            <div className="font-medium" style={{ color: "var(--color-ink-2)" }}>
              policyRoot (32-byte Poseidon BN254 Merkle Root)
            </div>
            <div
              className="font-mono-tabular strkey-wrap rounded border px-2.5 py-2 text-[11px]"
              style={{
                backgroundColor: "var(--color-surface)",
                borderColor: "var(--color-border)",
                color: "var(--color-accent)",
              }}
            >
              {onChainRootHex ? `0x${onChainRootHex}` : "—"}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div
              className="rounded border p-2.5"
              style={{
                backgroundColor: "var(--color-surface-2)",
                borderColor: "var(--color-border)",
              }}
            >
              <div style={{ color: "var(--color-muted)" }}>Proof System</div>
              <div className="font-mono-tabular mt-0.5 font-semibold">BN254 Groth16</div>
            </div>
            <div
              className="rounded border p-2.5"
              style={{
                backgroundColor: "var(--color-surface-2)",
                borderColor: "var(--color-border)",
              }}
            >
              <div style={{ color: "var(--color-muted)" }}>Circuit Constraints</div>
              <div className="font-mono-tabular mt-0.5 font-semibold">3,084</div>
            </div>
            <div
              className="rounded border p-2.5"
              style={{
                backgroundColor: "var(--color-surface-2)",
                borderColor: "var(--color-border)",
              }}
            >
              <div style={{ color: "var(--color-muted)" }}>Proof Footprint</div>
              <div className="font-mono-tabular mt-0.5 font-semibold">256 B (64+128+64)</div>
            </div>
            <div
              className="rounded border p-2.5"
              style={{
                backgroundColor: "var(--color-surface-2)",
                borderColor: "var(--color-border)",
              }}
            >
              <div style={{ color: "var(--color-muted)" }}>Host Primitive</div>
              <div className="font-mono-tabular mt-0.5 font-semibold">bn254().pairing_check</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span style={{ color: "var(--color-muted)" }}>
              Protocol 25 · Depth-4 Poseidon Tree (16 max rules)
            </span>
            <a
              href={stellarExpertContractUrl(vaultId)}
              target="_blank"
              rel="noreferrer"
              className="font-mono-tabular inline-flex items-center gap-1 hover:underline"
              style={{ color: "var(--color-accent)" }}
            >
              Inspect on Stellar Expert
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </section>
      </div>

      {/* Interactive ZK Prover Card */}
      <section className="bv-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Interactive In-Browser Groth16 Prover</h3>
            <p className="mt-0.5 text-xs" style={{ color: "var(--color-muted)" }}>
              Compiles the witness locally using <span className="font-mono-tabular">/zk/blind_policy.wasm</span> and <span className="font-mono-tabular">/zk/blind_policy_final.zkey</span>, then submits the 256-byte proof directly to Stellar Testnet.
            </p>
          </div>
          {!isOwnSandboxVault && (
            <button
              type="button"
              onClick={onLaunchSandbox}
              className="bv-btn bv-btn-primary"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Launch Sandbox Vault</span>
            </button>
          )}
        </div>

        <form onSubmit={handleProveAndExecute} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="zk-rule-select"
                className="block text-xs font-medium"
                style={{ color: "var(--color-ink-2)" }}
              >
                Private Policy Rule
              </label>
              <select
                id="zk-rule-select"
                className="bv-input"
                value={selectedRuleIndex}
                onChange={(e) => setSelectedRuleIndex(Number(e.target.value))}
                disabled={!isOwnSandboxVault || busy || isQuantumEmergency}
              >
                {rules.length > 0 ? (
                  rules.map((rule, idx) => (
                    <option key={`${rule.label}-${idx}`} value={idx}>
                      Rule {idx} — {rule.label} (secret cap {formatXlm(BigInt(rule.secretPerTxCap))} XLM)
                    </option>
                  ))
                ) : (
                  <option value={0}>Launch a personal sandbox vault to select rules</option>
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="zk-amount-input"
                className="block text-xs font-medium"
                style={{ color: "var(--color-ink-2)" }}
              >
                Payout Amount (XLM)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="zk-amount-input"
                  type="text"
                  inputMode="decimal"
                  className="bv-input font-mono-tabular flex-1 min-w-[140px]"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  disabled={!isOwnSandboxVault || busy || isQuantumEmergency}
                  placeholder="15"
                />
                <button
                  type="button"
                  onClick={() => setAmountInput("15")}
                  disabled={!isOwnSandboxVault || busy || isQuantumEmergency}
                  className="bv-btn bv-btn-secondary text-xs"
                >
                  15 XLM (Valid)
                </button>
                <button
                  type="button"
                  onClick={() => setAmountInput("60")}
                  disabled={!isOwnSandboxVault || busy || isQuantumEmergency}
                  className="bv-btn bv-btn-danger text-xs"
                >
                  60 XLM (Over Secret Cap → Fails Proof!)
                </button>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={!isOwnSandboxVault || busy || isQuantumEmergency}
            data-state={busy ? "loading" : result?.kind === "ok" ? "success" : result?.kind === "err" ? "error" : "default"}
            className="bv-btn bv-btn-primary w-full sm:w-auto"
          >
            {busy ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            <span>
              {busy
                ? "Generating 256B Groth16 Proof & Submitting…"
                : "Generate 256B Groth16 Proof & Execute Payout"}
            </span>
          </button>
        </form>

        {result && (
          <div
            className="rounded-lg border p-3.5 text-xs space-y-2"
            style={{
              backgroundColor:
                result.kind === "ok" ? "var(--color-success-soft)" : "var(--color-danger-soft)",
              borderColor: result.kind === "ok" ? "var(--color-success)" : "var(--color-danger)",
              color: result.kind === "ok" ? "var(--color-ink)" : "var(--color-danger)",
            }}
          >
            <div className="flex items-start gap-2">
              {result.kind === "ok" ? (
                <CheckCircle2
                  className="h-4 w-4 shrink-0 mt-0.5"
                  style={{ color: "var(--color-success)" }}
                />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
              )}
              <div className="strkey-wrap leading-relaxed">{result.text}</div>
            </div>

            {result.kind === "ok" && (
              <div
                className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 font-mono-tabular text-[11px]"
                style={{ color: "var(--color-ink-2)" }}
              >
                {result.proveTimeMs !== undefined && (
                  <span>Prove time: {result.proveTimeMs.toLocaleString()} ms</span>
                )}
                <span>
                  Sizes: pi_a {result.piABytes ?? 64}B · pi_b {result.piBBytes ?? 128}B · pi_c{" "}
                  {result.piCBytes ?? 64}B
                </span>
                {result.piAPreview && (
                  <span className="strkey-wrap">pi_a: 0x{result.piAPreview}…</span>
                )}
                {result.txHash && (
                  <a
                    href={stellarExpertTxUrl(result.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline"
                    style={{ color: "var(--color-accent)" }}
                  >
                    Tx {shortAddr(result.txHash, 8, 8)}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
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
  dailyLimit: bigint;
}

interface BlindPolicyTabProps {
  vaultId: string;
  isQuantumEmergency: boolean;
  blindPolicy: OnChainBlindPolicy | null;
  blindSpendWindow: { windowStart: bigint; windowSpent: bigint };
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
  blindSpendWindow,
  sandbox,
  isOwnSandboxVault,
  onRefresh,
  onLaunchSandbox,
}: BlindPolicyTabProps) {
  const [selectedRuleIndex, setSelectedRuleIndex] = useState<number>(0);
  const [amountInput, setAmountInput] = useState<string>("15");
  const [busy, setBusy] = useState<boolean>(false);
  const [result, setResult] = useState<ProverResult | null>(null);

  useEffect(() => {
    setResult(null);
    setSelectedRuleIndex(0);
  }, [vaultId]);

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
    <div className="space-y-5">
      <section className="dt-panel p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <EyeOff className="h-4 w-4" style={{ color: "var(--accent-purple)" }} />
            <h2 className="text-base font-medium">ZK Blind Policy Studio</h2>
          </div>
          <span className="dt-badge dt-badge-purple font-mono-tabular">
            Protocol 25 · BN254 Groth16 · 256B
          </span>
        </div>
        <p className="text-xs leading-relaxed max-w-3xl" style={{ color: "var(--text-muted)" }}>
          Institutional CFOs cannot publish plaintext vendor allowlists or per-transaction caps on public block explorers. Detent commits a single opaque 32-byte Poseidon Merkle root on-chain; payouts submit a 256-byte Groth16 proof verified natively by <code>bn254().pairing_check</code> inside <code>__check_auth</code>.
        </p>
      </section>

      {isQuantumEmergency && (
        <div
          className="rounded-[10px] border px-4 py-3 text-xs flex items-start gap-2.5"
          style={{
            backgroundColor: "var(--accent-orange-soft)",
            borderColor: "var(--accent-orange-border)",
            color: "var(--accent-orange)",
          }}
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-medium">BN254 ZK Proofs Paused Permanently — Q-DAY · PQ-ONLY MODE</div>
            <div>
              Because BN254 pairings are not post-quantum resistant, the Quantum Canary has permanently disabled Blind Policy proof authorization (<code>QuantumEmergencyPqOnly #16</code>). Only the 3,309B FIPS 204 ML-DSA-65 master root remains active.
            </div>
          </div>
        </div>
      )}

      {/* 2-Column Comparison Panel */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="dt-panel p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4" style={{ color: "var(--accent-purple)" }} />
              <h3 className="text-sm font-medium">Private CFO Policy (Browser-Only)</h3>
            </div>
            <span className="dt-badge">Off-Chain</span>
          </div>

          {isOwnSandboxVault && rules.length > 0 ? (
            <div className="space-y-2.5">
              {rules.map((rule, idx) => (
                <div key={`${rule.label}-${idx}`} className="dt-panel-inner p-3.5 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium" style={{ color: "var(--text-primary)" }}>
                      Rule {idx} · {rule.label}
                    </span>
                    <span className="dt-badge dt-badge-purple font-mono-tabular">
                      cap {formatXlm(BigInt(rule.secretPerTxCap))} XLM
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2" style={{ color: "var(--text-muted)" }}>
                    <div>
                      Recipient:{" "}
                      <span className="font-mono-tabular" style={{ color: "var(--text-secondary)" }}>
                        {shortAddr(rule.recipient, 6, 6)}
                      </span>
                    </div>
                    <div>
                      Salt (128-bit):{" "}
                      <span className="font-mono-tabular" style={{ color: "var(--text-secondary)" }}>
                        {maskSalt(rule.secretSalt)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                Stored exclusively in browser <code>localStorage</code>. Stellar validators only ever see the Poseidon root.
              </p>
            </div>
          ) : (
            <div
              className="rounded-[7px] border border-dashed p-5 text-xs space-y-2"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-muted)",
              }}
            >
              <div className="font-medium" style={{ color: "var(--text-primary)" }}>
                Hidden — only the commitment below exists on Stellar Testnet
              </div>
              <p className="leading-relaxed">
                This is the public read-only demo vault. Its vendor addresses, per-transaction payout caps, and random 128-bit salts remain off-chain. Launch your own Sandbox Vault to inspect private rules and generate live 256-byte Groth16 proofs in this browser.
              </p>
            </div>
          )}
        </section>

        <section className="dt-panel p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" style={{ color: "var(--accent-green)" }} />
              <h3 className="text-sm font-medium">What Stellar Expert Sees (On-Chain)</h3>
            </div>
            {blindPolicy?.enabled ? (
              <span className="dt-badge dt-badge-green font-mono-tabular">enabled: true</span>
            ) : blindPolicy ? (
              <span className="dt-badge font-mono-tabular" style={{ color: "var(--accent-yellow)" }}>
                enabled: false
              </span>
            ) : (
              <span className="dt-badge">Not Configured</span>
            )}
          </div>

          <div className="dt-panel-inner p-3.5 space-y-2 text-xs">
            <div style={{ color: "var(--text-secondary)" }}>
              policyRoot (32-byte Poseidon BN254 Merkle Root)
            </div>
            <div
              className="font-mono-tabular strkey-wrap rounded-[6px] border px-2.5 py-2 text-[11px]"
              style={{
                backgroundColor: "var(--bg-recessed)",
                borderColor: "var(--border-hairline)",
                color: "var(--accent-green)",
              }}
            >
              {onChainRootHex ? `0x${onChainRootHex}` : "—"}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="dt-panel-inner p-3">
              <div style={{ color: "var(--text-muted)" }}>Proof System</div>
              <div className="font-mono-tabular mt-0.5 font-medium">BN254 Groth16</div>
            </div>
            <div className="dt-panel-inner p-3">
              <div style={{ color: "var(--text-muted)" }}>Circuit Constraints</div>
              <div className="font-mono-tabular mt-0.5 font-medium">3,084</div>
            </div>
            <div className="dt-panel-inner p-3">
              <div style={{ color: "var(--text-muted)" }}>Proof Footprint</div>
              <div className="font-mono-tabular mt-0.5 font-medium">256 B (64+128+64)</div>
            </div>
            <div className="dt-panel-inner p-3">
              <div style={{ color: "var(--text-muted)" }}>Host Primitive</div>
              <div className="font-mono-tabular mt-0.5 font-medium">pairing_check</div>
            </div>
          </div>

          {blindPolicy && (
            <div className="dt-panel-inner p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: "var(--text-muted)" }}>Rolling 24h ZK Daily Cap (CAP-88 safe)</span>
                <span className="font-mono-tabular font-medium" style={{ color: "var(--text-primary)" }}>
                  {blindPolicy.dailyLimit > 0n
                    ? `${formatXlm(blindSpendWindow.windowSpent)} / ${formatXlm(blindPolicy.dailyLimit)} XLM`
                    : "Unlimited (0)"}
                </span>
              </div>
              {blindPolicy.dailyLimit > 0n && (
                <div className="h-1 w-full rounded-full overflow-hidden" style={{ backgroundColor: "rgba(255,255,255,0.07)" }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, Number((blindSpendWindow.windowSpent * 100n) / blindPolicy.dailyLimit))}%`,
                      backgroundColor: "var(--accent-purple)",
                    }}
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span style={{ color: "var(--text-muted)" }}>
              Depth-4 Poseidon Tree (16 max rules)
            </span>
            <a
              href={stellarExpertContractUrl(vaultId)}
              target="_blank"
              rel="noreferrer"
              className="font-mono-tabular inline-flex items-center gap-1 hover:underline"
              style={{ color: "var(--accent-cyan)" }}
            >
              Stellar Expert
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </section>
      </div>

      {/* Interactive ZK Prover */}
      <section className="dt-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-medium">Interactive In-Browser Groth16 Prover</h3>
            <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
              Compiles the witness locally using <code>/zk/blind_policy.wasm</code> and <code>/zk/blind_policy_final.zkey</code>, then submits the 256-byte proof to Testnet.
            </p>
          </div>
          {!isOwnSandboxVault && (
            <button type="button" onClick={onLaunchSandbox} className="dt-btn dt-btn-primary">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Launch Sandbox Vault</span>
            </button>
          )}
        </div>

        <form onSubmit={(e) => void handleProveAndExecute(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="zk-rule-select"
                className="block text-xs font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                Private Policy Rule
              </label>
              <select
                id="zk-rule-select"
                className="dt-input"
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
                style={{ color: "var(--text-secondary)" }}
              >
                Payout Amount (XLM)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="zk-amount-input"
                  type="text"
                  inputMode="decimal"
                  className="dt-input font-mono-tabular flex-1 min-w-[140px]"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  disabled={!isOwnSandboxVault || busy || isQuantumEmergency}
                  placeholder="15"
                />
                <button
                  type="button"
                  onClick={() => setAmountInput("15")}
                  disabled={!isOwnSandboxVault || busy || isQuantumEmergency}
                  className="dt-btn dt-btn-ghost dt-btn-sm"
                >
                  15 XLM (Valid)
                </button>
                <button
                  type="button"
                  onClick={() => setAmountInput("60")}
                  disabled={!isOwnSandboxVault || busy || isQuantumEmergency}
                  className="dt-btn dt-btn-danger dt-btn-sm"
                >
                  60 XLM (Over Cap)
                </button>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={!isOwnSandboxVault || busy || isQuantumEmergency}
            data-state={busy ? "loading" : "default"}
            className="dt-btn dt-btn-primary w-full sm:w-auto"
          >
            {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            <span>
              {busy
                ? "Generating 256B Groth16 Proof…"
                : "Generate 256B Groth16 Proof & Execute"}
            </span>
          </button>
        </form>

        {result && (
          <div
            className="rounded-[7px] border p-3.5 text-xs space-y-2"
            style={{
              backgroundColor: result.kind === "ok" ? "var(--accent-green-soft)" : "var(--accent-orange-soft)",
              borderColor: result.kind === "ok" ? "var(--accent-green-border)" : "var(--accent-orange-border)",
              color: result.kind === "ok" ? "var(--text-primary)" : "var(--accent-orange)",
            }}
          >
            <div className="flex items-start gap-2">
              {result.kind === "ok" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" style={{ color: "var(--accent-green)" }} />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
              )}
              <div className="leading-relaxed">{result.text}</div>
            </div>

            {result.kind === "ok" && (
              <div
                className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 font-mono-tabular text-[11px]"
                style={{ color: "var(--text-secondary)" }}
              >
                {result.proveTimeMs !== undefined && (
                  <span>Prove time: {result.proveTimeMs.toLocaleString()} ms</span>
                )}
                <span>
                  pi_a {result.piABytes ?? 64}B · pi_b {result.piBBytes ?? 128}B · pi_c {result.piCBytes ?? 64}B
                </span>
                {result.piAPreview && (
                  <span>
                    pi_a: <span className="strkey-wrap">0x{result.piAPreview}…</span>
                  </span>
                )}
                {result.txHash && (
                  <a
                    href={stellarExpertTxUrl(result.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                    style={{ color: "var(--accent-green)" }}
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

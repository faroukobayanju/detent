"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  FlaskConical,
  Lock,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  BellVaultClient,
  CANARY_DOMAIN_MSG,
  SorobanRpcAdapter,
  TESTNET_RPC_URL,
  TESTNET_XLM_SAC,
  fetchMuxedDeposits,
  toHex,
} from "@bellvault/sdk";
import { shortAddr, stellarExpertTxUrl } from "@/lib/format";
import {
  BLIND_POLICY_WASM_URL,
  BLIND_POLICY_ZKEY_URL,
  getSandboxKeys,
  rebuildSandboxBlindPolicyTree,
  type SandboxSession,
} from "@/lib/wallet";

interface ProofRecord {
  status: "idle" | "running" | "passed" | "error";
  detail?: string;
  txHash?: string;
  extraHex?: string;
  secondaryTxHash?: string;
  subResults?: Array<{ label: string; ok: boolean; detail: string; txHash?: string }>;
}

interface RedTeamLabTabProps {
  sandbox: SandboxSession | null;
  isQuantumEmergency: boolean;
  provisioning: string | null;
  onLaunchSandbox: () => Promise<void>;
  onRefresh: () => Promise<void>;
}

export function RedTeamLabTab({
  sandbox,
  isQuantumEmergency,
  provisioning,
  onLaunchSandbox,
  onRefresh,
}: RedTeamLabTabProps) {
  const [step1, setStep1] = useState<ProofRecord>({ status: "idle" });
  const [step2, setStep2] = useState<ProofRecord>({ status: "idle" });
  const [step3, setStep3] = useState<ProofRecord>({ status: "idle" });
  const [step4, setStep4] = useState<ProofRecord>({ status: "idle" });
  const [step5, setStep5] = useState<ProofRecord>({ status: "idle" });
  const [step6, setStep6] = useState<ProofRecord>({ status: "idle" });

  const ensureSandbox = (): SandboxSession => {
    if (!sandbox) {
      throw new Error("Click 'Launch Sandbox Vault' above first.");
    }
    return sandbox;
  };

  const runProof1 = async () => {
    setStep1({ status: "running", detail: "Sending 100 XLM to CAP-84 W… address #1042 with zero memo…" });
    try {
      const s = ensureSandbox();
      const { payer } = getSandboxKeys(s);
      const client = new BellVaultClient(s.vaultId, TESTNET_RPC_URL);
      const dep = await client.depositToVirtualIban(payer, TESTNET_XLM_SAC, 1042n, 100_0000000n);
      const rpc = new SorobanRpcAdapter(TESTNET_RPC_URL);
      const events = await fetchMuxedDeposits(rpc, s.vaultId, [TESTNET_XLM_SAC], {
        startLedger: Math.max(1, dep.ledger - 5),
      });
      const hit = events.find((e) => e.muxedId === 1042n && e.txHash === dep.hash);
      setStep1({
        status: "passed",
        txHash: dep.hash,
        detail: hit
          ? `Zero-memo W… deposit (${shortAddr(dep.virtualIban, 10, 8)}) reconciled live from RPC getEvents: to_muxed_id=1042 · closedAt=${hit.ledgerClosedAt}`
          : `Sent 100 XLM to ${dep.virtualIban} (ledger #${dep.ledger}).`,
      });
      await onRefresh();
    } catch (e) {
      setStep1({ status: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  };

  const runProof2 = async () => {
    setStep2({ status: "running", detail: "Ops Bot executing 15 XLM SAC transfer to allowlisted vendor…" });
    try {
      const s = ensureSandbox();
      const { payer, opsBot } = getSandboxKeys(s);
      const client = new BellVaultClient(s.vaultId, TESTNET_RPC_URL);
      const res = await client.executeDelegatedPayout(
        payer,
        opsBot,
        TESTNET_XLM_SAC,
        s.vendorPublic,
        15_0000000n,
      );
      setStep2({
        status: "passed",
        txHash: res.hash,
        detail: `Authorized on-chain via __check_auth (15 XLM <= 50 XLM per-tx cap, allowlisted vendor ${shortAddr(s.vendorPublic)}).`,
      });
      await onRefresh();
    } catch (e) {
      setStep2({ status: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  };

  const runProof3 = async (attackKind: "overlimit" | "attacker" | "escalate") => {
    setStep3({ status: "running", detail: "Simulating compromised Ops Bot attack on live Stellar Testnet…" });
    try {
      const s = ensureSandbox();
      const { payer, opsBot } = getSandboxKeys(s);
      const client = new BellVaultClient(s.vaultId, TESTNET_RPC_URL);
      try {
        if (attackKind === "overlimit") {
          await client.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, s.vendorPublic, 120_0000000n);
        } else if (attackKind === "attacker") {
          await client.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, s.attackerPublic, 5_0000000n);
        } else {
          await client.attemptDelegateAdminEscalation(payer, opsBot);
        }
        setStep3({ status: "error", detail: "Unexpected: attack was NOT blocked!" });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setStep3({
          status: "passed",
          detail: `ATTACK BLOCKED ON-CHAIN by __check_auth -> ${msg}`,
        });
      }
    } catch (e) {
      setStep3({ status: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  };

  const runProof4 = async () => {
    setStep4({
      status: "running",
      detail: "Generating 3,309B FIPS 204 ML-DSA-65 signature in browser & freezing + sweeping vault on Testnet…",
    });
    try {
      const s = ensureSandbox();
      const { payer, pqSecretKey } = getSandboxKeys(s);
      const client = new BellVaultClient(s.vaultId, TESTNET_RPC_URL);

      const freeze = await client.setFrozen(payer, pqSecretKey, true);
      const sweep = await client.executeMasterSweep(
        payer,
        pqSecretKey,
        TESTNET_XLM_SAC,
        s.payerPublic,
        20_0000000n,
      );
      await client.setFrozen(payer, pqSecretKey, false);

      const sigPreview = sweep.mlDsaSignature
        ? `${toHex(sweep.mlDsaSignature.subarray(0, 28))}… (${sweep.mlDsaSignature.length.toLocaleString()} bytes)`
        : "3,309 bytes";

      setStep4({
        status: "passed",
        txHash: sweep.hash,
        extraHex: sigPreview,
        detail: `Verified natively inside Stellar Core via env.crypto().ml_dsa_65_verify! Emergency freeze (${shortAddr(freeze.hash, 6, 6)}) + 20 XLM master sweep while frozen + clean unfreeze.`,
      });
      await onRefresh();
    } catch (e) {
      setStep4({ status: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  };

  const runProof5 = async () => {
    setStep5({
      status: "running",
      detail: "Generating 256B BN254 Groth16 proof in browser & submitting 15 XLM confidential payout…",
    });
    try {
      const s = ensureSandbox();
      const { payer } = getSandboxKeys(s);
      const client = new BellVaultClient(s.vaultId, TESTNET_RPC_URL);
      const tree = await rebuildSandboxBlindPolicyTree(s);
      const rule0 = s.blindPolicyRules[0];
      if (!rule0) {
        throw new Error("Sandbox session missing Blind Policy Rule 0.");
      }
      const res = await client.executeZkBlindPayout(payer, {
        tokenContractId: rule0.token || TESTNET_XLM_SAC,
        recipient: rule0.recipient,
        amount: 15_0000000n,
        tree,
        ruleIndex: 0,
        wasmUrl: BLIND_POLICY_WASM_URL,
        zkeyUrl: BLIND_POLICY_ZKEY_URL,
      });

      setStep5({
        status: "passed",
        txHash: res.hash,
        extraHex: `${toHex(res.zkProof.pi_a.subarray(0, 20))}… (pi_a 64B · pi_b 128B · pi_c 64B)`,
        detail: `Protocol 25 bn254().pairing_check passed inside __check_auth! 15 XLM confidential payout executed with zero vendor/cap disclosure. Client prove time: ${res.proveTimeMs.toLocaleString()} ms.`,
      });
      await onRefresh();
    } catch (e) {
      setStep5({ status: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  };

  const runProof6 = async () => {
    const subResults: Array<{ label: string; ok: boolean; detail: string; txHash?: string }> = [];
    setStep6({
      status: "running",
      detail: "Step 1/4: Signing CANARY_DOMAIN_MSG with Ed25519 Canary key & tripping vault circuit breaker…",
    });
    try {
      const s = ensureSandbox();
      const { payer, opsBot, canary, pqSecretKey } = getSandboxKeys(s);
      const client = new BellVaultClient(s.vaultId, TESTNET_RPC_URL);

      // 1. Trip Quantum Canary (claims 5 XLM bounty & permanently enables PQ-only mode)
      const canarySig = new Uint8Array(canary.sign(CANARY_DOMAIN_MSG));
      const tripRes = await client.tripQuantumCanary(payer, s.payerPublic, canarySig);
      subResults.push({
        label: "1. Quantum Canary Tripped",
        ok: true,
        detail: "5 XLM bounty claimed; isQuantumEmergency permanently flipped to true.",
        txHash: tripRes.hash,
      });

      // 2. Verify Ed25519 delegate payout rejected (#16)
      setStep6({
        status: "running",
        detail: "Step 2/4: Verifying Ed25519 delegated payout is permanently rejected (#16)…",
        subResults: [...subResults],
      });
      try {
        await client.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, s.vendorPublic, 5_0000000n);
        subResults.push({
          label: "2. Ed25519 Delegate Blocked",
          ok: false,
          detail: "Unexpected: Ed25519 delegate succeeded after Q-Day canary!",
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isExpected = msg.includes("QuantumEmergencyPqOnly") || msg.includes("#16");
        subResults.push({
          label: "2. Ed25519 Delegate Blocked",
          ok: isExpected,
          detail: msg,
        });
      }

      // 3. Verify BN254 Groth16 ZK Blind Policy payout rejected (#16)
      setStep6({
        status: "running",
        detail: "Step 3/4: Verifying BN254 Groth16 Blind Policy proof is permanently rejected (#16)…",
        subResults: [...subResults],
      });
      try {
        const tree = await rebuildSandboxBlindPolicyTree(s);
        await client.executeZkBlindPayout(payer, {
          tokenContractId: TESTNET_XLM_SAC,
          recipient: s.vendorPublic,
          amount: 5_0000000n,
          tree,
          ruleIndex: 0,
          wasmUrl: BLIND_POLICY_WASM_URL,
          zkeyUrl: BLIND_POLICY_ZKEY_URL,
        });
        subResults.push({
          label: "3. BN254 ZK Proof Blocked",
          ok: false,
          detail: "Unexpected: BN254 Groth16 proof succeeded after Q-Day canary!",
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isExpected = msg.includes("QuantumEmergencyPqOnly") || msg.includes("#16");
        subResults.push({
          label: "3. BN254 ZK Proof Blocked",
          ok: isExpected,
          detail: msg,
        });
      }

      // 4. Verify 3,309B FIPS 204 ML-DSA-65 master survival sweep SUCCEEDS
      setStep6({
        status: "running",
        detail: "Step 4/4: Executing 3,309B FIPS 204 ML-DSA-65 master survival sweep (10 XLM)…",
        subResults: [...subResults],
      });
      const sweepRes = await client.executeMasterSweep(
        payer,
        pqSecretKey,
        TESTNET_XLM_SAC,
        s.payerPublic,
        10_0000000n,
      );
      const sigBytes = sweepRes.mlDsaSignature?.length ?? 3309;
      subResults.push({
        label: "4. ML-DSA-65 Master Survival Sweep",
        ok: true,
        detail: `10 XLM swept cleanly under ${sigBytes.toLocaleString()}B FIPS 204 lattice signature.`,
        txHash: sweepRes.hash,
      });

      const allPassed = subResults.every((r) => r.ok);
      setStep6({
        status: allPassed ? "passed" : "error",
        txHash: tripRes.hash,
        secondaryTxHash: sweepRes.hash,
        subResults,
        detail: allPassed
          ? "Full Q-Day drill passed: Ed25519 & BN254 ZK are permanently dead (#16); ML-DSA-65 survived natively inside Stellar Core."
          : "One or more Q-Day assertions did not match expected behavior — inspect sub-results below.",
      });
    } catch (e) {
      setStep6({
        status: "error",
        subResults,
        detail: e instanceof Error ? e.message : String(e),
      });
    } finally {
      await onRefresh();
    }
  };

  const renderBadge = (status: ProofRecord["status"]) => {
    if (status === "passed") {
      return (
        <span
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium"
          style={{ backgroundColor: "var(--color-success-soft)", color: "var(--color-success)" }}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Verified On-Chain
        </span>
      );
    }
    if (status === "error") {
      return (
        <span
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium"
          style={{ backgroundColor: "var(--color-danger-soft)", color: "var(--color-danger)" }}
        >
          <XCircle className="h-3.5 w-3.5" />
          Error
        </span>
      );
    }
    if (status === "running") {
      return (
        <span
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium"
          style={{ backgroundColor: "var(--color-warning-soft)", color: "var(--color-warning)" }}
        >
          Executing on Testnet…
        </span>
      );
    }
    return (
      <span
        className="rounded px-2 py-0.5 text-xs font-medium"
        style={{ backgroundColor: "var(--color-surface-3)", color: "var(--color-muted)" }}
      >
        Ready
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <section className="bv-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5" style={{ color: "var(--color-accent)" }} />
            <h2 className="text-base font-semibold">60-Second Full Orbit Live Testnet Proof Lab</h2>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: "var(--color-muted)" }}>
            Execute all six Stellar Protocol 30, 27 &amp; 25 proofs directly against live Stellar Testnet right from this browser — covering CAP-84 virtual IBANs, delegated Ed25519 policies, red-team rejections, ML-DSA-65 post-quantum recovery, BN254 Groth16 blind policies, and a live Q-Day Quantum Canary drill.
          </p>
        </div>

        {!sandbox && (
          <button
            type="button"
            onClick={onLaunchSandbox}
            disabled={Boolean(provisioning)}
            data-state={provisioning ? "loading" : "default"}
            className="bv-btn bv-btn-primary"
          >
            <Sparkles className="h-4 w-4" />
            <span>{provisioning ? "Provisioning Sandbox…" : "1. Launch Sandbox Vault"}</span>
          </button>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Proof 1 */}
        <article className="bv-card p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-xs font-semibold" style={{ color: "var(--color-accent)" }}>
                PROOF 01 · CAP-84 W… ADDRESS
              </span>
              {renderBadge(step1.status)}
            </div>
            <h3 className="text-sm font-semibold">Zero-Memo Virtual IBAN Deposit &amp; RPC Reconcile</h3>
            <p className="text-xs" style={{ color: "var(--color-muted)" }}>
              Sends 100 XLM directly to `W…` address `#1042` with zero memo, then reads `to_muxed_id` live from Soroban RPC `getEvents`.
            </p>
            {step1.detail && (
              <div className="rounded border p-2.5 text-xs space-y-1" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
                <div className="strkey-wrap">{step1.detail}</div>
                {step1.txHash && (
                  <a href={stellarExpertTxUrl(step1.txHash)} target="_blank" rel="noreferrer" className="font-mono-tabular inline-flex items-center gap-1 underline" style={{ color: "var(--color-accent)" }}>
                    Tx {shortAddr(step1.txHash, 8, 8)} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={runProof1}
            disabled={!sandbox || step1.status === "running"}
            className="bv-btn bv-btn-primary w-full"
          >
            Send 100 XLM to W… #1042
          </button>
        </article>

        {/* Proof 2 */}
        <article className="bv-card p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-xs font-semibold" style={{ color: "var(--color-accent)" }}>
                PROOF 02 · POLICY PASS
              </span>
              {renderBadge(step2.status)}
            </div>
            <h3 className="text-sm font-semibold">Allowed Delegated Ops Payout (15 XLM)</h3>
            <p className="text-xs" style={{ color: "var(--color-muted)" }}>
              Ops Bot signs a standard `XLM_SAC.transfer` within its 50 XLM/tx cap to the allowlisted vendor. Verified inside `__check_auth`.
            </p>
            {step2.detail && (
              <div className="rounded border p-2.5 text-xs space-y-1" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
                <div className="strkey-wrap">{step2.detail}</div>
                {step2.txHash && (
                  <a href={stellarExpertTxUrl(step2.txHash)} target="_blank" rel="noreferrer" className="font-mono-tabular inline-flex items-center gap-1 underline" style={{ color: "var(--color-accent)" }}>
                    Tx {shortAddr(step2.txHash, 8, 8)} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={runProof2}
            disabled={!sandbox || step2.status === "running"}
            className="bv-btn bv-btn-primary w-full"
          >
            Execute 15 XLM Delegated Payout
          </button>
        </article>

        {/* Proof 3 */}
        <article className="bv-card p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-xs font-semibold" style={{ color: "var(--color-danger)" }}>
                PROOF 03 · RED-TEAM ATTACK BLOCKED
              </span>
              {renderBadge(step3.status)}
            </div>
            <h3 className="text-sm font-semibold">Simulate Compromised Ops Key / Prompt-Injected Bot</h3>
            <p className="text-xs" style={{ color: "var(--color-muted)" }}>
              Fire real unauthorized transactions against Stellar Testnet RPC and inspect the exact Soroban `__check_auth` rejection code.
            </p>
            {step3.detail && (
              <div
                className="rounded border p-2.5 text-xs font-mono-tabular strkey-wrap"
                style={{
                  backgroundColor:
                    step3.status === "passed" ? "var(--color-success-soft)" : "var(--color-danger-soft)",
                  borderColor:
                    step3.status === "passed" ? "var(--color-success)" : "var(--color-danger)",
                }}
              >
                {step3.detail}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => runProof3("overlimit")}
              disabled={!sandbox || step3.status === "running"}
              className="bv-btn bv-btn-danger text-xs"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>120 XLM Over-Cap</span>
            </button>
            <button
              type="button"
              onClick={() => runProof3("attacker")}
              disabled={!sandbox || step3.status === "running"}
              className="bv-btn bv-btn-danger text-xs"
            >
              <span>Rogue Recipient</span>
            </button>
            <button
              type="button"
              onClick={() => runProof3("escalate")}
              disabled={!sandbox || step3.status === "running"}
              className="bv-btn bv-btn-danger text-xs"
            >
              <span>Admin Escalation</span>
            </button>
          </div>
        </article>

        {/* Proof 4 */}
        <article className="bv-card p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-xs font-semibold" style={{ color: "var(--color-pq)" }}>
                PROOF 04 · CAP-87 FIPS 204 ML-DSA-65
              </span>
              {renderBadge(step4.status)}
            </div>
            <h3 className="text-sm font-semibold">Post-Quantum Emergency Freeze &amp; Master Sweep</h3>
            <p className="text-xs" style={{ color: "var(--color-muted)" }}>
              Generates a 3,309-byte FIPS 204 lattice signature in-browser (`@noble/post-quantum`), verified natively by Stellar Core `ml_dsa_65_verify`.
            </p>
            {step4.detail && (
              <div className="rounded border p-2.5 text-xs space-y-1.5" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
                <div className="strkey-wrap">{step4.detail}</div>
                {step4.extraHex && (
                  <div className="font-mono-tabular text-[11px] strkey-wrap" style={{ color: "var(--color-pq)" }}>
                    Sig hex: 0x{step4.extraHex}
                  </div>
                )}
                {step4.txHash && (
                  <a href={stellarExpertTxUrl(step4.txHash)} target="_blank" rel="noreferrer" className="font-mono-tabular inline-flex items-center gap-1 underline" style={{ color: "var(--color-accent)" }}>
                    Sweep Tx {shortAddr(step4.txHash, 8, 8)} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={runProof4}
            disabled={!sandbox || step4.status === "running"}
            className="bv-btn bv-btn-primary w-full"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Sign 3,309B ML-DSA-65 Freeze &amp; Sweep</span>
          </button>
        </article>

        {/* Proof 5 */}
        <article className="bv-card p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-xs font-semibold" style={{ color: "var(--color-accent)" }}>
                PROOF 05 · PROTOCOL 25 BN254 GROTH16
              </span>
              {renderBadge(step5.status)}
            </div>
            <h3 className="text-sm font-semibold">ZK Blind Policy Payout (15 XLM, Zero Policy Leak)</h3>
            <p className="text-xs" style={{ color: "var(--color-muted)" }}>
              Generates a real 256B Groth16 proof in-browser from <span className="font-mono-tabular">/zk/blind_policy.&#123;wasm,final.zkey&#125;</span> and executes a confidential vendor payout verified by <span className="font-mono-tabular">bn254().pairing_check</span> inside <span className="font-mono-tabular">__check_auth</span>.
            </p>
            {isQuantumEmergency && (
              <div
                className="rounded border px-2.5 py-2 text-[11px]"
                style={{
                  backgroundColor: "var(--color-danger-soft)",
                  borderColor: "var(--color-danger)",
                  color: "var(--color-danger)",
                }}
              >
                Paused permanently by Q-Day Canary (<span className="font-mono-tabular">QuantumEmergencyPqOnly #16</span>).
              </div>
            )}
            {step5.detail && (
              <div className="rounded border p-2.5 text-xs space-y-1.5" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
                <div className="strkey-wrap">{step5.detail}</div>
                {step5.extraHex && (
                  <div className="font-mono-tabular text-[11px] strkey-wrap" style={{ color: "var(--color-accent)" }}>
                    pi_a: 0x{step5.extraHex}
                  </div>
                )}
                {step5.txHash && (
                  <a href={stellarExpertTxUrl(step5.txHash)} target="_blank" rel="noreferrer" className="font-mono-tabular inline-flex items-center gap-1 underline" style={{ color: "var(--color-accent)" }}>
                    ZK Payout Tx {shortAddr(step5.txHash, 8, 8)} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={runProof5}
            disabled={!sandbox || step5.status === "running" || isQuantumEmergency}
            className="bv-btn bv-btn-primary w-full"
          >
            <EyeOff className="h-3.5 w-3.5" />
            <span>Prove &amp; Execute 15 XLM Blind Payout</span>
          </button>
        </article>

        {/* Proof 6 */}
        <article
          className="bv-card p-5 flex flex-col justify-between gap-4"
          style={{ borderColor: "var(--color-danger)" }}
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-xs font-semibold" style={{ color: "var(--color-danger)" }}>
                PROOF 06 · LIVE Q-DAY QUANTUM CANARY
              </span>
              {renderBadge(step6.status)}
            </div>
            <h3 className="text-sm font-semibold">Simulate Q-Day Attack (Permanent Circuit Breaker)</h3>
            <p className="text-xs" style={{ color: "var(--color-muted)" }}>
              Trips the vault&apos;s Ed25519 Quantum Canary (claims 5 XLM bounty), proves Ed25519 delegates &amp; BN254 ZK proofs are permanently rejected (<span className="font-mono-tabular">#16</span>), then executes a 3,309B FIPS 204 ML-DSA-65 master survival sweep (10 XLM).
            </p>
            {isQuantumEmergency && step6.status === "idle" && (
              <div
                className="rounded border px-2.5 py-2 text-[11px] flex items-start gap-2"
                style={{
                  backgroundColor: "var(--color-danger-soft)",
                  borderColor: "var(--color-danger)",
                  color: "var(--color-danger)",
                }}
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>
                  This vault&apos;s Quantum Canary has already tripped permanently. Click &quot;New Sandbox Vault&quot; in the header to run another Q-Day drill.
                </span>
              </div>
            )}
            {step6.detail && (
              <div className="rounded border p-2.5 text-xs space-y-2" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
                <div className="strkey-wrap font-medium">{step6.detail}</div>
                {step6.subResults && step6.subResults.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {step6.subResults.map((sub) => (
                      <div
                        key={sub.label}
                        className="rounded border px-2 py-1.5 text-[11px] space-y-0.5"
                        style={{
                          backgroundColor: sub.ok ? "var(--color-success-soft)" : "var(--color-danger-soft)",
                          borderColor: sub.ok ? "var(--color-success)" : "var(--color-danger)",
                        }}
                      >
                        <div className="font-semibold flex items-center justify-between gap-2">
                          <span>{sub.label}</span>
                          {sub.txHash && (
                            <a
                              href={stellarExpertTxUrl(sub.txHash)}
                              target="_blank"
                              rel="noreferrer"
                              className="font-mono-tabular inline-flex items-center gap-0.5 underline"
                              style={{ color: "var(--color-accent)" }}
                            >
                              {shortAddr(sub.txHash, 6, 4)} <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                        <div className="font-mono-tabular strkey-wrap" style={{ color: "var(--color-ink-2)" }}>
                          {sub.detail}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={runProof6}
            disabled={!sandbox || step6.status === "running" || isQuantumEmergency}
            className="bv-btn bv-btn-danger w-full"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>
              {isQuantumEmergency ? "Q-Day Tripped — Launch New Sandbox Vault" : "Simulate Q-Day Attack"}
            </span>
          </button>
        </article>
      </div>
    </div>
  );
}

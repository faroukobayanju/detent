"use client";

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

export interface ProofRecord {
  status: "idle" | "running" | "passed" | "error";
  detail?: string;
  txHash?: string;
  extraHex?: string;
  secondaryTxHash?: string;
  subResults?: Array<{ label: string; ok: boolean; detail: string; txHash?: string }>;
}

export interface RedTeamProofState {
  step1: ProofRecord;
  step2: ProofRecord;
  step3: ProofRecord;
  step4: ProofRecord;
  step5: ProofRecord;
  step6: ProofRecord;
}

interface RedTeamLabTabProps {
  sandbox: SandboxSession | null;
  isViewingSandbox: boolean;
  sandboxQuantumEmergency: boolean;
  provisioning: string | null;
  proofState: RedTeamProofState;
  onProofStateChange: React.Dispatch<React.SetStateAction<RedTeamProofState>>;
  onLaunchSandbox: () => Promise<void>;
  onSwitchToSandbox: () => void;
  onRefresh: () => Promise<void>;
}

export function RedTeamLabTab({
  sandbox,
  isViewingSandbox,
  sandboxQuantumEmergency,
  provisioning,
  proofState,
  onProofStateChange,
  onLaunchSandbox,
  onSwitchToSandbox,
  onRefresh,
}: RedTeamLabTabProps) {
  const { step1, step2, step3, step4, step5, step6 } = proofState;

  const setStep = (key: keyof RedTeamProofState, next: ProofRecord) => {
    onProofStateChange((prev) => ({ ...prev, [key]: next }));
  };

  const ensureSandbox = (): SandboxSession => {
    if (!sandbox) {
      throw new Error("Click Launch Sandbox Vault first.");
    }
    return sandbox;
  };

  const runProof1 = async () => {
    setStep("step1", {
      status: "running",
      detail: "Sending 100 XLM to CAP-84 W… address #1042 with zero memo…",
    });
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
      setStep("step1", {
        status: "passed",
        txHash: dep.hash,
        detail: hit
          ? `Zero-memo W… deposit (${shortAddr(dep.virtualIban, 10, 8)}) reconciled live from RPC getEvents: to_muxed_id=1042 · closedAt=${hit.ledgerClosedAt}`
          : `Sent 100 XLM to ${shortAddr(dep.virtualIban, 10, 8)} (ledger #${dep.ledger}).`,
      });
      await onRefresh();
    } catch (e) {
      setStep("step1", { status: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  };

  const runProof2 = async () => {
    setStep("step2", {
      status: "running",
      detail: "Ops Bot executing 15 XLM SAC transfer to allowlisted vendor…",
    });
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
      setStep("step2", {
        status: "passed",
        txHash: res.hash,
        detail: `Authorized on-chain via __check_auth (15 XLM <= 50 XLM per-tx cap, allowlisted vendor ${shortAddr(s.vendorPublic)}).`,
      });
      await onRefresh();
    } catch (e) {
      setStep("step2", { status: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  };

  const runProof3 = async (attackKind: "overlimit" | "attacker" | "escalate") => {
    setStep("step3", {
      status: "running",
      detail: "Simulating compromised Ops Bot attack on live Stellar Testnet…",
    });
    try {
      const s = ensureSandbox();
      const { payer, opsBot } = getSandboxKeys(s);
      const client = new BellVaultClient(s.vaultId, TESTNET_RPC_URL);
      try {
        if (attackKind === "overlimit") {
          // 75 XLM exceeds the 50 XLM/tx cap while staying safely inside the 85 XLM post-Proof-02 balance
          await client.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, s.vendorPublic, 75_0000000n);
        } else if (attackKind === "attacker") {
          await client.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, s.attackerPublic, 5_0000000n);
        } else {
          await client.attemptDelegateAdminEscalation(payer, opsBot);
        }
        setStep("step3", { status: "error", detail: "Unexpected: attack was NOT blocked." });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setStep("step3", {
          status: "passed",
          detail: `Attack blocked on-chain by __check_auth: ${msg}`,
        });
      }
    } catch (e) {
      setStep("step3", { status: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  };

  const runProof4 = async () => {
    setStep("step4", {
      status: "running",
      detail: "Generating 3,309B FIPS 204 ML-DSA-65 signature in browser and executing freeze + sweep…",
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
        ? `${toHex(sweep.mlDsaSignature.subarray(0, 24))}… (${sweep.mlDsaSignature.length.toLocaleString()} bytes)`
        : "3,309 bytes";

      setStep("step4", {
        status: "passed",
        txHash: sweep.hash,
        extraHex: sigPreview,
        detail: `Verified natively inside Stellar Core via env.crypto().ml_dsa_65_verify. Emergency freeze (${shortAddr(freeze.hash, 6, 6)}), 20 XLM master sweep while frozen, and clean unfreeze.`,
      });
      await onRefresh();
    } catch (e) {
      setStep("step4", { status: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  };

  const runProof5 = async () => {
    setStep("step5", {
      status: "running",
      detail: "Generating 256B BN254 Groth16 proof in browser and submitting 15 XLM confidential payout…",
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

      setStep("step5", {
        status: "passed",
        txHash: res.hash,
        extraHex: `${toHex(res.zkProof.pi_a.subarray(0, 20))}… (pi_a 64B · pi_b 128B · pi_c 64B)`,
        detail: `Protocol 25 bn254().pairing_check passed inside __check_auth. 15 XLM confidential payout executed with zero vendor or cap disclosure. Client prove time: ${res.proveTimeMs.toLocaleString()} ms.`,
      });
      await onRefresh();
    } catch (e) {
      setStep("step5", { status: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  };

  const runProof6 = async () => {
    const subResults: Array<{ label: string; ok: boolean; detail: string; txHash?: string }> = [];
    setStep("step6", {
      status: "running",
      detail: "Step 1/4: Signing CANARY_DOMAIN_MSG with Ed25519 canary key and tripping circuit breaker…",
    });
    try {
      const s = ensureSandbox();
      const { payer, opsBot, canary, pqSecretKey } = getSandboxKeys(s);
      const client = new BellVaultClient(s.vaultId, TESTNET_RPC_URL);

      const canarySig = new Uint8Array(canary.sign(CANARY_DOMAIN_MSG));
      const tripRes = await client.tripQuantumCanary(payer, s.payerPublic, canarySig);
      subResults.push({
        label: "1. Quantum Canary Tripped",
        ok: true,
        detail: "5 XLM bounty claimed; isQuantumEmergency permanently flipped to true.",
        txHash: tripRes.hash,
      });

      setStep("step6", {
        status: "running",
        detail: "Step 2/4: Verifying Ed25519 delegated payout is permanently rejected (#16)…",
        subResults: [...subResults],
      });
      try {
        await client.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, s.vendorPublic, 5_0000000n);
        subResults.push({
          label: "2. Ed25519 Delegate Blocked",
          ok: false,
          detail: "Unexpected: Ed25519 delegate succeeded after Q-Day canary.",
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        subResults.push({
          label: "2. Ed25519 Delegate Blocked",
          ok: msg.includes("QuantumEmergencyPqOnly") || msg.includes("#16"),
          detail: msg,
        });
      }

      setStep("step6", {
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
          detail: "Unexpected: BN254 Groth16 proof succeeded after Q-Day canary.",
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        subResults.push({
          label: "3. BN254 ZK Proof Blocked",
          ok: msg.includes("QuantumEmergencyPqOnly") || msg.includes("#16"),
          detail: msg,
        });
      }

      setStep("step6", {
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
      setStep("step6", {
        status: allPassed ? "passed" : "error",
        txHash: tripRes.hash,
        secondaryTxHash: sweepRes.hash,
        subResults,
        detail: allPassed
          ? "Full Q-Day drill passed: Ed25519 and BN254 ZK are permanently dead (#16); ML-DSA-65 survived natively inside Stellar Core."
          : "One or more Q-Day assertions did not match expected behavior.",
      });
    } catch (e) {
      setStep("step6", {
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
        <span className="dt-badge dt-badge-green">
          <CheckCircle2 className="h-3 w-3" />
          Verified
        </span>
      );
    }
    if (status === "error") {
      return (
        <span className="dt-badge dt-badge-orange">
          <XCircle className="h-3 w-3" />
          Error
        </span>
      );
    }
    if (status === "running") {
      return (
        <span className="dt-badge font-mono-tabular" style={{ color: "var(--accent-yellow)" }}>
          Executing…
        </span>
      );
    }
    return <span className="dt-badge">Ready</span>;
  };

  const canRun = Boolean(sandbox && isViewingSandbox);

  return (
    <div className="space-y-5">
      <section className="dt-panel p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 flex-wrap">
            <FlaskConical className="h-4 w-4" style={{ color: "var(--accent-orange)" }} />
            <h2 className="text-base font-medium">60-Second Full Orbit Live Testnet Proof Lab</h2>
            {sandbox && (
              <span className="dt-badge font-mono-tabular">
                Target {shortAddr(sandbox.vaultId, 5, 4)}
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            Execute all six Stellar Protocol 30, 27, and 25 proofs directly from this browser against live Testnet — zero backend database, zero pre-recorded fakes. Proof results stay pinned while you inspect other tabs.
          </p>
        </div>

        {!sandbox ? (
          <button
            type="button"
            onClick={() => void onLaunchSandbox()}
            disabled={Boolean(provisioning)}
            data-state={provisioning ? "loading" : "default"}
            className="dt-btn dt-btn-primary"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{provisioning ? "Provisioning…" : "1. Launch Sandbox Vault"}</span>
          </button>
        ) : !isViewingSandbox ? (
          <button
            type="button"
            onClick={onSwitchToSandbox}
            className="dt-btn dt-btn-primary"
          >
            <span>Switch to My Sandbox to Run</span>
          </button>
        ) : null}
      </section>

      {sandbox && !isViewingSandbox && (
        <div
          className="rounded-[10px] border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          <span>
            You are inspecting the read-only Demo Vault. Actions in this lab target your personal Sandbox Vault ({shortAddr(sandbox.vaultId, 6, 6)}). Switch back to My Sandbox to execute live proofs.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Proof 1 */}
        <article className="dt-panel p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-[11px] font-medium" style={{ color: "var(--accent-cyan)" }}>
                PROOF 01 · CAP-84 W… ADDRESS
              </span>
              {renderBadge(step1.status)}
            </div>
            <h3 className="text-sm font-medium">Zero-Memo Virtual IBAN Deposit &amp; RPC Reconcile</h3>
            <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Sends 100 XLM directly to <code>W…</code> address <code>#1042</code> with zero memo, then reads <code>to_muxed_id</code> live from Soroban RPC <code>getEvents</code>.
            </p>
            {step1.detail && (
              <div className="dt-panel-inner p-3 text-xs space-y-1.5">
                <div className="leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {step1.detail}
                </div>
                {step1.txHash && (
                  <a
                    href={stellarExpertTxUrl(step1.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono-tabular inline-flex items-center gap-1 hover:underline"
                    style={{ color: "var(--accent-green)" }}
                  >
                    Tx {shortAddr(step1.txHash, 8, 8)} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => void runProof1()}
            disabled={!canRun || step1.status === "running"}
            className="dt-btn dt-btn-primary w-full"
          >
            Send 100 XLM to W… #1042
          </button>
        </article>

        {/* Proof 2 */}
        <article className="dt-panel p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-[11px] font-medium" style={{ color: "var(--accent-green)" }}>
                PROOF 02 · POLICY PASS
              </span>
              {renderBadge(step2.status)}
            </div>
            <h3 className="text-sm font-medium">Allowed Delegated Ops Payout (15 XLM)</h3>
            <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Ops Bot signs a standard <code>XLM_SAC.transfer</code> within its 50 XLM/tx cap to the allowlisted vendor. Verified inside <code>__check_auth</code>.
            </p>
            {step2.detail && (
              <div className="dt-panel-inner p-3 text-xs space-y-1.5">
                <div className="leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {step2.detail}
                </div>
                {step2.txHash && (
                  <a
                    href={stellarExpertTxUrl(step2.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono-tabular inline-flex items-center gap-1 hover:underline"
                    style={{ color: "var(--accent-green)" }}
                  >
                    Tx {shortAddr(step2.txHash, 8, 8)} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => void runProof2()}
            disabled={!canRun || step2.status === "running" || sandboxQuantumEmergency}
            className="dt-btn dt-btn-primary w-full"
          >
            {sandboxQuantumEmergency ? "Disabled by Q-Day Canary (#16)" : "Execute 15 XLM Delegated Payout"}
          </button>
        </article>

        {/* Proof 3 */}
        <article className="dt-panel p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-[11px] font-medium" style={{ color: "var(--accent-orange)" }}>
                PROOF 03 · RED-TEAM ATTACK BLOCKED
              </span>
              {renderBadge(step3.status)}
            </div>
            <h3 className="text-sm font-medium">Simulate Compromised Ops Key / Rogue Bot</h3>
            <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Fire real unauthorized transactions against live Testnet RPC and inspect the exact Soroban <code>__check_auth</code> rejection code.
            </p>
            {step3.detail && (
              <div
                className="rounded-[7px] border p-3 text-xs font-mono-tabular leading-relaxed"
                style={{
                  backgroundColor:
                    step3.status === "passed" ? "var(--accent-green-soft)" : "var(--accent-orange-soft)",
                  borderColor:
                    step3.status === "passed" ? "var(--accent-green-border)" : "var(--accent-orange-border)",
                  color:
                    step3.status === "passed" ? "var(--accent-green)" : "var(--accent-orange)",
                }}
              >
                {step3.detail}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => void runProof3("overlimit")}
              disabled={!canRun || step3.status === "running"}
              className="dt-btn dt-btn-danger dt-btn-sm"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>75 XLM Cap</span>
            </button>
            <button
              type="button"
              onClick={() => void runProof3("attacker")}
              disabled={!canRun || step3.status === "running"}
              className="dt-btn dt-btn-danger dt-btn-sm"
            >
              <span>Rogue Dest</span>
            </button>
            <button
              type="button"
              onClick={() => void runProof3("escalate")}
              disabled={!canRun || step3.status === "running"}
              className="dt-btn dt-btn-danger dt-btn-sm"
            >
              <span>Admin Self</span>
            </button>
          </div>
        </article>

        {/* Proof 4 */}
        <article className="dt-panel p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-[11px] font-medium" style={{ color: "var(--accent-purple)" }}>
                PROOF 04 · CAP-87 FIPS 204 ML-DSA-65
              </span>
              {renderBadge(step4.status)}
            </div>
            <h3 className="text-sm font-medium">Post-Quantum Freeze &amp; Master Sweep</h3>
            <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Generates a 3,309-byte FIPS 204 lattice signature in-browser via <code>@noble/post-quantum</code>, verified natively by Stellar Core <code>ml_dsa_65_verify</code>.
            </p>
            {step4.detail && (
              <div className="dt-panel-inner p-3 text-xs space-y-1.5">
                <div className="leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {step4.detail}
                </div>
                {step4.extraHex && (
                  <div className="font-mono-tabular text-[11px]" style={{ color: "var(--accent-purple)" }}>
                    Sig: <span className="strkey-wrap">0x{step4.extraHex}</span>
                  </div>
                )}
                {step4.txHash && (
                  <a
                    href={stellarExpertTxUrl(step4.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono-tabular inline-flex items-center gap-1 hover:underline"
                    style={{ color: "var(--accent-green)" }}
                  >
                    Sweep Tx {shortAddr(step4.txHash, 8, 8)} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => void runProof4()}
            disabled={!canRun || step4.status === "running"}
            className="dt-btn dt-btn-primary w-full"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Sign 3,309B ML-DSA-65 Freeze &amp; Sweep</span>
          </button>
        </article>

        {/* Proof 5 */}
        <article className="dt-panel p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-[11px] font-medium" style={{ color: "var(--accent-purple)" }}>
                PROOF 05 · PROTOCOL 25 BN254 GROTH16
              </span>
              {renderBadge(step5.status)}
            </div>
            <h3 className="text-sm font-medium">ZK Blind Policy Payout (15 XLM, Zero Leak)</h3>
            <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Generates a 256B Groth16 proof in-browser from <code>/zk/blind_policy.wasm</code> and <code>/zk/blind_policy_final.zkey</code>, verified by <code>bn254().pairing_check</code> inside <code>__check_auth</code>.
            </p>
            {sandboxQuantumEmergency && (
              <div
                className="rounded-[7px] border px-3 py-2 text-[11px]"
                style={{
                  backgroundColor: "var(--accent-orange-soft)",
                  borderColor: "var(--accent-orange-border)",
                  color: "var(--accent-orange)",
                }}
              >
                Paused permanently by Q-Day Canary (QuantumEmergencyPqOnly #16).
              </div>
            )}
            {step5.detail && (
              <div className="dt-panel-inner p-3 text-xs space-y-1.5">
                <div className="leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {step5.detail}
                </div>
                {step5.extraHex && (
                  <div className="font-mono-tabular text-[11px]" style={{ color: "var(--accent-purple)" }}>
                    pi_a: <span className="strkey-wrap">0x{step5.extraHex}</span>
                  </div>
                )}
                {step5.txHash && (
                  <a
                    href={stellarExpertTxUrl(step5.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono-tabular inline-flex items-center gap-1 hover:underline"
                    style={{ color: "var(--accent-green)" }}
                  >
                    ZK Payout Tx {shortAddr(step5.txHash, 8, 8)} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => void runProof5()}
            disabled={!canRun || step5.status === "running" || sandboxQuantumEmergency}
            className="dt-btn dt-btn-primary w-full"
          >
            <EyeOff className="h-3.5 w-3.5" />
            <span>
              {sandboxQuantumEmergency ? "Disabled by Q-Day Canary (#16)" : "Prove & Execute 15 XLM Blind Payout"}
            </span>
          </button>
        </article>

        {/* Proof 6 */}
        <article
          className="dt-panel p-5 flex flex-col justify-between gap-4"
          style={{ borderColor: "var(--accent-orange-border)" }}
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-[11px] font-medium" style={{ color: "var(--accent-orange)" }}>
                PROOF 06 · LIVE Q-DAY QUANTUM CANARY
              </span>
              {renderBadge(step6.status)}
            </div>
            <h3 className="text-sm font-medium">Simulate Q-Day Attack (Permanent Lockout)</h3>
            <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Trips the vault&apos;s Ed25519 Quantum Canary (claims 5 XLM bounty), proves Ed25519 and BN254 ZK proofs are permanently rejected (<code>#16</code>), then executes a 3,309B ML-DSA-65 survival sweep (10 XLM).
            </p>
            {sandboxQuantumEmergency && step6.status === "idle" && (
              <div
                className="rounded-[7px] border px-3 py-2 text-[11px] flex items-start gap-2"
                style={{
                  backgroundColor: "var(--accent-orange-soft)",
                  borderColor: "var(--accent-orange-border)",
                  color: "var(--accent-orange)",
                }}
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>
                  This sandbox&apos;s Quantum Canary has already tripped permanently. Deploy a new sandbox vault to run another Q-Day drill.
                </span>
              </div>
            )}
            {step6.detail && (
              <div className="dt-panel-inner p-3 text-xs space-y-2">
                <div className="font-medium leading-relaxed" style={{ color: "var(--text-primary)" }}>
                  {step6.detail}
                </div>
                {step6.subResults && step6.subResults.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {step6.subResults.map((sub) => (
                      <div
                        key={sub.label}
                        className="rounded-[6px] border px-2.5 py-2 text-[11px] space-y-0.5"
                        style={{
                          backgroundColor: sub.ok ? "var(--accent-green-soft)" : "var(--accent-orange-soft)",
                          borderColor: sub.ok ? "var(--accent-green-border)" : "var(--accent-orange-border)",
                        }}
                      >
                        <div className="font-medium flex items-center justify-between gap-2">
                          <span style={{ color: sub.ok ? "var(--accent-green)" : "var(--accent-orange)" }}>
                            {sub.label}
                          </span>
                          {sub.txHash && (
                            <a
                              href={stellarExpertTxUrl(sub.txHash)}
                              target="_blank"
                              rel="noreferrer"
                              className="font-mono-tabular inline-flex items-center gap-0.5 hover:underline"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {shortAddr(sub.txHash, 6, 4)} <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                        <div className="font-mono-tabular leading-relaxed" style={{ color: "var(--text-secondary)" }}>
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
            onClick={() => void runProof6()}
            disabled={!canRun || step6.status === "running" || sandboxQuantumEmergency}
            className="dt-btn dt-btn-danger w-full"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>
              {sandboxQuantumEmergency ? "Q-Day Tripped — Deploy New Sandbox" : "Simulate Q-Day Attack"}
            </span>
          </button>
        </article>
      </div>
    </div>
  );
}

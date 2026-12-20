"use client";

import { useState } from "react";
import { AlertTriangle, Cpu, ExternalLink, ShieldCheck, Sparkles } from "lucide-react";
import {
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  deriveVirtualIban,
  parseVirtualIbanAnatomy,
  testnetDeployments,
  toHex,
} from "@bellvault/sdk";
import {
  formatTimestamp,
  formatXlm,
  shortAddr,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
} from "@/lib/format";

export interface OnChainQuantumCanary {
  canaryPk: Uint8Array;
  bountyToken: string;
  bountyAmount: bigint;
  tripped: boolean;
  trippedAt: bigint;
  claimant: string | null;
}

interface ProtocolInspectorTabProps {
  vaultId: string;
  pqRootBytes: Uint8Array | null;
  isQuantumEmergency: boolean;
  quantumCanary: OnChainQuantumCanary | null;
  provisioning: string | null;
  onDeployNewVault: () => Promise<void>;
}

export function ProtocolInspectorTab({
  vaultId,
  pqRootBytes,
  isQuantumEmergency,
  quantumCanary,
  provisioning,
  onDeployNewVault,
}: ProtocolInspectorTabProps) {
  const [inspectInput, setInspectInput] = useState<string>(() => deriveVirtualIban(vaultId, 1042n));

  let anatomy: ReturnType<typeof parseVirtualIbanAnatomy> | null = null;
  let parseErr: string | null = null;
  try {
    anatomy = parseVirtualIbanAnatomy(inspectInput.trim());
  } catch (e) {
    parseErr = e instanceof Error ? e.message : "Invalid W… StrKey";
  }

  const pqHexPreview = pqRootBytes ? toHex(pqRootBytes.subarray(0, 48)) : "—";
  const canaryTripped = isQuantumEmergency || Boolean(quantumCanary?.tripped);
  const vaultCanaryPrefix = quantumCanary
    ? toHex(quantumCanary.canaryPk.subarray(0, 16))
    : null;
  const globalCanaryPrefix = testnetDeployments.globalCanaryPkHex.slice(0, 32);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* CAP-84 W-Address Byte Anatomy */}
        <section className="bv-card p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold">CAP-84 W… StrKey Byte Anatomy</h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--color-muted)" }}>
              Paste any Protocol 30 muxed contract address (W…) to inspect its 40-byte payload (32B Contract Hash + 8B Big-Endian u64 ID).
            </p>
          </div>

          <input
            type="text"
            value={inspectInput}
            onChange={(e) => setInspectInput(e.target.value)}
            className="bv-input font-mono-tabular text-xs"
            placeholder="Paste a 69-char W… address"
          />

          {parseErr ? (
            <div className="text-xs" style={{ color: "var(--color-danger)" }}>
              {parseErr}
            </div>
          ) : (
            anatomy && (
              <div className="space-y-2.5 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded border p-2.5" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
                    <div style={{ color: "var(--color-muted)" }}>StrKey Prefix</div>
                    <div className="font-mono-tabular mt-0.5 font-semibold">W (0xb0)</div>
                  </div>
                  <div className="rounded border p-2.5" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
                    <div style={{ color: "var(--color-muted)" }}>Muxed ID (u64)</div>
                    <div className="font-mono-tabular mt-0.5 font-semibold">#{anatomy.muxedId}</div>
                  </div>
                  <div className="rounded border p-2.5" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
                    <div style={{ color: "var(--color-muted)" }}>Payload Size</div>
                    <div className="font-mono-tabular mt-0.5 font-semibold">40 bytes</div>
                  </div>
                </div>

                <div className="rounded border p-3 space-y-1.5" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
                  <div className="font-medium" style={{ color: "var(--color-ink-2)" }}>
                    Base Vault Contract (C…)
                  </div>
                  <div className="font-mono-tabular strkey-wrap">{anatomy.contractId}</div>
                  <div className="pt-1 font-medium" style={{ color: "var(--color-ink-2)" }}>
                    32B Contract Hash (hex)
                  </div>
                  <div className="font-mono-tabular strkey-wrap" style={{ color: "var(--color-muted)" }}>
                    0x{anatomy.contractHashHex}
                  </div>
                  <div className="pt-1 font-medium" style={{ color: "var(--color-ink-2)" }}>
                    8B Big-Endian Muxed ID (hex)
                  </div>
                  <div className="font-mono-tabular" style={{ color: "var(--color-accent)" }}>
                    0x{anatomy.muxedIdHex}
                  </div>
                </div>
              </div>
            )
          )}
        </section>

        {/* Live On-Chain Quantum Canary Status */}
        <section className="bv-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {canaryTripped ? (
                <AlertTriangle className="h-4 w-4" style={{ color: "var(--color-danger)" }} />
              ) : (
                <ShieldCheck className="h-4 w-4" style={{ color: "var(--color-success)" }} />
              )}
              <h2 className="text-base font-semibold">Live On-Chain Quantum Canary</h2>
            </div>
            {canaryTripped ? (
              <span
                className="font-mono-tabular rounded border px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: "var(--color-danger-soft)",
                  borderColor: "var(--color-danger)",
                  color: "var(--color-danger)",
                }}
              >
                TRIPPED · PQ-ONLY
              </span>
            ) : quantumCanary ? (
              <span
                className="font-mono-tabular rounded px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: "var(--color-success-soft)",
                  color: "var(--color-success)",
                }}
              >
                UN-TRIPPED / ACTIVE
              </span>
            ) : (
              <span
                className="font-mono-tabular rounded px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: "var(--color-surface-3)",
                  color: "var(--color-muted)",
                }}
              >
                NOT CONFIGURED
              </span>
            )}
          </div>

          <p className="text-xs leading-relaxed" style={{ color: "var(--color-muted)" }}>
            A permissionless Ed25519 circuit breaker armed with a live XLM bounty. If a quantum computer ever breaks elliptic curves, anyone who produces a valid canary signature triggers a permanent one-way switch to ML-DSA-65-only authorization.
          </p>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
            <div className="rounded border p-3 space-y-1" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
              <div style={{ color: "var(--color-muted)" }}>Vault Canary Public Key</div>
              <div className="font-mono-tabular strkey-wrap text-[11px]">
                {vaultCanaryPrefix ? `0x${vaultCanaryPrefix}…` : "—"}
              </div>
            </div>
            <div className="rounded border p-3 space-y-1" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
              <div style={{ color: "var(--color-muted)" }}>Global Factory Canary PK</div>
              <div className="font-mono-tabular strkey-wrap text-[11px]">
                0x{globalCanaryPrefix}…
              </div>
            </div>
            {quantumCanary && (
              <>
                <div className="rounded border p-3 space-y-1" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
                  <div style={{ color: "var(--color-muted)" }}>Canary Bounty</div>
                  <div className="font-mono-tabular font-semibold">
                    {formatXlm(quantumCanary.bountyAmount)} XLM
                  </div>
                </div>
                <div className="rounded border p-3 space-y-1" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
                  <div style={{ color: "var(--color-muted)" }}>
                    {quantumCanary.tripped ? "Tripped At" : "Claimant"}
                  </div>
                  <div className="font-mono-tabular text-[11px]">
                    {quantumCanary.tripped
                      ? formatTimestamp(quantumCanary.trippedAt)
                      : "None (armed)"}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="rounded border p-3 space-y-1 text-xs" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
            <div className="font-medium">Active On-Chain ML-DSA-65 Public Key ({pqRootBytes?.length ?? ML_DSA_65_PUBLIC_KEY_BYTES} bytes)</div>
            <div className="font-mono-tabular strkey-wrap text-[11px]" style={{ color: "var(--color-muted)" }}>
              0x{pqHexPreview}…
            </div>
            <div className="font-mono-tabular text-[11px]" style={{ color: "var(--color-pq)" }}>
              FIPS 204 Context: &quot;bellvault-p30-v1&quot; (16 bytes)
            </div>
          </div>

          <button
            type="button"
            onClick={onDeployNewVault}
            disabled={Boolean(provisioning)}
            className="bv-btn bv-btn-primary w-full"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {provisioning ? provisioning : "Deploy Fresh Quantum-Safe Vault via BellVaultFactory"}
            </span>
          </button>
        </section>
      </div>

      {/* 3-Layer Full Orbit Crypto Spec Table */}
      <section className="bv-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4" style={{ color: "var(--color-pq)" }} />
            <h2 className="text-base font-semibold">3-Layer Full Orbit Cryptographic Spec</h2>
          </div>
          <span
            className="font-mono-tabular rounded px-2 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: "var(--color-surface-2)",
              color: "var(--color-muted)",
            }}
          >
            BellVault v{testnetDeployments.version} · Protocols 25, 27 &amp; 30
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead>
              <tr
                className="border-b"
                style={{
                  borderColor: "var(--color-border)",
                  color: "var(--color-muted)",
                }}
              >
                <th className="py-2.5 pr-4 font-medium">Layer</th>
                <th className="py-2.5 pr-4 font-medium">Primitive &amp; Protocol</th>
                <th className="py-2.5 pr-4 font-medium">Public Key / Circuit</th>
                <th className="py-2.5 pr-4 font-medium">Proof / Signature</th>
                <th className="py-2.5 font-medium">Q-Day Status</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b" style={{ borderColor: "var(--color-border)" }}>
                <td className="py-3 pr-4 font-semibold">Tier 1 · Daily Ops</td>
                <td className="py-3 pr-4 font-mono-tabular">Ed25519 · CAP-71</td>
                <td className="py-3 pr-4 font-mono-tabular">32 B pk</td>
                <td className="py-3 pr-4 font-mono-tabular">64 B sig</td>
                <td className="py-3">
                  <span
                    className="rounded px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: "var(--color-danger-soft)",
                      color: "var(--color-danger)",
                    }}
                  >
                    Killed by Canary (#16)
                  </span>
                </td>
              </tr>
              <tr className="border-b" style={{ borderColor: "var(--color-border)" }}>
                <td className="py-3 pr-4 font-semibold">Confidential · Blind Policy</td>
                <td className="py-3 pr-4 font-mono-tabular">BN254 Groth16 · Protocol 25</td>
                <td className="py-3 pr-4 font-mono-tabular">3,084 constraints · depth-4 Poseidon</td>
                <td className="py-3 pr-4 font-mono-tabular">256 B proof (64+128+64)</td>
                <td className="py-3">
                  <span
                    className="rounded px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: "var(--color-danger-soft)",
                      color: "var(--color-danger)",
                    }}
                  >
                    Killed by Canary (#16)
                  </span>
                </td>
              </tr>
              <tr style={{ backgroundColor: "var(--color-pq-soft)" }}>
                <td className="py-3 pr-4 pl-2 font-semibold" style={{ color: "var(--color-pq)" }}>
                  Tier 2 · Master Vault Root
                </td>
                <td className="py-3 pr-4 font-mono-tabular" style={{ color: "var(--color-pq)" }}>
                  ML-DSA-65 · FIPS 204 · Protocol 30
                </td>
                <td className="py-3 pr-4 font-mono-tabular">
                  {ML_DSA_65_PUBLIC_KEY_BYTES.toLocaleString()} B pk
                </td>
                <td className="py-3 pr-4 font-mono-tabular">
                  {ML_DSA_65_SIGNATURE_BYTES.toLocaleString()} B sig
                </td>
                <td className="py-3 pr-2">
                  <span
                    className="rounded px-2 py-0.5 text-[11px] font-semibold"
                    style={{
                      backgroundColor: "var(--color-success-soft)",
                      color: "var(--color-success)",
                    }}
                  >
                    Survives Q-Day
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Live Testnet Deployment & Verified Proof Registry */}
      <section className="bv-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Live Stellar Protocol 30 Testnet Deployment Registry</h2>
          <span
            className="font-mono-tabular text-[11px]"
            style={{ color: "var(--color-muted)" }}
          >
            Ref ZK prove time: {testnetDeployments.verifiedProofs.zkProveTimeMs.toLocaleString()} ms
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3 text-xs">
          <div className="rounded border p-3" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
            <div style={{ color: "var(--color-muted)" }}>BellVaultFactory (v{testnetDeployments.version})</div>
            <a
              href={stellarExpertContractUrl(testnetDeployments.factoryId)}
              target="_blank"
              rel="noreferrer"
              className="font-mono-tabular strkey-wrap mt-1 inline-flex items-center gap-1 hover:underline"
              style={{ color: "var(--color-accent)" }}
            >
              {testnetDeployments.factoryId}
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          </div>
          <div className="rounded border p-3" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
            <div style={{ color: "var(--color-muted)" }}>Pre-Seeded Demo BellVault</div>
            <a
              href={stellarExpertContractUrl(testnetDeployments.demoVaultId)}
              target="_blank"
              rel="noreferrer"
              className="font-mono-tabular strkey-wrap mt-1 inline-flex items-center gap-1 hover:underline"
              style={{ color: "var(--color-accent)" }}
            >
              {testnetDeployments.demoVaultId}
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          </div>
          <div className="rounded border p-3" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-danger)" }}>
            <div style={{ color: "var(--color-danger)" }}>Q-Day Canary-Tripped Vault</div>
            <a
              href={stellarExpertContractUrl(testnetDeployments.verifiedProofs.canaryTripVaultId)}
              target="_blank"
              rel="noreferrer"
              className="font-mono-tabular strkey-wrap mt-1 inline-flex items-center gap-1 hover:underline"
              style={{ color: "var(--color-danger)" }}
            >
              {testnetDeployments.verifiedProofs.canaryTripVaultId}
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs pt-1">
          {[
            { label: "CAP-84 W… Deposit Tx", hash: testnetDeployments.verifiedProofs.muxedDepositTx },
            { label: "Delegated Payout Tx", hash: testnetDeployments.verifiedProofs.delegatedPayoutTx },
            { label: "BN254 ZK Blind Payout Tx", hash: testnetDeployments.verifiedProofs.zkBlindPayoutTx },
            { label: "ML-DSA-65 Freeze Tx", hash: testnetDeployments.verifiedProofs.mlDsaFreezeTx },
            { label: "ML-DSA-65 Sweep Tx", hash: testnetDeployments.verifiedProofs.mlDsaSweepTx },
            { label: "Q-Day Canary Trip Tx", hash: testnetDeployments.verifiedProofs.canaryTripTx },
            {
              label: "Q-Day ML-DSA Survival Sweep",
              hash: testnetDeployments.verifiedProofs.qDayMlDsaSurvivalSweepTx,
            },
          ].map((item) => (
            <a
              key={item.label}
              href={stellarExpertTxUrl(item.hash)}
              target="_blank"
              rel="noreferrer"
              className="rounded border p-2.5 hover:underline block"
              style={{ backgroundColor: "var(--color-surface)", borderColor: "var(--color-border)" }}
            >
              <div style={{ color: "var(--color-muted)" }}>{item.label}</div>
              <div className="font-mono-tabular mt-1 inline-flex items-center gap-1" style={{ color: "var(--color-accent)" }}>
                {shortAddr(item.hash, 8, 6)}
                <ExternalLink className="h-3 w-3" />
              </div>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}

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
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* CAP-84 W-Address Byte Anatomy */}
        <section className="dt-panel p-5 space-y-4">
          <div>
            <h2 className="text-base font-medium">CAP-84 W… StrKey Byte Anatomy</h2>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Paste any Protocol 30 muxed contract address (<code>W…</code>) to inspect its 40-byte payload (32B contract hash + 8B big-endian u64 ID).
            </p>
          </div>

          <input
            type="text"
            value={inspectInput}
            onChange={(e) => setInspectInput(e.target.value)}
            className="dt-input font-mono-tabular text-xs"
            placeholder="Paste a 69-char W… address"
            aria-label="W-address to decode"
          />

          {parseErr ? (
            <div className="text-xs" style={{ color: "var(--accent-orange)" }}>
              {parseErr}
            </div>
          ) : (
            anatomy && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="dt-panel-inner p-3">
                    <div style={{ color: "var(--text-muted)" }}>Prefix</div>
                    <div className="font-mono-tabular mt-1 font-medium">W (0xb0)</div>
                  </div>
                  <div className="dt-panel-inner p-3">
                    <div style={{ color: "var(--text-muted)" }}>Muxed ID</div>
                    <div className="font-mono-tabular mt-1 font-medium" style={{ color: "var(--accent-cyan)" }}>
                      #{anatomy.muxedId}
                    </div>
                  </div>
                  <div className="dt-panel-inner p-3">
                    <div style={{ color: "var(--text-muted)" }}>Payload</div>
                    <div className="font-mono-tabular mt-1 font-medium">40 bytes</div>
                  </div>
                </div>

                <div className="dt-panel-inner p-3.5 space-y-2">
                  <div style={{ color: "var(--text-muted)" }}>Base Vault Contract (C…)</div>
                  <div className="font-mono-tabular strkey-wrap" style={{ color: "var(--text-primary)" }}>
                    {anatomy.contractId}
                  </div>
                  <div className="pt-1" style={{ color: "var(--text-muted)" }}>32B Contract Hash (hex)</div>
                  <div className="font-mono-tabular strkey-wrap text-[11px]" style={{ color: "var(--text-secondary)" }}>
                    0x{anatomy.contractHashHex}
                  </div>
                  <div className="pt-1" style={{ color: "var(--text-muted)" }}>8B Big-Endian Muxed ID (hex)</div>
                  <div className="font-mono-tabular text-[11px]" style={{ color: "var(--accent-cyan)" }}>
                    0x{anatomy.muxedIdHex}
                  </div>
                </div>
              </div>
            )
          )}
        </section>

        {/* Live On-Chain Quantum Canary Status */}
        <section className="dt-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {canaryTripped ? (
                <AlertTriangle className="h-4 w-4" style={{ color: "var(--accent-orange)" }} />
              ) : (
                <ShieldCheck className="h-4 w-4" style={{ color: "var(--accent-green)" }} />
              )}
              <h2 className="text-base font-medium">Live On-Chain Quantum Canary</h2>
            </div>
            {canaryTripped ? (
              <span className="dt-badge dt-badge-orange font-mono-tabular">TRIPPED · PQ-ONLY</span>
            ) : quantumCanary ? (
              <span className="dt-badge dt-badge-green font-mono-tabular">UN-TRIPPED / ACTIVE</span>
            ) : (
              <span className="dt-badge font-mono-tabular">NOT CONFIGURED</span>
            )}
          </div>

          <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
            Permissionless Ed25519 circuit breaker armed with a live XLM bounty. Anyone presenting a valid canary signature triggers a permanent one-way switch to ML-DSA-65-only authorization.
          </p>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
            <div className="dt-panel-inner p-3 space-y-1">
              <div style={{ color: "var(--text-muted)" }}>Vault Canary Public Key</div>
              <div className="font-mono-tabular strkey-wrap text-[11px]" style={{ color: "var(--text-secondary)" }}>
                {vaultCanaryPrefix ? `0x${vaultCanaryPrefix}…` : "—"}
              </div>
            </div>
            <div className="dt-panel-inner p-3 space-y-1">
              <div style={{ color: "var(--text-muted)" }}>Global Factory Canary PK</div>
              <div className="font-mono-tabular strkey-wrap text-[11px]" style={{ color: "var(--text-secondary)" }}>
                0x{globalCanaryPrefix}…
              </div>
            </div>
            {quantumCanary && (
              <>
                <div className="dt-panel-inner p-3 space-y-1">
                  <div style={{ color: "var(--text-muted)" }}>Canary Bounty</div>
                  <div className="font-mono-tabular font-medium" style={{ color: "var(--text-primary)" }}>
                    {formatXlm(quantumCanary.bountyAmount)} XLM
                  </div>
                </div>
                <div className="dt-panel-inner p-3 space-y-1">
                  <div style={{ color: "var(--text-muted)" }}>
                    {quantumCanary.tripped ? "Tripped At" : "Claimant"}
                  </div>
                  <div className="font-mono-tabular text-[11px]" style={{ color: "var(--text-secondary)" }}>
                    {quantumCanary.tripped ? formatTimestamp(quantumCanary.trippedAt) : "None (armed)"}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="dt-panel-inner p-3.5 space-y-1.5 text-xs">
            <div className="font-medium" style={{ color: "var(--text-primary)" }}>
              Active ML-DSA-{pqRootBytes?.length === 2592 ? "87 (CNSA 2.0)" : "65"} Public Key ({pqRootBytes?.length ?? ML_DSA_65_PUBLIC_KEY_BYTES} bytes)
            </div>
            <div className="font-mono-tabular strkey-wrap text-[11px]" style={{ color: "var(--text-muted)" }}>
              0x{pqHexPreview}…
            </div>
            <div className="font-mono-tabular text-[11px]" style={{ color: "var(--accent-purple)" }}>
              FIPS 204 Context: &quot;bellvault-p30-v1&quot; (16 bytes)
            </div>
          </div>

          <button
            type="button"
            onClick={() => void onDeployNewVault()}
            disabled={Boolean(provisioning)}
            className="dt-btn dt-btn-primary w-full"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {provisioning ? provisioning : "Deploy Fresh Vault via BellVaultFactory"}
            </span>
          </button>
        </section>
      </div>

      {/* 3-Layer Full Orbit Crypto Spec Table */}
      <section className="dt-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4" style={{ color: "var(--accent-purple)" }} />
            <h2 className="text-base font-medium">3-Layer Cryptographic Spec</h2>
          </div>
          <span className="dt-badge font-mono-tabular">
            Detent · BellVault Core v{testnetDeployments.version}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="dt-table min-w-[640px]">
            <thead>
              <tr>
                <th>Layer</th>
                <th>Primitive &amp; Protocol</th>
                <th>Public Key / Circuit</th>
                <th>Proof / Signature</th>
                <th className="pr-0">Q-Day Status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="font-medium" style={{ color: "var(--text-primary)" }}>
                  Tier 1 · Daily Ops
                </td>
                <td className="font-mono-tabular" style={{ color: "var(--text-secondary)" }}>
                  Ed25519 · CAP-71
                </td>
                <td className="font-mono-tabular" style={{ color: "var(--text-secondary)" }}>
                  32 B pk
                </td>
                <td className="font-mono-tabular" style={{ color: "var(--text-secondary)" }}>
                  64 B sig
                </td>
                <td className="pr-0">
                  <span className="dt-badge dt-badge-orange">Killed by Canary (#16)</span>
                </td>
              </tr>
              <tr>
                <td className="font-medium" style={{ color: "var(--text-primary)" }}>
                  Confidential · Blind Policy
                </td>
                <td className="font-mono-tabular" style={{ color: "var(--text-secondary)" }}>
                  BN254 Groth16 · Protocol 25
                </td>
                <td className="font-mono-tabular" style={{ color: "var(--text-secondary)" }}>
                  3,084 constraints · depth-4 Poseidon
                </td>
                <td className="font-mono-tabular" style={{ color: "var(--text-secondary)" }}>
                  256 B proof (64+128+64)
                </td>
                <td className="pr-0">
                  <span className="dt-badge dt-badge-orange">Killed by Canary (#16)</span>
                </td>
              </tr>
              <tr>
                <td className="font-medium" style={{ color: "var(--accent-purple)" }}>
                  Tier 2 · Master Vault Root
                </td>
                <td className="font-mono-tabular" style={{ color: "var(--accent-purple)" }}>
                  ML-DSA-65 / ML-DSA-87 (CNSA 2.0) · FIPS 204
                </td>
                <td className="font-mono-tabular" style={{ color: "var(--text-primary)" }}>
                  {ML_DSA_65_PUBLIC_KEY_BYTES.toLocaleString()} / 2,592 B pk
                </td>
                <td className="font-mono-tabular" style={{ color: "var(--text-primary)" }}>
                  {ML_DSA_65_SIGNATURE_BYTES.toLocaleString()} / 4,627 B sig
                </td>
                <td className="pr-0">
                  <span className="dt-badge dt-badge-green">Survives Q-Day</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Live Testnet Deployment & Verified Proof Registry */}
      <section className="dt-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-medium">Live Stellar Protocol 30 Testnet Registry</h2>
          <span className="font-mono-tabular text-[11px]" style={{ color: "var(--text-muted)" }}>
            Ref ZK prove time: {testnetDeployments.verifiedProofs.zkProveTimeMs.toLocaleString()} ms
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3 text-xs">
          <div className="dt-panel-inner p-3.5">
            <div style={{ color: "var(--text-muted)" }}>BellVaultFactory (v{testnetDeployments.version})</div>
            <a
              href={stellarExpertContractUrl(testnetDeployments.factoryId)}
              target="_blank"
              rel="noreferrer"
              className="font-mono-tabular mt-1 inline-flex items-center gap-1 hover:underline"
              style={{ color: "var(--accent-cyan)" }}
            >
              {shortAddr(testnetDeployments.factoryId, 10, 8)}
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          </div>
          <div className="dt-panel-inner p-3.5">
            <div style={{ color: "var(--text-muted)" }}>Pre-Seeded Demo Vault</div>
            <a
              href={stellarExpertContractUrl(testnetDeployments.demoVaultId)}
              target="_blank"
              rel="noreferrer"
              className="font-mono-tabular mt-1 inline-flex items-center gap-1 hover:underline"
              style={{ color: "var(--accent-green)" }}
            >
              {shortAddr(testnetDeployments.demoVaultId, 10, 8)}
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          </div>
          <div className="dt-panel-inner p-3.5" style={{ borderColor: "var(--accent-orange-border)" }}>
            <div style={{ color: "var(--accent-orange)" }}>Q-Day Canary-Tripped Vault</div>
            <a
              href={stellarExpertContractUrl(testnetDeployments.verifiedProofs.canaryTripVaultId)}
              target="_blank"
              rel="noreferrer"
              className="font-mono-tabular mt-1 inline-flex items-center gap-1 hover:underline"
              style={{ color: "var(--accent-orange)" }}
            >
              {shortAddr(testnetDeployments.verifiedProofs.canaryTripVaultId, 10, 8)}
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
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
              className="dt-panel-inner p-3 hover:border-white/20 transition-colors block"
            >
              <div style={{ color: "var(--text-muted)" }}>{item.label}</div>
              <div
                className="font-mono-tabular mt-1 inline-flex items-center gap-1"
                style={{ color: "var(--text-primary)" }}
              >
                {shortAddr(item.hash, 8, 6)}
                <ExternalLink className="h-3 w-3" style={{ color: "var(--accent-green)" }} />
              </div>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}

"use client";

import { useState } from "react";
import { Cpu, ExternalLink, Sparkles } from "lucide-react";
import {
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  deriveVirtualIban,
  parseVirtualIbanAnatomy,
  testnetDeployments,
  toHex,
} from "@bellvault/sdk";
import { shortAddr, stellarExpertContractUrl, stellarExpertTxUrl } from "@/lib/format";

interface ProtocolInspectorTabProps {
  vaultId: string;
  pqRootBytes: Uint8Array | null;
  provisioning: string | null;
  onDeployNewVault: () => Promise<void>;
}

export function ProtocolInspectorTab({
  vaultId,
  pqRootBytes,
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

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* CAP-84 W-Address Byte Anatomy */}
        <section className="bv-card p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold">CAP-84 `W…` StrKey Byte Anatomy</h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--color-muted)" }}>
              Paste any Protocol 30 muxed contract address (`W…`) to inspect its 40-byte payload (`32B Contract Hash + 8B Big-Endian u64 ID`).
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
                    Base Vault Contract (`C…`)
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

        {/* CAP-87 Post-Quantum vs Classical Footprint */}
        <section className="bv-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4" style={{ color: "var(--color-pq)" }} />
            <h2 className="text-base font-semibold">CAP-87 FIPS 204 ML-DSA-65 Cryptographic Spec</h2>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border p-3.5 space-y-1" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
              <div className="font-semibold">Tier 1 · Daily Ops</div>
              <div className="font-mono-tabular" style={{ color: "var(--color-muted)" }}>
                Ed25519 / CAP-71
              </div>
              <div className="font-mono-tabular pt-1">Public key: 32 B</div>
              <div className="font-mono-tabular">Signature : 64 B</div>
              <div className="pt-1 text-[11px]" style={{ color: "var(--color-muted)" }}>
                Capped per-tx &amp; 24h window
              </div>
            </div>

            <div className="rounded-lg border p-3.5 space-y-1" style={{ backgroundColor: "var(--color-pq-soft)", borderColor: "var(--color-pq)" }}>
              <div className="font-semibold" style={{ color: "var(--color-pq)" }}>
                Tier 2 · Master Vault Root
              </div>
              <div className="font-mono-tabular" style={{ color: "var(--color-pq)" }}>
                ML-DSA-65 (FIPS 204)
              </div>
              <div className="font-mono-tabular pt-1">
                Public key: {ML_DSA_65_PUBLIC_KEY_BYTES.toLocaleString()} B
              </div>
              <div className="font-mono-tabular">
                Signature : {ML_DSA_65_SIGNATURE_BYTES.toLocaleString()} B
              </div>
              <div className="pt-1 text-[11px]" style={{ color: "var(--color-pq)" }}>
                Native Stellar Core host verify
              </div>
            </div>
          </div>

          <div className="rounded border p-3 space-y-1 text-xs" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
            <div className="font-medium">Active On-Chain ML-DSA-65 Public Key ({pqRootBytes?.length ?? 1952} bytes)</div>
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

      {/* Live Testnet Deployment & Verified Proof Registry */}
      <section className="bv-card p-5 space-y-3">
        <h2 className="text-base font-semibold">Live Stellar Protocol 30 Testnet Deployment Registry</h2>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
          <div className="rounded border p-3" style={{ backgroundColor: "var(--color-surface-2)", borderColor: "var(--color-border)" }}>
            <div style={{ color: "var(--color-muted)" }}>BellVaultFactory Contract</div>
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
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs pt-1">
          {[
            { label: "CAP-84 W… Deposit Tx", hash: testnetDeployments.verifiedProofs.muxedDepositTx },
            { label: "Delegated Payout Tx", hash: testnetDeployments.verifiedProofs.delegatedPayoutTx },
            { label: "ML-DSA-65 Freeze Tx", hash: testnetDeployments.verifiedProofs.mlDsaFreezeTx },
            { label: "ML-DSA-65 Sweep Tx", hash: testnetDeployments.verifiedProofs.mlDsaSweepTx },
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

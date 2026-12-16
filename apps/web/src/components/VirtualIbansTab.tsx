"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  ArrowDownLeft,
  Check,
  Copy,
  ExternalLink,
  Plus,
  QrCode,
  Send,
} from "lucide-react";
import {
  BellVaultClient,
  TESTNET_RPC_URL,
  TESTNET_XLM_SAC,
  deriveVirtualIban,
  reconcilePocketTotals,
  type MuxedDepositEvent,
  type OnChainPocket,
} from "@bellvault/sdk";
import {
  formatTimestamp,
  formatXlm,
  parseXlmToStroops,
  shortAddr,
  stellarExpertTxUrl,
} from "@/lib/format";
import { getSandboxKeys, type BrowserWalletInfo, type SandboxSession } from "@/lib/wallet";

interface VirtualIbansTabProps {
  vaultId: string;
  balanceStroops: bigint;
  pockets: OnChainPocket[];
  deposits: MuxedDepositEvent[];
  sandbox: SandboxSession | null;
  isOwnSandboxVault: boolean;
  browserWallet: BrowserWalletInfo | null;
  onRefresh: () => Promise<void>;
  onLaunchSandbox: () => void;
}

export function VirtualIbansTab({
  vaultId,
  balanceStroops,
  pockets,
  deposits,
  sandbox,
  isOwnSandboxVault,
  browserWallet,
  onRefresh,
  onLaunchSandbox,
}: VirtualIbansTabProps) {
  const [selectedMuxedId, setSelectedMuxedId] = useState<string>("1042");
  const [payAmount, setPayAmount] = useState<string>("25");
  const [newPocketId, setNewPocketId] = useState<string>("3050");
  const [newPocketLabel, setNewPocketLabel] = useState<string>("EU Invoice #3050");
  const [newPocketExpected, setNewPocketExpected] = useState<string>("100");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ kind: "ok" | "err"; text: string; tx?: string } | null>(null);

  const totals = reconcilePocketTotals(deposits);

  let derivedW = "";
  let muxedIdError: string | null = null;
  try {
    const parsed = BigInt(selectedMuxedId || "0");
    derivedW = deriveVirtualIban(vaultId, parsed);
  } catch (e) {
    muxedIdError = e instanceof Error ? e.message : "Invalid u64 muxed ID";
  }

  useEffect(() => {
    let active = true;
    if (!derivedW) {
      setQrDataUrl("");
      return;
    }
    QRCode.toDataURL(derivedW, {
      margin: 1,
      width: 164,
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [derivedW]);

  const handleCopy = async () => {
    if (!derivedW) return;
    await navigator.clipboard.writeText(derivedW);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handlePayVirtualIban = async (useBrowserWallet: boolean) => {
    if (!derivedW || muxedIdError) return;
    setStatusMsg(null);
    setBusyAction(useBrowserWallet ? "pay-wallet" : "pay-sandbox");
    try {
      const amount = parseXlmToStroops(payAmount);
      const client = new BellVaultClient(vaultId, TESTNET_RPC_URL);
      const payer = useBrowserWallet
        ? browserWallet
        : sandbox
          ? getSandboxKeys(sandbox).payer
          : null;
      if (!payer) {
        throw new Error("Launch the Instant Testnet Sandbox or connect Varial / Freighter first.");
      }
      const res = await client.depositToVirtualIban(
        payer,
        TESTNET_XLM_SAC,
        BigInt(selectedMuxedId),
        amount,
      );
      setStatusMsg({
        kind: "ok",
        text: `Sent ${payAmount} XLM to W… Virtual IBAN #${selectedMuxedId} with ZERO memo. Reconciling from Stellar RPC…`,
        tx: res.hash,
      });
      await onRefresh();
    } catch (e) {
      setStatusMsg({
        kind: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRegisterPocket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sandbox || !isOwnSandboxVault) return;
    setStatusMsg(null);
    setBusyAction("register");
    try {
      const id = BigInt(newPocketId.trim());
      const expected = parseXlmToStroops(newPocketExpected);
      const { payer, pqSecretKey } = getSandboxKeys(sandbox);
      const client = new BellVaultClient(vaultId, TESTNET_RPC_URL);
      const res = await client.registerPocket(payer, pqSecretKey, {
        id,
        label: newPocketLabel.trim() || `Pocket #${id}`,
        token: TESTNET_XLM_SAC,
        expectedAmount: expected,
        assignedDelegate: sandbox.opsBotPublic,
      });
      setSelectedMuxedId(id.toString());
      setStatusMsg({
        kind: "ok",
        text: `Registered Virtual IBAN #${id} on-chain using 3,309B ML-DSA-65 master signature.`,
        tx: res.hash,
      });
      await onRefresh();
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const totalReconciled = deposits.reduce((acc, d) => acc + d.amount, 0n);

  return (
    <div className="space-y-6">
      {/* KPI strip — 100% live RPC numbers */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="bv-card p-5">
          <div className="text-xs font-medium uppercase tracking-wider" style={{ color: "var(--color-muted)" }}>
            Pooled Vault Balance (XLM SAC)
          </div>
          <div className="font-mono-tabular mt-2 text-2xl font-semibold">
            {formatXlm(balanceStroops)} <span className="text-sm font-normal" style={{ color: "var(--color-muted)" }}>XLM</span>
          </div>
          <div className="mt-1 text-xs" style={{ color: "var(--color-muted)" }}>
            1 contract holds all virtual pockets
          </div>
        </div>

        <div className="bv-card p-5">
          <div className="text-xs font-medium uppercase tracking-wider" style={{ color: "var(--color-muted)" }}>
            Reconciled via RPC Events
          </div>
          <div className="font-mono-tabular mt-2 text-2xl font-semibold">
            {formatXlm(totalReconciled)} <span className="text-sm font-normal" style={{ color: "var(--color-muted)" }}>XLM</span>
          </div>
          <div className="mt-1 text-xs" style={{ color: "var(--color-muted)" }}>
            {deposits.length} live deposit event{deposits.length === 1 ? "" : "s"} (zero DB)
          </div>
        </div>

        <div className="bv-card p-5">
          <div className="text-xs font-medium uppercase tracking-wider" style={{ color: "var(--color-muted)" }}>
            Addressable Virtual IBANs
          </div>
          <div className="font-mono-tabular mt-2 text-2xl font-semibold">
            2<sup>64</sup>
          </div>
          <div className="mt-1 text-xs" style={{ color: "var(--color-muted)" }}>
            {pockets.length} labeled on-chain · zero per-invoice rent
          </div>
        </div>
      </div>

      {statusMsg && (
        <div
          className="rounded-lg border px-4 py-3 text-sm"
          style={{
            backgroundColor:
              statusMsg.kind === "ok" ? "var(--color-success-soft)" : "var(--color-danger-soft)",
            borderColor:
              statusMsg.kind === "ok" ? "var(--color-success)" : "var(--color-danger)",
            color: statusMsg.kind === "ok" ? "var(--color-success)" : "var(--color-danger)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{statusMsg.text}</span>
            {statusMsg.tx && (
              <a
                href={stellarExpertTxUrl(statusMsg.tx)}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tabular inline-flex items-center gap-1 underline"
              >
                {shortAddr(statusMsg.tx, 8, 8)}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Main 2-column grid: Deterministic W... Generator & Payment Sender + On-chain Pockets */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <section className="bv-card p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Zero-Memo W… Virtual IBAN Generator</h2>
              <p className="mt-0.5 text-xs" style={{ color: "var(--color-muted)" }}>
                Derive a unique CAP-84 deposit address for any invoice or customer ID (`0` to `2^64-1`). Payers send standard SAC transfers from any wallet with zero memo.
              </p>
            </div>
            <span
              className="font-mono-tabular rounded px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: "var(--color-accent-soft)",
                color: "var(--color-accent)",
              }}
            >
              CAP-84 · 69-char W…
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto] items-start">
            <div className="space-y-3 min-w-0">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-2)" }}>
                  Invoice / Virtual Pocket ID (uint64)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={selectedMuxedId}
                  onChange={(e) => setSelectedMuxedId(e.target.value.replace(/[^\d]/g, ""))}
                  className="bv-input font-mono-tabular"
                  placeholder="1042"
                />
                {muxedIdError && (
                  <p className="mt-1 text-xs" style={{ color: "var(--color-danger)" }}>
                    {muxedIdError}
                  </p>
                )}
              </div>

              <div
                className="rounded-lg border p-3"
                style={{
                  backgroundColor: "var(--color-surface-2)",
                  borderColor: "var(--color-border)",
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wider" style={{ color: "var(--color-muted)" }}>
                    Derived Muxed Contract Address
                  </span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 text-xs font-medium"
                    style={{ color: "var(--color-accent)" }}
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? "Copied" : "Copy W…"}</span>
                  </button>
                </div>
                <div className="font-mono-tabular strkey-wrap text-xs leading-relaxed">
                  {derivedW || "—"}
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-2.5 pt-1">
                <div className="w-32">
                  <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-2)" }}>
                    Pay Amount (XLM)
                  </label>
                  <input
                    type="text"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="bv-input font-mono-tabular"
                  />
                </div>

                {sandbox ? (
                  <button
                    type="button"
                    onClick={() => handlePayVirtualIban(false)}
                    disabled={Boolean(busyAction) || Boolean(muxedIdError)}
                    data-state={busyAction === "pay-sandbox" ? "loading" : "default"}
                    className="bv-btn bv-btn-primary"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{busyAction === "pay-sandbox" ? "Sending…" : "Pay W… (Sandbox Payer)"}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onLaunchSandbox}
                    className="bv-btn bv-btn-primary"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Launch Sandbox to Pay Live</span>
                  </button>
                )}

                {browserWallet && (
                  <button
                    type="button"
                    onClick={() => handlePayVirtualIban(true)}
                    disabled={Boolean(busyAction) || Boolean(muxedIdError)}
                    className="bv-btn bv-btn-secondary"
                  >
                    <span>{busyAction === "pay-wallet" ? "Signing…" : "Pay via Varial"}</span>
                  </button>
                )}
              </div>
            </div>

            <div
              className="flex flex-col items-center justify-center rounded-lg border p-3"
              style={{
                backgroundColor: "var(--color-surface)",
                borderColor: "var(--color-border)",
              }}
            >
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code for Virtual IBAN #${selectedMuxedId}`}
                  width={148}
                  height={148}
                  className="rounded"
                />
              ) : (
                <div className="flex h-[148px] w-[148px] items-center justify-center" style={{ color: "var(--color-muted)" }}>
                  <QrCode className="h-8 w-8" />
                </div>
              )}
              <span className="font-mono-tabular mt-1.5 text-[11px]" style={{ color: "var(--color-muted)" }}>
                ID #{selectedMuxedId || "0"} · Zero Memo
              </span>
            </div>
          </div>
        </section>

        {/* On-chain Labeled Pockets + Register Form */}
        <section className="bv-card p-5 space-y-4">
          <h2 className="text-base font-semibold">On-Chain Virtual Pockets</h2>

          <div className="space-y-2.5">
            {pockets.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                No labeled pockets registered on-chain yet. Any uint64 ID still routes automatically.
              </p>
            ) : (
              pockets.map((p) => {
                const received = totals.get(p.id.toString()) ?? 0n;
                const pct =
                  p.expectedAmount > 0n
                    ? Math.min(100, Number((received * 100n) / p.expectedAmount))
                    : 100;
                return (
                  <button
                    key={p.id.toString()}
                    type="button"
                    onClick={() => setSelectedMuxedId(p.id.toString())}
                    className="w-full rounded-lg border p-3 text-left transition-colors"
                    style={{
                      backgroundColor:
                        selectedMuxedId === p.id.toString()
                          ? "var(--color-accent-soft)"
                          : "var(--color-surface-2)",
                      borderColor:
                        selectedMuxedId === p.id.toString()
                          ? "var(--color-accent)"
                          : "var(--color-border)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">{p.label}</span>
                      <span className="font-mono-tabular text-xs font-medium" style={{ color: "var(--color-accent)" }}>
                        #{p.id.toString()}
                      </span>
                    </div>
                    <div className="font-mono-tabular mt-1 text-[11px] strkey-wrap" style={{ color: "var(--color-muted)" }}>
                      {shortAddr(p.virtualIban, 12, 10)}
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs">
                      <span className="font-mono-tabular font-medium">
                        {formatXlm(received)} / {formatXlm(p.expectedAmount)} XLM
                      </span>
                      <span className="font-mono-tabular" style={{ color: "var(--color-muted)" }}>
                        {pct}%
                      </span>
                    </div>
                    <div
                      className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: "var(--color-border)" }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor:
                            pct >= 100 ? "var(--color-success)" : "var(--color-accent)",
                        }}
                      />
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {isOwnSandboxVault && (
            <form
              onSubmit={handleRegisterPocket}
              className="space-y-2.5 border-t pt-4"
              style={{ borderColor: "var(--color-border)" }}
            >
              <div className="text-xs font-semibold">Register Pocket On-Chain (ML-DSA-65 Signed)</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  value={newPocketId}
                  onChange={(e) => setNewPocketId(e.target.value.replace(/[^\d]/g, ""))}
                  className="bv-input font-mono-tabular"
                  placeholder="ID (e.g. 3050)"
                  required
                />
                <input
                  type="text"
                  value={newPocketExpected}
                  onChange={(e) => setNewPocketExpected(e.target.value)}
                  className="bv-input font-mono-tabular"
                  placeholder="Expected XLM"
                  required
                />
              </div>
              <input
                type="text"
                value={newPocketLabel}
                onChange={(e) => setNewPocketLabel(e.target.value)}
                className="bv-input"
                placeholder="Pocket label"
                required
              />
              <button
                type="submit"
                disabled={Boolean(busyAction)}
                className="bv-btn bv-btn-secondary w-full"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{busyAction === "register" ? "Signing ML-DSA-65…" : "Register Virtual Pocket"}</span>
              </button>
            </form>
          )}
        </section>
      </div>

      {/* Live Reconciled Ledger Event Feed */}
      <section className="bv-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold">Live Reconciled Deposits (Stellar RPC `getEvents`)</h2>
            <p className="text-xs mt-0.5" style={{ color: "var(--color-muted)" }}>
              Reconstructed directly from immutable SAC `transfer` events carrying `to_muxed_id` and Protocol 30 close timestamps.
            </p>
          </div>
        </div>

        {deposits.length === 0 ? (
          <div
            className="rounded-lg border border-dashed p-6 text-center text-sm"
            style={{
              borderColor: "var(--color-border-strong)",
              color: "var(--color-muted)",
            }}
          >
            No recent deposits found in the current RPC ledger window. Pay any derived `W…` Virtual IBAN above to watch it reconcile live.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr
                  className="border-b text-xs uppercase tracking-wider"
                  style={{
                    borderColor: "var(--color-border)",
                    color: "var(--color-muted)",
                  }}
                >
                  <th className="py-2.5 pr-4 font-medium">Virtual Pocket</th>
                  <th className="py-2.5 pr-4 font-medium">Amount</th>
                  <th className="py-2.5 pr-4 font-medium">From</th>
                  <th className="py-2.5 pr-4 font-medium">Ledger / Close Time</th>
                  <th className="py-2.5 font-medium text-right">Tx Proof</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--color-border)" }}>
                {deposits.map((d) => {
                  const pocketMatch =
                    d.muxedId !== null ? pockets.find((p) => p.id === d.muxedId) : null;
                  return (
                    <tr key={d.id}>
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-2">
                          <span
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                            style={{
                              backgroundColor: "var(--color-success-soft)",
                              color: "var(--color-success)",
                            }}
                          >
                            <ArrowDownLeft className="h-3.5 w-3.5" />
                          </span>
                          <div>
                            <div className="font-medium text-xs sm:text-sm">
                              {d.muxedId !== null
                                ? pocketMatch
                                  ? `${pocketMatch.label} (#${d.muxedId})`
                                  : `Muxed ID #${d.muxedId}`
                                : "Direct C… Deposit"}
                            </div>
                            {d.virtualIban && (
                              <div className="font-mono-tabular text-[11px]" style={{ color: "var(--color-muted)" }}>
                                {shortAddr(d.virtualIban, 10, 8)}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="font-mono-tabular py-3 pr-4 font-semibold" style={{ color: "var(--color-success)" }}>
                        +{formatXlm(d.amount)} XLM
                      </td>
                      <td className="font-mono-tabular py-3 pr-4 text-xs" style={{ color: "var(--color-ink-2)" }}>
                        {shortAddr(d.from, 6, 6)}
                      </td>
                      <td className="font-mono-tabular py-3 pr-4 text-xs" style={{ color: "var(--color-muted)" }}>
                        <div>#{d.ledger.toLocaleString()}</div>
                        <div>{formatTimestamp(d.ledgerClosedAt)}</div>
                      </td>
                      <td className="py-3 text-right">
                        {d.txHash ? (
                          <a
                            href={stellarExpertTxUrl(d.txHash)}
                            target="_blank"
                            rel="noreferrer"
                            className="font-mono-tabular inline-flex items-center gap-1 text-xs hover:underline"
                            style={{ color: "var(--color-accent)" }}
                          >
                            {shortAddr(d.txHash, 6, 6)}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

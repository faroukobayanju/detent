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
      width: 152,
      color: { dark: "#040804", light: "#e3e5e1" },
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
    try {
      await navigator.clipboard.writeText(derivedW);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setStatusMsg({
        kind: "err",
        text: "Clipboard access was blocked by the browser. Select and copy the W… address manually.",
      });
    }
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
        throw new Error("Launch the Sandbox Vault or connect Varial first.");
      }
      const res = await client.depositToVirtualIban(
        payer,
        TESTNET_XLM_SAC,
        BigInt(selectedMuxedId),
        amount,
      );
      setStatusMsg({
        kind: "ok",
        text: `Sent ${payAmount} XLM to W… Virtual IBAN #${selectedMuxedId} with zero memo. Reconciling from Stellar RPC…`,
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
    <div className="space-y-5">
      {/* Hairline-divided live RPC telemetry strip */}
      <div className="dt-panel grid grid-cols-1 divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0" style={{ borderColor: "var(--border-hairline)" }}>
        <div className="p-5" style={{ borderColor: "var(--border-hairline)" }}>
          <div className="text-[11px] uppercase tracking-[0.04em]" style={{ color: "var(--text-muted)" }}>
            Pooled Vault Balance
          </div>
          <div className="font-mono-tabular mt-1.5 text-2xl font-medium" style={{ color: "var(--text-primary)" }}>
            {formatXlm(balanceStroops)}{" "}
            <span className="text-xs font-normal" style={{ color: "var(--text-muted)" }}>XLM</span>
          </div>
          <div className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            Single contract holds all virtual pockets
          </div>
        </div>

        <div className="p-5" style={{ borderColor: "var(--border-hairline)" }}>
          <div className="text-[11px] uppercase tracking-[0.04em]" style={{ color: "var(--text-muted)" }}>
            Reconciled via RPC Events
          </div>
          <div className="font-mono-tabular mt-1.5 text-2xl font-medium" style={{ color: "var(--accent-green)" }}>
            {formatXlm(totalReconciled)}{" "}
            <span className="text-xs font-normal" style={{ color: "var(--text-muted)" }}>XLM</span>
          </div>
          <div className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            {deposits.length} live deposit event{deposits.length === 1 ? "" : "s"} (last 9,000 ledgers)
          </div>
        </div>

        <div className="p-5" style={{ borderColor: "var(--border-hairline)" }}>
          <div className="text-[11px] uppercase tracking-[0.04em]" style={{ color: "var(--text-muted)" }}>
            Addressable Virtual IBANs
          </div>
          <div className="font-mono-tabular mt-1.5 text-2xl font-medium" style={{ color: "var(--accent-cyan)" }}>
            2<sup>64</sup>
          </div>
          <div className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            {pockets.length} labeled on-chain · zero per-invoice rent
          </div>
        </div>
      </div>

      {statusMsg && (
        <div
          className="rounded-[10px] border px-4 py-3 text-xs sm:text-sm"
          style={{
            backgroundColor: statusMsg.kind === "ok" ? "var(--accent-green-soft)" : "var(--accent-orange-soft)",
            borderColor: statusMsg.kind === "ok" ? "var(--accent-green-border)" : "var(--accent-orange-border)",
            color: statusMsg.kind === "ok" ? "var(--accent-green)" : "var(--accent-orange)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{statusMsg.text}</span>
            {statusMsg.tx && (
              <a
                href={stellarExpertTxUrl(statusMsg.tx)}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tabular inline-flex items-center gap-1 hover:underline"
              >
                {shortAddr(statusMsg.tx, 8, 8)}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <section className="dt-panel p-5 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1 min-w-0">
              <h2 className="text-base font-medium">Zero-Memo W… Virtual IBAN Generator</h2>
              <p className="text-xs leading-relaxed max-w-md" style={{ color: "var(--text-muted)" }}>
                Derive a deterministic CAP-84 deposit address for any invoice or customer ID (<code>0</code> to <code>2^64-1</code>). Senders transfer directly with zero memo required.
              </p>
            </div>
            <span className="dt-badge dt-badge-cyan font-mono-tabular shrink-0 self-start">CAP-84 · 69-char W…</span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto] items-start">
            <div className="space-y-3 min-w-0">
              <div>
                <label
                  htmlFor="muxed-id-input"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Invoice / Virtual Pocket ID (uint64)
                </label>
                <input
                  id="muxed-id-input"
                  type="text"
                  inputMode="numeric"
                  value={selectedMuxedId}
                  onChange={(e) => setSelectedMuxedId(e.target.value.replace(/[^\d]/g, ""))}
                  className="dt-input font-mono-tabular"
                  placeholder="1042"
                />
                {muxedIdError && (
                  <p className="mt-1 text-xs" style={{ color: "var(--accent-orange)" }}>
                    {muxedIdError}
                  </p>
                )}
              </div>

              <div className="dt-panel-inner p-3.5">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[11px] uppercase tracking-[0.04em]" style={{ color: "var(--text-muted)" }}>
                    Derived Muxed Contract Address
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-xs font-medium cursor-pointer transition-colors hover:text-white"
                    style={{ color: copied ? "var(--accent-green)" : "var(--accent-cyan)" }}
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? "Copied" : "Copy W…"}</span>
                  </button>
                </div>
                <div className="font-mono-tabular strkey-wrap text-xs leading-relaxed" style={{ color: "var(--text-primary)" }}>
                  {derivedW || "—"}
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-2.5 pt-1">
                <div className="w-32">
                  <label
                    htmlFor="pay-amount-input"
                    className="block text-xs font-medium mb-1.5"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Amount (XLM)
                  </label>
                  <input
                    id="pay-amount-input"
                    type="text"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="dt-input font-mono-tabular"
                  />
                </div>

                {sandbox ? (
                  <button
                    type="button"
                    onClick={() => void handlePayVirtualIban(false)}
                    disabled={Boolean(busyAction) || Boolean(muxedIdError)}
                    data-state={busyAction === "pay-sandbox" ? "loading" : "default"}
                    className="dt-btn dt-btn-primary"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{busyAction === "pay-sandbox" ? "Sending…" : "Pay W… (Sandbox)"}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onLaunchSandbox}
                    className="dt-btn dt-btn-primary"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Launch Sandbox to Pay Live</span>
                  </button>
                )}

                {browserWallet && (
                  <button
                    type="button"
                    onClick={() => void handlePayVirtualIban(true)}
                    disabled={Boolean(busyAction) || Boolean(muxedIdError)}
                    className="dt-btn dt-btn-ghost"
                  >
                    <span>{busyAction === "pay-wallet" ? "Signing…" : "Pay via Varial"}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="dt-panel-inner flex flex-col items-center justify-center p-3">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code for Virtual IBAN #${selectedMuxedId}`}
                  width={148}
                  height={148}
                  className="rounded-[5px]"
                />
              ) : (
                <div className="flex h-[148px] w-[148px] items-center justify-center" style={{ color: "var(--text-muted)" }}>
                  <QrCode className="h-8 w-8" />
                </div>
              )}
              <span className="font-mono-tabular mt-2 text-[11px]" style={{ color: "var(--text-muted)" }}>
                ID #{selectedMuxedId || "0"} · Zero Memo
              </span>
            </div>
          </div>
        </section>

        {/* On-chain Labeled Pockets */}
        <section className="dt-panel p-5 space-y-4">
          <h2 className="text-base font-medium">On-Chain Virtual Pockets</h2>

          <div className="space-y-2.5">
            {pockets.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                No labeled pockets registered on-chain yet. Any uint64 ID still routes automatically.
              </p>
            ) : (
              pockets.map((p) => {
                const pocketIdStr = p.id.toString();
                const isSelected = selectedMuxedId.trim() === pocketIdStr;
                const received = totals.get(pocketIdStr) ?? 0n;
                const pct =
                  p.expectedAmount > 0n
                    ? Math.min(100, Number((received * 100n) / p.expectedAmount))
                    : 100;
                return (
                  <button
                    key={pocketIdStr}
                    type="button"
                    onClick={() => setSelectedMuxedId(pocketIdStr)}
                    className="w-full rounded-[7px] border p-3.5 text-left transition-colors cursor-pointer"
                    style={{
                      backgroundColor: isSelected ? "var(--bg-interactive)" : "var(--bg-elevated)",
                      borderColor: isSelected ? "var(--accent-cyan-border)" : "var(--border-hairline)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                        {p.label}
                      </span>
                      <span className="font-mono-tabular text-xs font-medium" style={{ color: "var(--accent-cyan)" }}>
                        #{pocketIdStr}
                      </span>
                    </div>
                    <div className="font-mono-tabular mt-1 text-[11px]" style={{ color: "var(--text-muted)" }}>
                      {shortAddr(p.virtualIban, 12, 10)}
                    </div>
                    <div className="mt-2.5 flex items-center justify-between text-xs">
                      <span className="font-mono-tabular" style={{ color: "var(--text-secondary)" }}>
                        {formatXlm(received)} / {formatXlm(p.expectedAmount)} XLM
                      </span>
                      <span className="font-mono-tabular" style={{ color: "var(--text-muted)" }}>
                        {pct}%
                      </span>
                    </div>
                    <div
                      className="mt-1.5 h-1 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: "rgba(255,255,255,0.07)" }}
                    >
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: pct >= 100 ? "var(--accent-green)" : "var(--accent-cyan)",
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
              onSubmit={(e) => void handleRegisterPocket(e)}
              className="space-y-2.5 border-t pt-4"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              <div className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Register Pocket On-Chain (ML-DSA-65 Signed)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  value={newPocketId}
                  onChange={(e) => setNewPocketId(e.target.value.replace(/[^\d]/g, ""))}
                  className="dt-input font-mono-tabular"
                  placeholder="ID (e.g. 3050)"
                  required
                />
                <input
                  type="text"
                  value={newPocketExpected}
                  onChange={(e) => setNewPocketExpected(e.target.value)}
                  className="dt-input font-mono-tabular"
                  placeholder="Expected XLM"
                  required
                />
              </div>
              <input
                type="text"
                value={newPocketLabel}
                onChange={(e) => setNewPocketLabel(e.target.value)}
                className="dt-input"
                placeholder="Pocket label"
                required
              />
              <button
                type="submit"
                disabled={Boolean(busyAction)}
                className="dt-btn dt-btn-ghost w-full"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{busyAction === "register" ? "Signing ML-DSA-65…" : "Register Virtual Pocket"}</span>
              </button>
            </form>
          )}
        </section>
      </div>

      {/* Live Reconciled Ledger Event Feed */}
      <section className="dt-panel p-5">
        <div className="mb-4">
          <h2 className="text-base font-medium">Live Reconciled Deposits</h2>
          <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
            Reconstructed statelessly from immutable SAC <code>transfer</code> events carrying <code>to_muxed_id</code> via Soroban RPC <code>getEvents</code>.
          </p>
        </div>

        {deposits.length === 0 ? (
          <div
            className="rounded-[7px] border border-dashed p-6 text-center text-xs sm:text-sm"
            style={{
              borderColor: "var(--border-subtle)",
              color: "var(--text-muted)",
            }}
          >
            No deposits found in the last 9,000 ledgers. Pay any derived <code>W…</code> Virtual IBAN above to watch it reconcile live.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="dt-table min-w-[600px]">
              <thead>
                <tr>
                  <th>Virtual Pocket</th>
                  <th>Amount</th>
                  <th>From</th>
                  <th>Ledger / Close Time</th>
                  <th className="text-right pr-0">Tx Proof</th>
                </tr>
              </thead>
              <tbody>
                {deposits.map((d) => {
                  const pocketMatch =
                    d.muxedId !== null ? pockets.find((p) => p.id === d.muxedId) : null;
                  return (
                    <tr key={d.id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <span
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                            style={{
                              backgroundColor: "var(--accent-green-soft)",
                              color: "var(--accent-green)",
                            }}
                          >
                            <ArrowDownLeft className="h-3.5 w-3.5" />
                          </span>
                          <div>
                            <div className="font-medium text-xs sm:text-sm" style={{ color: "var(--text-primary)" }}>
                              {d.muxedId !== null
                                ? pocketMatch
                                  ? `${pocketMatch.label} (#${d.muxedId})`
                                  : `Muxed ID #${d.muxedId}`
                                : "Direct C… Deposit"}
                            </div>
                            {d.virtualIban && (
                              <div className="font-mono-tabular text-[11px]" style={{ color: "var(--text-muted)" }}>
                                {shortAddr(d.virtualIban, 10, 8)}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="font-mono-tabular font-medium" style={{ color: "var(--accent-green)" }}>
                        +{formatXlm(d.amount)} XLM
                      </td>
                      <td className="font-mono-tabular text-xs" style={{ color: "var(--text-secondary)" }}>
                        {shortAddr(d.from, 6, 6)}
                      </td>
                      <td className="font-mono-tabular text-xs" style={{ color: "var(--text-muted)" }}>
                        <div>#{d.ledger.toLocaleString()}</div>
                        <div>{formatTimestamp(d.ledgerClosedAt)}</div>
                      </td>
                      <td className="text-right pr-0">
                        {d.txHash ? (
                          <a
                            href={stellarExpertTxUrl(d.txHash)}
                            target="_blank"
                            rel="noreferrer"
                            className="font-mono-tabular inline-flex items-center gap-1 text-xs hover:underline"
                            style={{ color: "var(--accent-cyan)" }}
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

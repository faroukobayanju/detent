"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Cpu,
  EyeOff,
  FlaskConical,
  KeyRound,
  Landmark,
  ShieldCheck,
} from "lucide-react";
import {
  BellVaultClient,
  SorobanRpcAdapter,
  TESTNET_RPC_URL,
  TESTNET_XLM_SAC,
  fetchMuxedDeposits,
  testnetDeployments,
  type MuxedDepositEvent,
  type OnChainDelegatePolicy,
  type OnChainPocket,
  type OnChainSpendWindow,
} from "@bellvault/sdk";
import { HeaderBar, type ConsoleTab } from "@/components/HeaderBar";
import { VirtualIbansTab } from "@/components/VirtualIbansTab";
import { DelegatedPoliciesTab } from "@/components/DelegatedPoliciesTab";
import { BlindPolicyTab, type OnChainBlindPolicy } from "@/components/BlindPolicyTab";
import { RedTeamLabTab, type RedTeamProofState } from "@/components/RedTeamLabTab";
import {
  ProtocolInspectorTab,
  type OnChainQuantumCanary,
} from "@/components/ProtocolInspectorTab";
import { shortAddr, stellarExpertContractUrl } from "@/lib/format";
import {
  connectFreighterWallet,
  loadSandboxSession,
  provisionSandboxVault,
  type BrowserWalletInfo,
  type SandboxSession,
} from "@/lib/wallet";

const INITIAL_PROOF_STATE: RedTeamProofState = {
  step1: { status: "idle" },
  step2: { status: "idle" },
  step3: { status: "idle" },
  step4: { status: "idle" },
  step5: { status: "idle" },
  step6: { status: "idle" },
};

const WORKBENCH_TABS: Array<{
  id: ConsoleTab;
  label: string;
  caption: string;
  accent: string;
}> = [
  { id: "ibans", label: "Virtual IBANs", caption: "CAP-84 W…", accent: "var(--accent-cyan)" },
  { id: "policies", label: "Delegated Policies", caption: "CAP-71 / Ed25519", accent: "var(--accent-green)" },
  { id: "blind", label: "ZK Blind Policy", caption: "BN254 Groth16", accent: "var(--accent-purple)" },
  { id: "redteam", label: "60s Red-Team Lab", caption: "6 Live Proofs", accent: "var(--accent-orange)" },
  { id: "inspector", label: "Protocol Inspector", caption: "ML-DSA-65 · Canary", accent: "var(--text-secondary)" },
];

function PillarDiagram({ kind }: { kind: "cap84" | "zk" | "pq" }) {
  if (kind === "cap84") {
    return (
      <svg viewBox="0 0 180 54" className="h-[54px] w-[180px]" aria-hidden="true">
        <line x1="16" y1="27" x2="74" y2="27" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
        <line x1="74" y1="27" x2="148" y2="10" stroke="rgba(86,216,255,0.45)" strokeWidth="1" />
        <line x1="74" y1="27" x2="148" y2="27" stroke="rgba(86,216,255,0.45)" strokeWidth="1" />
        <line x1="74" y1="27" x2="148" y2="44" stroke="rgba(86,216,255,0.45)" strokeWidth="1" />
        <rect x="6" y="19" width="16" height="16" rx="3" fill="none" stroke="rgba(255,255,255,0.32)" strokeWidth="1" />
        <circle cx="74" cy="27" r="4" fill="#56d8ff" />
        <rect x="148" y="4" width="22" height="12" rx="3" fill="none" stroke="rgba(86,216,255,0.55)" strokeWidth="1" />
        <rect x="148" y="21" width="22" height="12" rx="3" fill="none" stroke="rgba(86,216,255,0.55)" strokeWidth="1" />
        <rect x="148" y="38" width="22" height="12" rx="3" fill="none" stroke="rgba(86,216,255,0.55)" strokeWidth="1" />
        <circle cx="159" cy="10" r="2" fill="#56d8ff" />
        <circle cx="159" cy="27" r="2" fill="#56d8ff" />
        <circle cx="159" cy="44" r="2" fill="#56d8ff" />
      </svg>
    );
  }
  if (kind === "zk") {
    return (
      <svg viewBox="0 0 180 54" className="h-[54px] w-[180px]" aria-hidden="true">
        <polygon points="34,8 56,27 34,46 12,27" fill="none" stroke="rgba(173,117,247,0.55)" strokeWidth="1" />
        <line x1="56" y1="27" x2="112" y2="27" stroke="rgba(255,255,255,0.16)" strokeWidth="1" strokeDasharray="3 3" />
        <rect x="112" y="13" width="52" height="28" rx="4" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
        <circle cx="34" cy="27" r="3.5" fill="#ad75f7" />
        <circle cx="126" cy="27" r="2.5" fill="#7fee64" />
        <line x1="136" y1="22" x2="154" y2="22" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
        <line x1="136" y1="32" x2="150" y2="32" stroke="rgba(173,117,247,0.55)" strokeWidth="1" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 180 54" className="h-[54px] w-[180px]" aria-hidden="true">
      <circle cx="42" cy="27" r="18" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
      <path d="M 42 9 A 18 18 0 0 1 60 27" fill="none" stroke="#7fee64" strokeWidth="2" />
      <circle cx="42" cy="27" r="3.5" fill="#7fee64" />
      <line x1="60" y1="27" x2="116" y2="27" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
      <rect x="116" y="11" width="44" height="32" rx="4" fill="none" stroke="rgba(251,116,85,0.45)" strokeWidth="1" />
      <circle cx="138" cy="27" r="3.5" fill="#fb7455" />
    </svg>
  );
}

export default function DetentConsolePage() {
  const [activeTab, setActiveTab] = useState<ConsoleTab>("ibans");
  const [sandbox, setSandbox] = useState<SandboxSession | null>(null);
  const [vaultId, setVaultId] = useState<string>(testnetDeployments.demoVaultId);
  const [browserWallet, setBrowserWallet] = useState<BrowserWalletInfo | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [provisioning, setProvisioning] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const [balanceStroops, setBalanceStroops] = useState<bigint>(0n);
  const [isFrozen, setIsFrozen] = useState<boolean>(false);
  const [isQuantumEmergency, setIsQuantumEmergency] = useState<boolean>(false);
  const [sandboxQuantumEmergency, setSandboxQuantumEmergency] = useState<boolean>(false);
  const [blindPolicy, setBlindPolicy] = useState<OnChainBlindPolicy | null>(null);
  const [blindSpendWindow, setBlindSpendWindow] = useState<OnChainSpendWindow>({
    windowStart: 0n,
    windowSpent: 0n,
  });
  const [quantumCanary, setQuantumCanary] = useState<OnChainQuantumCanary | null>(null);
  const [pqRootBytes, setPqRootBytes] = useState<Uint8Array | null>(null);
  const [pockets, setPockets] = useState<OnChainPocket[]>([]);
  const [delegates, setDelegates] = useState<OnChainDelegatePolicy[]>([]);
  const [spendWindows, setSpendWindows] = useState<Record<string, OnChainSpendWindow>>({});
  const [deposits, setDeposits] = useState<MuxedDepositEvent[]>([]);

  // Lifted Red-Team Lab proof results so tab switches never clear verified on-chain receipts
  const [redTeamState, setRedTeamState] = useState<RedTeamProofState>(INITIAL_PROOF_STATE);

  useEffect(() => {
    const saved = loadSandboxSession();
    if (saved) {
      setSandbox(saved);
    }
  }, []);

  const syncVaultState = useCallback(
    async (targetVaultId: string, activeSandboxId?: string | null) => {
      if (!targetVaultId) return;
      setLoading(true);
      setGlobalError(null);
      try {
        const client = new BellVaultClient(targetVaultId, TESTNET_RPC_URL);
        const rpc = new SorobanRpcAdapter(TESTNET_RPC_URL);

        const [
          bal,
          frozen,
          quantumEmergency,
          blindPol,
          blindWin,
          canary,
          pqRoot,
          pocketList,
          delegateList,
          depositEvents,
        ] = await Promise.all([
          client.getTokenBalance(TESTNET_XLM_SAC),
          client.isFrozen(),
          client.isQuantumEmergency(),
          client.getBlindPolicy(),
          client.getBlindSpendWindow().catch(() => ({ windowStart: 0n, windowSpent: 0n })),
          client.getQuantumCanary(),
          client.getPqRoot(),
          client.listPockets(),
          client.listDelegates(),
          fetchMuxedDeposits(rpc, targetVaultId, [TESTNET_XLM_SAC], { maxLookbackLedgers: 9_000 }),
        ]);

        const winEntries = await Promise.all(
          delegateList.map(async (d) => [d.signer, await client.getSpendWindow(d.signer)] as const),
        );

        setBalanceStroops(bal);
        setIsFrozen(frozen);
        setIsQuantumEmergency(quantumEmergency);
        setBlindPolicy(blindPol);
        setBlindSpendWindow(blindWin);
        setQuantumCanary(canary);
        setPqRootBytes(pqRoot);
        setPockets(pocketList);
        setDelegates(delegateList);
        setSpendWindows(Object.fromEntries(winEntries));
        setDeposits(depositEvents);

        const sId = activeSandboxId ?? sandbox?.vaultId;
        if (sId) {
          if (sId === targetVaultId) {
            setSandboxQuantumEmergency(quantumEmergency);
          } else {
            const sClient = new BellVaultClient(sId, TESTNET_RPC_URL);
            const sEmergency = await sClient.isQuantumEmergency();
            setSandboxQuantumEmergency(sEmergency);
          }
        } else {
          setSandboxQuantumEmergency(false);
        }
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [sandbox?.vaultId],
  );

  useEffect(() => {
    void syncVaultState(vaultId, sandbox?.vaultId ?? null);
  }, [vaultId, sandbox?.vaultId, syncVaultState]);

  const handleLaunchSandbox = async () => {
    setGlobalError(null);
    setProvisioning("Generating FIPS 204 ML-DSA-65 master root & funding Testnet accounts…");
    try {
      const created = await provisionSandboxVault((step) => setProvisioning(step));
      setSandbox(created);
      setSandboxQuantumEmergency(false);
      setRedTeamState(INITIAL_PROOF_STATE);
      setVaultId(created.vaultId);
      setActiveTab("redteam");
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : String(err));
    } finally {
      setProvisioning(null);
    }
  };

  const handleConnectWallet = async () => {
    setGlobalError(null);
    try {
      const wallet = await connectFreighterWallet();
      setBrowserWallet(wallet);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : String(err));
    }
  };

  const jumpToWorkbench = (tab: ConsoleTab) => {
    setActiveTab(tab);
    if (typeof document !== "undefined") {
      document.getElementById("workbench")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const isDemoVault = vaultId === testnetDeployments.demoVaultId;
  const isOwnSandboxVault = Boolean(sandbox && vaultId === sandbox.vaultId);

  return (
    <div className="min-h-screen flex flex-col">
      <HeaderBar
        vaultId={vaultId}
        isDemoVault={isDemoVault}
        balanceStroops={balanceStroops}
        isFrozen={isFrozen}
        isQuantumEmergency={isQuantumEmergency}
        loading={loading}
        sandbox={sandbox}
        provisioning={provisioning}
        browserWallet={browserWallet}
        onRefresh={() => void syncVaultState(vaultId)}
        onLaunchSandbox={() => void handleLaunchSandbox()}
        onSwitchToDemo={() => setVaultId(testnetDeployments.demoVaultId)}
        onSwitchToSandbox={() => sandbox && setVaultId(sandbox.vaultId)}
        onConnectWallet={() => void handleConnectWallet()}
        onJumpToLab={() => jumpToWorkbench("redteam")}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 pb-16">
        {/* Hero thesis — Modal-inspired clean centered display + 3-column hairline pillars */}
        <section className="pt-10 pb-8 sm:pt-14 sm:pb-10">
          <div className="max-w-3xl mx-auto text-center space-y-4">
            <h1 className="hero-headline" style={{ color: "var(--text-primary)" }}>
              Smart-account treasuries built for{" "}
              <span style={{ color: "var(--accent-green)" }}>post-quantum Stellar</span>
            </h1>
            <p
              className="mx-auto max-w-2xl text-sm sm:text-base leading-relaxed"
              style={{ color: "var(--text-secondary)" }}
            >
              One Soroban vault combining memo-less CAP-84 virtual IBANs, private BN254 Groth16 spending policies, and a live Quantum Canary that snaps custody to FIPS 204 ML-DSA-65 on Q-Day.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => jumpToWorkbench("redteam")}
                className="dt-btn dt-btn-primary"
              >
                <span>Open 60s 6-Proof Lab</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleLaunchSandbox()}
                disabled={Boolean(provisioning)}
                className="dt-btn dt-btn-ghost"
              >
                <span>{sandbox ? "Deploy New Sandbox Vault" : "Launch Sandbox Vault"}</span>
              </button>
            </div>
          </div>

          {/* 3-column hairline-divided pillar diagrams (no icon-box cards) */}
          <div
            className="mt-10 grid grid-cols-1 gap-6 border-y py-6 md:grid-cols-3 md:gap-0"
            style={{ borderColor: "var(--border-hairline)" }}
          >
            <div className="md:pr-6 md:border-r space-y-2" style={{ borderColor: "var(--border-hairline)" }}>
              <PillarDiagram kind="cap84" />
              <div className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                CAP-84 Virtual IBANs
              </div>
              <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
                2^64 deterministic W… deposit addresses backed by one contract. Reconciled statelessly from Soroban RPC getEvents.
              </p>
            </div>

            <div className="md:px-6 md:border-r space-y-2" style={{ borderColor: "var(--border-hairline)" }}>
              <PillarDiagram kind="zk" />
              <div className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                Blind Policy ZK Proofs
              </div>
              <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
                Hidden vendor allowlists and per-tx caps enforced via 256-byte BN254 Groth16 proofs inside __check_auth.
              </p>
            </div>

            <div className="md:pl-6 space-y-2">
              <PillarDiagram kind="pq" />
              <div className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                Quantum Canary Circuit Breaker
              </div>
              <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
                Permissionless Ed25519 bounty locks out Ed25519 and BN254 permanently while leaving 3,309B ML-DSA-65 active.
              </p>
            </div>
          </div>
        </section>

        {/* System banners */}
        <div className="space-y-3 mb-6">
          {isQuantumEmergency && (
            <div
              className="rounded-[10px] border px-4 py-3 text-xs sm:text-sm flex items-start gap-2.5"
              style={{
                backgroundColor: "var(--accent-orange-soft)",
                borderColor: "var(--accent-orange-border)",
                color: "var(--accent-orange)",
              }}
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Q-Day Quantum Canary tripped on this vault — Ed25519 delegates, CAP-71 delegates, and BN254 ZK proofs are permanently disabled on-chain. Only the 3,309B FIPS 204 ML-DSA-65 master root remains active; W… deposit addresses stay live.
              </span>
            </div>
          )}

          {provisioning && (
            <div
              className="rounded-[10px] border px-4 py-3 text-xs sm:text-sm font-medium flex items-center gap-2.5"
              style={{
                backgroundColor: "var(--accent-green-soft)",
                borderColor: "var(--accent-green-border)",
                color: "var(--accent-green)",
              }}
            >
              <span
                className="h-2 w-2 rounded-full status-dot-live shrink-0"
                style={{ backgroundColor: "var(--accent-green)" }}
              />
              <span>{provisioning}</span>
            </div>
          )}

          {globalError && (
            <div
              className="rounded-[10px] border px-4 py-3 text-xs sm:text-sm"
              style={{
                backgroundColor: "var(--accent-orange-soft)",
                borderColor: "var(--accent-orange-border)",
                color: "var(--accent-orange)",
              }}
            >
              {globalError}
            </div>
          )}
        </div>

        {/* Interactive Treasury Workbench — Modal workload-switcher layout */}
        <section id="workbench" className="scroll-mt-20 space-y-5">
          {/* Tab rail */}
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <nav
              className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1"
              aria-label="Detent Treasury Console Sections"
            >
              {WORKBENCH_TABS.map((t) => {
                const active = activeTab === t.id;
                const Icon =
                  t.id === "ibans"
                    ? Landmark
                    : t.id === "policies"
                      ? KeyRound
                      : t.id === "blind"
                        ? EyeOff
                        : t.id === "redteam"
                          ? FlaskConical
                          : Cpu;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-3.5 py-2 text-xs sm:text-[13px] font-medium transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active ? "var(--bg-interactive)" : "transparent",
                      borderColor: active ? "var(--border-subtle)" : "transparent",
                      color: active ? "var(--text-primary)" : "var(--text-muted)",
                    }}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: active ? t.accent : "currentColor" }} />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="hidden md:flex items-center gap-2 text-xs" style={{ color: "var(--text-muted)" }}>
              <ShieldCheck className="h-3.5 w-3.5" style={{ color: "var(--accent-green)" }} />
              <span>Viewing</span>
              <a
                href={stellarExpertContractUrl(vaultId)}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tabular hover:underline"
                style={{ color: "var(--text-primary)" }}
              >
                {isDemoVault ? "Demo Vault" : "My Sandbox"} · {shortAddr(vaultId, 5, 4)}
              </a>
            </div>
          </div>

          {activeTab === "ibans" && (
            <VirtualIbansTab
              vaultId={vaultId}
              balanceStroops={balanceStroops}
              pockets={pockets}
              deposits={deposits}
              sandbox={sandbox}
              isOwnSandboxVault={isOwnSandboxVault}
              browserWallet={browserWallet}
              onRefresh={() => syncVaultState(vaultId)}
              onLaunchSandbox={() => void handleLaunchSandbox()}
            />
          )}

          {activeTab === "policies" && (
            <DelegatedPoliciesTab
              vaultId={vaultId}
              isFrozen={isFrozen}
              delegates={delegates}
              spendWindows={spendWindows}
              sandbox={sandbox}
              isOwnSandboxVault={isOwnSandboxVault}
              onRefresh={() => syncVaultState(vaultId)}
              onLaunchSandbox={() => void handleLaunchSandbox()}
            />
          )}

          {activeTab === "blind" && (
            <BlindPolicyTab
              vaultId={vaultId}
              isQuantumEmergency={isQuantumEmergency}
              blindPolicy={blindPolicy}
              blindSpendWindow={blindSpendWindow}
              sandbox={sandbox}
              isOwnSandboxVault={isOwnSandboxVault}
              onRefresh={() => syncVaultState(vaultId)}
              onLaunchSandbox={() => void handleLaunchSandbox()}
            />
          )}

          {activeTab === "redteam" && (
            <RedTeamLabTab
              sandbox={sandbox}
              isViewingSandbox={isOwnSandboxVault}
              sandboxQuantumEmergency={sandboxQuantumEmergency}
              provisioning={provisioning}
              proofState={redTeamState}
              onProofStateChange={setRedTeamState}
              onLaunchSandbox={handleLaunchSandbox}
              onSwitchToSandbox={() => sandbox && setVaultId(sandbox.vaultId)}
              onRefresh={() => syncVaultState(vaultId, sandbox?.vaultId ?? null)}
            />
          )}

          {activeTab === "inspector" && (
            <ProtocolInspectorTab
              vaultId={vaultId}
              pqRootBytes={pqRootBytes}
              isQuantumEmergency={isQuantumEmergency}
              quantumCanary={quantumCanary}
              provisioning={provisioning}
              onDeployNewVault={handleLaunchSandbox}
            />
          )}
        </section>
      </main>

      <footer
        className="border-t footer-glow py-8 text-xs"
        style={{
          borderColor: "var(--border-hairline)",
          color: "var(--text-muted)",
        }}
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <img src="/logo-mark.svg" alt="Detent" width={18} height={18} className="h-[18px] w-[18px]" />
            <span style={{ color: "var(--text-secondary)" }}>
              Detent (BellVault Protocol 30 Core)
            </span>
            <span>·</span>
            <span>Unaudited Testnet Preview</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono-tabular text-[11px]">
            <a
              href={stellarExpertContractUrl(testnetDeployments.factoryId)}
              target="_blank"
              rel="noreferrer"
              className="hover:underline"
              style={{ color: "var(--text-secondary)" }}
            >
              Factory {shortAddr(testnetDeployments.factoryId, 5, 4)}
            </a>
            <span>·</span>
            <a
              href={stellarExpertContractUrl(testnetDeployments.demoVaultId)}
              target="_blank"
              rel="noreferrer"
              className="hover:underline"
              style={{ color: "var(--text-secondary)" }}
            >
              Demo {shortAddr(testnetDeployments.demoVaultId, 5, 4)}
            </a>
            <span>·</span>
            <span>CAP-84 · BN254 · ML-DSA-65</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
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
import { RedTeamLabTab } from "@/components/RedTeamLabTab";
import {
  ProtocolInspectorTab,
  type OnChainQuantumCanary,
} from "@/components/ProtocolInspectorTab";
import {
  connectFreighterWallet,
  loadSandboxSession,
  provisionSandboxVault,
  type BrowserWalletInfo,
  type SandboxSession,
} from "@/lib/wallet";

export default function BellVaultConsolePage() {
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
  const [blindPolicy, setBlindPolicy] = useState<OnChainBlindPolicy | null>(null);
  const [quantumCanary, setQuantumCanary] = useState<OnChainQuantumCanary | null>(null);
  const [pqRootBytes, setPqRootBytes] = useState<Uint8Array | null>(null);
  const [pockets, setPockets] = useState<OnChainPocket[]>([]);
  const [delegates, setDelegates] = useState<OnChainDelegatePolicy[]>([]);
  const [spendWindows, setSpendWindows] = useState<Record<string, OnChainSpendWindow>>({});
  const [deposits, setDeposits] = useState<MuxedDepositEvent[]>([]);

  useEffect(() => {
    const saved = loadSandboxSession();
    if (saved) {
      setSandbox(saved);
    }
  }, []);

  const syncVaultState = useCallback(async (targetVaultId: string) => {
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
        client.getQuantumCanary(),
        client.getPqRoot(),
        client.listPockets(),
        client.listDelegates(),
        fetchMuxedDeposits(rpc, targetVaultId, [TESTNET_XLM_SAC], { maxLookbackLedgers: 15_000 }),
      ]);

      const winEntries = await Promise.all(
        delegateList.map(async (d) => [d.signer, await client.getSpendWindow(d.signer)] as const),
      );

      setBalanceStroops(bal);
      setIsFrozen(frozen);
      setIsQuantumEmergency(quantumEmergency);
      setBlindPolicy(blindPol);
      setQuantumCanary(canary);
      setPqRootBytes(pqRoot);
      setPockets(pocketList);
      setDelegates(delegateList);
      setSpendWindows(Object.fromEntries(winEntries));
      setDeposits(depositEvents);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void syncVaultState(vaultId);
  }, [vaultId, syncVaultState]);

  const handleLaunchSandbox = async () => {
    setGlobalError(null);
    setProvisioning("Generating FIPS 204 ML-DSA-65 master root & funding Testnet accounts…");
    try {
      const created = await provisionSandboxVault((step) => setProvisioning(step));
      setSandbox(created);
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

  const isDemoVault = vaultId === testnetDeployments.demoVaultId;
  const isOwnSandboxVault = Boolean(sandbox && vaultId === sandbox.vaultId);

  return (
    <div className="min-h-screen flex flex-col">
      <HeaderBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        vaultId={vaultId}
        isDemoVault={isDemoVault}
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
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 space-y-5">
        {isQuantumEmergency && (
          <div
            className="rounded-lg border px-4 py-3 text-xs sm:text-sm flex items-start gap-2.5"
            style={{
              backgroundColor: "var(--color-danger-soft)",
              borderColor: "var(--color-danger)",
              color: "var(--color-danger)",
            }}
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Q-Day Quantum Canary tripped — all classical elliptic-curve keys (Ed25519 delegates &amp; BN254 ZK proofs) are permanently disabled on-chain. Only the 3,309B FIPS 204 ML-DSA-65 master root remains active; all W… Virtual IBAN deposit addresses continue working.
            </span>
          </div>
        )}

        {provisioning && (
          <div
            className="rounded-lg border px-4 py-3 text-sm font-medium"
            style={{
              backgroundColor: "var(--color-accent-soft)",
              borderColor: "var(--color-accent)",
              color: "var(--color-accent)",
            }}
          >
            {provisioning}
          </div>
        )}

        {globalError && (
          <div
            className="rounded-lg border px-4 py-3 text-sm"
            style={{
              backgroundColor: "var(--color-danger-soft)",
              borderColor: "var(--color-danger)",
              color: "var(--color-danger)",
            }}
          >
            {globalError}
          </div>
        )}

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
            sandbox={sandbox}
            isOwnSandboxVault={isOwnSandboxVault}
            onRefresh={() => syncVaultState(vaultId)}
            onLaunchSandbox={() => void handleLaunchSandbox()}
          />
        )}

        {activeTab === "redteam" && (
          <RedTeamLabTab
            sandbox={sandbox}
            isQuantumEmergency={isQuantumEmergency}
            provisioning={provisioning}
            onLaunchSandbox={handleLaunchSandbox}
            onRefresh={() => syncVaultState(vaultId)}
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
      </main>

      <footer
        className="border-t py-4 text-xs"
        style={{
          borderColor: "var(--color-border)",
          color: "var(--color-muted)",
        }}
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-wrap items-center justify-between gap-2">
          <span>
            BellVault · Stellar Protocol 30 (&quot;Bell&quot;) Testnet Preview · Unaudited smart-account contracts
          </span>
          <span className="font-mono-tabular">
            CAP-84 W… · CAP-87 ML-DSA-65 · Protocol 25 BN254 Groth16 · Q-Day Quantum Canary
          </span>
        </div>
      </footer>
    </div>
  );
}

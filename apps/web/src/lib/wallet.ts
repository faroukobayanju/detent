import {
  BellVaultClient,
  BellVaultFactoryClient,
  Keypair,
  StrKey,
  TESTNET_RPC_URL,
  TESTNET_XLM_SAC,
  buildBlindPolicyTree,
  fromHex,
  fundWithFriendbot,
  generateMlDsa65Keypair,
  serializeGroth16Vk,
  testnetDeployments,
  toHex,
  type BlindPolicyTree,
  type SnarkjsVk,
} from "@bellvault/sdk";

export const BLIND_POLICY_WASM_URL = "/zk/blind_policy.wasm";
export const BLIND_POLICY_ZKEY_URL = "/zk/blind_policy_final.zkey";
export const BLIND_POLICY_VK_URL = "/zk/verification_key.json";

export interface SandboxBlindPolicyRule {
  recipient: string;
  label: string;
  token: string;
  secretPerTxCap: string;
  secretSalt: string;
}

export interface SandboxSession {
  vaultId: string;
  payerSecret: string;
  payerPublic: string;
  opsBotSecret: string;
  opsBotPublic: string;
  vendorPublic: string;
  attackerPublic: string;
  canarySecret: string;
  canaryPublic: string;
  pqPublicKeyHex: string;
  pqSecretKeyHex: string;
  blindPolicyRootHex: string;
  blindPolicyRules: SandboxBlindPolicyRule[];
  deployTxHash: string;
  createdAt: string;
}

const STORAGE_KEY = "bellvault:p30:sandbox:v2";

function randomSalt128(): bigint {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let value = 0n;
  for (const b of bytes) {
    value = (value << 8n) | BigInt(b);
  }
  return value === 0n ? 1n : value;
}

export function loadSandboxSession(): SandboxSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SandboxSession>;
    if (
      !parsed.vaultId ||
      !parsed.pqSecretKeyHex ||
      !parsed.payerSecret ||
      !parsed.canarySecret ||
      !parsed.canaryPublic ||
      !parsed.blindPolicyRootHex ||
      !Array.isArray(parsed.blindPolicyRules)
    ) {
      return null;
    }
    return parsed as SandboxSession;
  } catch {
    return null;
  }
}

export function saveSandboxSession(session: SandboxSession): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

export function clearSandboxSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
}

/**
 * Reconstructs the depth-4 Poseidon Merkle Blind Policy tree from the browser-stored private rules.
 */
export async function rebuildSandboxBlindPolicyTree(
  session: SandboxSession,
): Promise<BlindPolicyTree> {
  return buildBlindPolicyTree(
    session.blindPolicyRules.map((rule) => ({
      recipient: rule.recipient,
      token: rule.token,
      secretPerTxCap: BigInt(rule.secretPerTxCap),
      secretSalt: BigInt(rule.secretSalt),
    })),
  );
}

/**
 * 1-click Instant Testnet Sandbox provisioning:
 * 1. Generates real in-browser Ed25519 payer/ops/vendor/attacker/canary keys + FIPS 204 ML-DSA-65 master root.
 * 2. Funds accounts on Stellar Testnet via Friendbot.
 * 3. Deploys a fresh personal BellVault through the live BellVaultFactory contract.
 * 4. Registers starter Virtual IBAN #1042 and a capped Ops Payout Bot (50 XLM/tx, 150 XLM/24h).
 * 5. Commits a private 2-rule Poseidon Merkle ZK Blind Policy root & Groth16 VK on-chain.
 * 6. Configures the vault's Ed25519 Quantum Canary circuit breaker (5 XLM bounty).
 */
export async function provisionSandboxVault(
  onProgress?: (step: string) => void,
): Promise<SandboxSession> {
  const payer = Keypair.random();
  const opsBot = Keypair.random();
  const vendor = Keypair.random();
  const attacker = Keypair.random();
  const canary = Keypair.random();
  const pqMaster = generateMlDsa65Keypair();

  onProgress?.("Funding 4 ephemeral Testnet accounts via Friendbot…");
  await Promise.all([
    fundWithFriendbot(payer.publicKey()),
    fundWithFriendbot(opsBot.publicKey()),
    fundWithFriendbot(vendor.publicKey()),
    fundWithFriendbot(attacker.publicKey()),
  ]);

  onProgress?.("Deploying personal ML-DSA-65 BellVault via BellVaultFactory…");
  const salt = new Uint8Array(32);
  crypto.getRandomValues(salt);
  const factory = new BellVaultFactoryClient(testnetDeployments.factoryId, TESTNET_RPC_URL);
  const deployRes = await factory.deployVault(payer, salt, pqMaster.publicKey);
  const vaultId = deployRes.vaultId;

  const vault = new BellVaultClient(vaultId, TESTNET_RPC_URL);

  onProgress?.("Signing starter Virtual IBAN #1042 with 3,309B ML-DSA-65 root…");
  await vault.registerPocket(payer, pqMaster.secretKey, {
    id: 1042n,
    label: "Acme Corp Q4 Retainer",
    token: TESTNET_XLM_SAC,
    expectedAmount: 100_0000000n,
    assignedDelegate: opsBot.publicKey(),
  });

  onProgress?.("Configuring capped Ops Bot policy (50 XLM/tx · 150 XLM/24h · vendor allowlist)…");
  await vault.setDelegate(payer, pqMaster.secretKey, {
    signer: opsBot.publicKey(),
    publicKey32: new Uint8Array(StrKey.decodeEd25519PublicKey(opsBot.publicKey())),
    label: "Ops Payout Bot (50 XLM/tx)",
    token: TESTNET_XLM_SAC,
    perTxLimit: 50_0000000n,
    dailyLimit: 150_0000000n,
    allowedRecipients: [vendor.publicKey()],
    expiresAt: 0n,
  });

  onProgress?.("Committing private BN254 Groth16 Blind Policy Poseidon root on-chain…");
  const vkResp = await fetch(BLIND_POLICY_VK_URL);
  if (!vkResp.ok) {
    throw new Error(`Failed to fetch ZK verification key (${vkResp.status}).`);
  }
  const vkJson = (await vkResp.json()) as SnarkjsVk;
  const vk = serializeGroth16Vk(vkJson);

  const blindPolicyRules: SandboxBlindPolicyRule[] = [
    {
      recipient: vendor.publicKey(),
      label: "Secret Vendor A",
      token: TESTNET_XLM_SAC,
      secretPerTxCap: (40_0000000n).toString(),
      secretSalt: randomSalt128().toString(),
    },
    {
      recipient: payer.publicKey(),
      label: "Secret Reserve B",
      token: TESTNET_XLM_SAC,
      secretPerTxCap: (25_0000000n).toString(),
      secretSalt: randomSalt128().toString(),
    },
  ];

  const tree = await buildBlindPolicyTree(
    blindPolicyRules.map((rule) => ({
      recipient: rule.recipient,
      token: rule.token,
      secretPerTxCap: BigInt(rule.secretPerTxCap),
      secretSalt: BigInt(rule.secretSalt),
    })),
  );
  const blindPolicyRootHex = toHex(tree.policyRootBytes32);

  await vault.setBlindPolicy(payer, pqMaster.secretKey, {
    policyRoot: tree.policyRootBytes32,
    vk,
    enabled: true,
    dailyLimit: 100_0000000n,
  });

  onProgress?.("Arming Quantum Canary circuit breaker (5 XLM Ed25519 bounty)…");
  await vault.configureQuantumCanary(payer, pqMaster.secretKey, {
    canaryPk: new Uint8Array(StrKey.decodeEd25519PublicKey(canary.publicKey())),
    bountyToken: TESTNET_XLM_SAC,
    bountyAmount: 5_0000000n,
  });

  const session: SandboxSession = {
    vaultId,
    payerSecret: payer.secret(),
    payerPublic: payer.publicKey(),
    opsBotSecret: opsBot.secret(),
    opsBotPublic: opsBot.publicKey(),
    vendorPublic: vendor.publicKey(),
    attackerPublic: attacker.publicKey(),
    canarySecret: canary.secret(),
    canaryPublic: canary.publicKey(),
    pqPublicKeyHex: toHex(pqMaster.publicKey),
    pqSecretKeyHex: toHex(pqMaster.secretKey),
    blindPolicyRootHex,
    blindPolicyRules,
    deployTxHash: deployRes.hash,
    createdAt: new Date().toISOString(),
  };

  saveSandboxSession(session);
  return session;
}

export function getSandboxKeys(session: SandboxSession) {
  return {
    payer: Keypair.fromSecret(session.payerSecret),
    opsBot: Keypair.fromSecret(session.opsBotSecret),
    canary: Keypair.fromSecret(session.canarySecret),
    pqPublicKey: fromHex(session.pqPublicKeyHex),
    pqSecretKey: fromHex(session.pqSecretKeyHex),
  };
}

/**
 * Optional Varial / Freighter browser wallet adapter (for users paying W... addresses from their own extension).
 */
export interface BrowserWalletInfo {
  publicKey: string;
  signTransaction: (txXdr: string, networkPassphrase: string) => Promise<string>;
}

export async function connectFreighterWallet(): Promise<BrowserWalletInfo> {
  const win = window as unknown as {
    freighterApi?: {
      isConnected?: () => Promise<{ isConnected: boolean } | boolean>;
      requestAccess?: () => Promise<{ address?: string; error?: string } | string>;
      signTransaction?: (
        xdr: string,
        opts: { networkPassphrase: string },
      ) => Promise<{ signedTxXdr?: string; error?: string } | string>;
    };
  };

  if (!win.freighterApi?.requestAccess || !win.freighterApi?.signTransaction) {
    throw new Error(
      "Varial / Freighter extension not detected. Use the 1-click Instant Testnet Sandbox instead — zero extension needed.",
    );
  }

  const access = await win.freighterApi.requestAccess();
  const address = typeof access === "string" ? access : access.address;
  if (!address) {
    throw new Error(
      typeof access === "object" && access.error
        ? access.error
        : "Wallet access was rejected.",
    );
  }

  return {
    publicKey: address,
    signTransaction: async (txXdr: string, networkPassphrase: string) => {
      const signed = await win.freighterApi!.signTransaction!(txXdr, { networkPassphrase });
      const resultXdr = typeof signed === "string" ? signed : signed.signedTxXdr;
      if (!resultXdr) {
        throw new Error(
          typeof signed === "object" && signed.error
            ? signed.error
            : "Wallet signing cancelled.",
        );
      }
      return resultXdr;
    },
  };
}

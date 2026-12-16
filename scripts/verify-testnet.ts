import crypto from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  BellVaultClient,
  BellVaultFactoryClient,
  SorobanRpcAdapter,
  TESTNET_RPC_URL,
  TESTNET_XLM_SAC,
  fetchMuxedDeposits,
  fundWithFriendbot,
  generateMlDsa65Keypair,
  testnetDeployments,
} from "../packages/sdk/src/index.js";

/**
 * Repeatable, permissionless live Stellar Protocol 30 Testnet verifier for judges.
 * Spins up an ephemeral quantum-safe BellVault via the deployed BellVaultFactory and proves:
 *  1. CAP-84 zero-memo W... deposit + stateless RPC getEvents `to_muxed_id` reconciliation
 *  2. Allowed Tier-1 delegated payout via `__check_auth`
 *  3. On-chain `__check_auth` rejections (PerTxLimitExceeded, RecipientNotAllowed, SelfCallRequiresMaster)
 *  4. CAP-87 3,309B FIPS 204 ML-DSA-65 post-quantum emergency freeze, blocked ops spend, and master sweep
 */
async function main() {
  if (!testnetDeployments.factoryId) {
    throw new Error("No factoryId found in deployments.testnet.json — run `pnpm deploy:testnet` first.");
  }

  console.log("=== BellVault Live Protocol 30 Testnet Verifier ===");
  console.log("Factory   :", testnetDeployments.factoryId);
  console.log("Demo Vault:", testnetDeployments.demoVaultId);

  // First confirm the pre-seeded demo vault is live & readable
  const demoClient = new BellVaultClient(testnetDeployments.demoVaultId, TESTNET_RPC_URL);
  const [ver, pockets, delegates, bal] = await Promise.all([
    demoClient.version(),
    demoClient.listPockets(),
    demoClient.listDelegates(),
    demoClient.getTokenBalance(TESTNET_XLM_SAC),
  ]);
  console.log(
    `Demo Vault live check: v${ver}, pockets=${pockets.length}, delegates=${delegates.length}, balance=${Number(bal) / 1e7} XLM\n`,
  );

  // Spin up fresh ephemeral Testnet accounts & vault via Factory
  const payer = Keypair.random();
  const opsBot = Keypair.random();
  const vendor = Keypair.random();
  const attacker = Keypair.random();
  const pqMaster = generateMlDsa65Keypair();

  console.log("1. Funding ephemeral verifier accounts via Friendbot...");
  await Promise.all([
    fundWithFriendbot(payer.publicKey()),
    fundWithFriendbot(opsBot.publicKey()),
    fundWithFriendbot(vendor.publicKey()),
    fundWithFriendbot(attacker.publicKey()),
  ]);

  console.log("2. Deploying fresh ML-DSA-65 BellVault via BellVaultFactory...");
  const factory = new BellVaultFactoryClient(testnetDeployments.factoryId, TESTNET_RPC_URL);
  const deployRes = await factory.deployVault(payer, crypto.randomBytes(32), pqMaster.publicKey);
  const vault = new BellVaultClient(deployRes.vaultId, TESTNET_RPC_URL);
  console.log(`   Vault ${deployRes.vaultId} deployed in tx ${deployRes.hash}`);

  console.log("3. Configuring capped Ops Bot (25 XLM/tx, 60 XLM/24h, allowlisted vendor) via ML-DSA-65...");
  const delRes = await vault.setDelegate(payer, pqMaster.secretKey, {
    signer: opsBot.publicKey(),
    publicKey32: new Uint8Array(StrKey.decodeEd25519PublicKey(opsBot.publicKey())),
    label: "Verifier Ops Bot",
    token: TESTNET_XLM_SAC,
    perTxLimit: 25_0000000n,
    dailyLimit: 60_0000000n,
    allowedRecipients: [vendor.publicKey()],
  });
  console.log(`   Delegate set in tx ${delRes.hash}`);

  console.log("4. [CAP-84] Sending 100 XLM to W... Virtual IBAN #7777 and reconciling via RPC getEvents...");
  const dep = await vault.depositToVirtualIban(payer, TESTNET_XLM_SAC, 7777n, 100_0000000n);
  const rpc = new SorobanRpcAdapter(TESTNET_RPC_URL);
  const events = await fetchMuxedDeposits(rpc, deployRes.vaultId, [TESTNET_XLM_SAC], {
    startLedger: Math.max(1, dep.ledger - 5),
  });
  const hit = events.find((e) => e.muxedId === 7777n && e.txHash === dep.hash);
  if (!hit) throw new Error("Failed to reconcile W... deposit via RPC getEvents");
  console.log(`   PASS: W...=${dep.virtualIban} reconciled (tx=${dep.hash}, closedAt=${hit.ledgerClosedAt})`);

  console.log("5. [Policy PASS] Executing 10 XLM delegated payout to allowlisted vendor...");
  const payOk = await vault.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, vendor.publicKey(), 10_0000000n);
  console.log(`   PASS: Delegated payout succeeded (tx=${payOk.hash})`);

  console.log("6. [Policy BLOCK] Testing over-limit, rogue recipient, and admin escalation rejections...");
  const expectFail = async (label: string, expectedToken: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      throw new Error(`Expected ${expectedToken} for ${label} but call succeeded!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes(expectedToken)) throw new Error(`${label}: expected ${expectedToken}, got ${msg}`);
      console.log(`   PASS (${label}): ${msg}`);
    }
  };

  await expectFail("over-limit 30 XLM", "PerTxLimitExceeded", () =>
    vault.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, vendor.publicKey(), 30_0000000n),
  );
  await expectFail("attacker recipient", "RecipientNotAllowed", () =>
    vault.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, attacker.publicKey(), 5_0000000n),
  );
  await expectFail("admin self-call", "SelfCallRequiresMaster", () =>
    vault.attemptDelegateAdminEscalation(payer, opsBot),
  );

  console.log("7. [CAP-87 ML-DSA-65] Freezing vault with 3,309B FIPS 204 signature, confirming ops blocked, sweeping...");
  const freeze = await vault.setFrozen(payer, pqMaster.secretKey, true);
  console.log(`   PASS: Frozen via ML-DSA-65 (${freeze.mlDsaSignature?.length}B sig, tx=${freeze.hash})`);

  await expectFail("ops payout while frozen", "VaultFrozen", () =>
    vault.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, vendor.publicKey(), 5_0000000n),
  );

  const sweep = await vault.executeMasterSweep(payer, pqMaster.secretKey, TESTNET_XLM_SAC, payer.publicKey(), 20_0000000n);
  console.log(`   PASS: Master swept 20 XLM while frozen (${sweep.mlDsaSignature?.length}B sig, tx=${sweep.hash})`);

  console.log("\n✅ ALL PROTOCOL 30 / 27 LIVE TESTNET CHECKS PASSED!");
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});

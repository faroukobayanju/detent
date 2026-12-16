import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  BellVaultClient,
  BellVaultFactoryClient,
  SorobanRpcAdapter,
  TESTNET_RPC_URL,
  TESTNET_XLM_SAC,
  deriveVirtualIban,
  fetchMuxedDeposits,
  fundWithFriendbot,
  generateMlDsa65Keypair,
  toHex,
} from "../packages/sdk/src/index.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const VAULT_WASM = path.join(ROOT, "target/wasm32v1-none/release/bellvault.wasm");
const FACTORY_WASM = path.join(ROOT, "target/wasm32v1-none/release/bellvault_factory.wasm");
const DEPLOYMENTS_PATH = path.join(ROOT, "packages/sdk/src/deployments.testnet.json");

function runStellar(args: string[]): string {
  const out = execFileSync("stellar", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return out.trim();
}

async function main() {
  console.log("=== BellVault Protocol 30 Testnet Deployment ===\n");

  if (!fs.existsSync(VAULT_WASM) || !fs.existsSync(FACTORY_WASM)) {
    console.log("Building Soroban WASMs...");
    runStellar(["contract", "build"]);
  }

  // 1. Create and fund fresh Testnet deployer + vendor + ops bot accounts via Friendbot
  const deployer = Keypair.random();
  const opsBot = Keypair.random();
  const vendor = Keypair.random();
  const attacker = Keypair.random();
  const pqMaster = generateMlDsa65Keypair();

  console.log("Funding Testnet accounts via Friendbot...");
  await Promise.all([
    fundWithFriendbot(deployer.publicKey()),
    fundWithFriendbot(opsBot.publicKey()),
    fundWithFriendbot(vendor.publicKey()),
    fundWithFriendbot(attacker.publicKey()),
  ]);
  console.log("  Deployer:", deployer.publicKey());
  console.log("  Ops Bot :", opsBot.publicKey());
  console.log("  Vendor  :", vendor.publicKey());

  // 2. Upload BellVault WASM to Protocol 30 Testnet
  console.log("\nUploading bellvault.wasm to Stellar Testnet...");
  const vaultWasmHash = runStellar([
    "contract",
    "upload",
    "--wasm",
    VAULT_WASM,
    "--source-account",
    deployer.secret(),
    "--network",
    "testnet",
  ]);
  console.log("  vaultWasmHash:", vaultWasmHash);

  // 3. Deploy BellVaultFactory via Stellar CLI (constructor: admin, vault_wasm_hash)
  console.log("\nDeploying bellvault_factory.wasm to Stellar Testnet...");
  const factoryId = runStellar([
    "contract",
    "deploy",
    "--wasm",
    FACTORY_WASM,
    "--source-account",
    deployer.secret(),
    "--network",
    "testnet",
    "--",
    "--admin",
    deployer.publicKey(),
    "--vault_wasm_hash",
    vaultWasmHash,
  ]);
  console.log("  factoryId:", factoryId);

  // 4. Deploy pre-seeded Demo BellVault through BellVaultFactory with real 1,952B ML-DSA-65 root key
  console.log("\nDeploying demo BellVault through BellVaultFactory...");
  const factoryClient = new BellVaultFactoryClient(factoryId, TESTNET_RPC_URL);
  const salt = crypto.randomBytes(32);
  const deployRes = await factoryClient.deployVault(deployer, salt, pqMaster.publicKey);
  const demoVaultId = deployRes.vaultId;
  console.log("  demoVaultId:", demoVaultId);
  console.log("  deployTx   :", deployRes.hash);

  const vaultClient = new BellVaultClient(demoVaultId, TESTNET_RPC_URL);

  // 5. Register 3 realistic Virtual IBAN pockets (signed with 3,309B FIPS 204 ML-DSA-65!)
  console.log("\nRegistering 3 Virtual IBAN pockets via ML-DSA-65 post-quantum auth...");
  const pockets = [
    { id: 1042n, label: "Acme Corp Q4 Retainer", expected: 250_0000000n },
    { id: 2088n, label: "APAC Contractor Payroll Pool", expected: 500_0000000n },
    { id: 4020n, label: "API Settlement Treasury", expected: 100_0000000n },
  ];
  for (const p of pockets) {
    const r = await vaultClient.registerPocket(deployer, pqMaster.secretKey, {
      id: p.id,
      label: p.label,
      token: TESTNET_XLM_SAC,
      expectedAmount: p.expected,
      assignedDelegate: opsBot.publicKey(),
    });
    console.log(`  Pocket #${p.id} (${deriveVirtualIban(demoVaultId, p.id).slice(0, 14)}...) tx: ${r.hash}`);
  }

  // 6. Register capped Ops Payout Bot delegate (50 XLM/tx, 150 XLM/24h, vendor allowlist)
  console.log("\nConfiguring capped Ops Payout Bot delegate via ML-DSA-65 auth...");
  const delegateRes = await vaultClient.setDelegate(deployer, pqMaster.secretKey, {
    signer: opsBot.publicKey(),
    publicKey32: new Uint8Array(StrKey.decodeEd25519PublicKey(opsBot.publicKey())),
    label: "Ops Payout Bot (50 XLM/tx)",
    token: TESTNET_XLM_SAC,
    perTxLimit: 50_0000000n,
    dailyLimit: 150_0000000n,
    allowedRecipients: [vendor.publicKey()],
    expiresAt: 0n,
  });
  console.log("  setDelegate tx:", delegateRes.hash);

  // 7. PROOF 1: Zero-memo CAP-84 W... deposit into Pocket #1042 + live RPC reconciliation
  console.log("\n[PROOF 1] Sending 250 XLM to W... Virtual IBAN (Pocket #1042) with ZERO memo...");
  const depositRes = await vaultClient.depositToVirtualIban(
    deployer,
    TESTNET_XLM_SAC,
    1042n,
    250_0000000n,
  );
  console.log("  virtualIban:", depositRes.virtualIban);
  console.log("  depositTx  :", depositRes.hash);

  const rpcAdapter = new SorobanRpcAdapter(TESTNET_RPC_URL);
  const reconciled = await fetchMuxedDeposits(rpcAdapter, demoVaultId, [TESTNET_XLM_SAC], {
    startLedger: Math.max(1, depositRes.ledger - 5),
  });
  const matched = reconciled.find((d) => d.muxedId === 1042n && d.txHash === depositRes.hash);
  if (!matched) {
    throw new Error("RPC getEvents did not return reconciled to_muxed_id=1042 deposit!");
  }
  console.log(
    `  Reconciled via RPC getEvents: to_muxed_id=${matched.muxedId}, amount=${matched.amount}, closedAt=${matched.ledgerClosedAt}`,
  );

  // 8. PROOF 2: Allowed Tier-1 delegated payout (15 XLM to allowlisted vendor)
  console.log("\n[PROOF 2] Executing allowed 15 XLM delegated payout to allowlisted vendor...");
  const payoutRes = await vaultClient.executeDelegatedPayout(
    deployer,
    opsBot,
    TESTNET_XLM_SAC,
    vendor.publicKey(),
    15_0000000n,
  );
  console.log("  delegatedPayoutTx:", payoutRes.hash);

  // 9. PROOF 3: Red-Team on-chain __check_auth rejections
  console.log("\n[PROOF 3] Triggering on-chain __check_auth rejections for compromised Ops Bot...");
  let overLimitErr = "";
  try {
    await vaultClient.executeDelegatedPayout(
      deployer,
      opsBot,
      TESTNET_XLM_SAC,
      vendor.publicKey(),
      120_0000000n,
    );
    throw new Error("UNEXPECTED: over-limit transfer succeeded!");
  } catch (err) {
    overLimitErr = err instanceof Error ? err.message : String(err);
    if (!overLimitErr.includes("PerTxLimitExceeded")) {
      throw new Error(`Expected PerTxLimitExceeded, got: ${overLimitErr}`);
    }
    console.log("  Blocked over-limit (120 XLM > 50 XLM):", overLimitErr);
  }

  let badRecipientErr = "";
  try {
    await vaultClient.executeDelegatedPayout(
      deployer,
      opsBot,
      TESTNET_XLM_SAC,
      attacker.publicKey(),
      5_0000000n,
    );
    throw new Error("UNEXPECTED: unauthorized recipient transfer succeeded!");
  } catch (err) {
    badRecipientErr = err instanceof Error ? err.message : String(err);
    if (!badRecipientErr.includes("RecipientNotAllowed")) {
      throw new Error(`Expected RecipientNotAllowed, got: ${badRecipientErr}`);
    }
    console.log("  Blocked attacker recipient:", badRecipientErr);
  }

  let escalationErr = "";
  try {
    await vaultClient.attemptDelegateAdminEscalation(deployer, opsBot);
    throw new Error("UNEXPECTED: delegate admin escalation succeeded!");
  } catch (err) {
    escalationErr = err instanceof Error ? err.message : String(err);
    if (!escalationErr.includes("SelfCallRequiresMaster")) {
      throw new Error(`Expected SelfCallRequiresMaster, got: ${escalationErr}`);
    }
    console.log("  Blocked delegate admin escalation:", escalationErr);
  }

  // 10. PROOF 4: FIPS 204 ML-DSA-65 Post-Quantum Emergency Freeze -> Ops Blocked -> Master Sweep -> Unfreeze
  console.log("\n[PROOF 4] Executing 3,309B FIPS 204 ML-DSA-65 emergency freeze & master sweep...");
  const freezeRes = await vaultClient.setFrozen(deployer, pqMaster.secretKey, true);
  console.log(
    `  mlDsaFreezeTx: ${freezeRes.hash} (sig=${freezeRes.mlDsaSignature?.length}B)`,
  );

  try {
    await vaultClient.executeDelegatedPayout(
      deployer,
      opsBot,
      TESTNET_XLM_SAC,
      vendor.publicKey(),
      5_0000000n,
    );
    throw new Error("UNEXPECTED: delegate payout succeeded while frozen!");
  } catch (err) {
    const frozenErr = err instanceof Error ? err.message : String(err);
    if (!frozenErr.includes("VaultFrozen")) {
      throw new Error(`Expected VaultFrozen, got: ${frozenErr}`);
    }
    console.log("  Blocked ops payout while frozen:", frozenErr);
  }

  const sweepRes = await vaultClient.executeMasterSweep(
    deployer,
    pqMaster.secretKey,
    TESTNET_XLM_SAC,
    deployer.publicKey(),
    25_0000000n,
  );
  console.log(
    `  mlDsaSweepTx : ${sweepRes.hash} (sig=${sweepRes.mlDsaSignature?.length}B)`,
  );

  const unfreezeRes = await vaultClient.setFrozen(deployer, pqMaster.secretKey, false);
  console.log("  unfreezeTx   :", unfreezeRes.hash);

  // Also send a second W... deposit to Pocket #2088 so the live console opens with rich multi-pocket history
  const deposit2 = await vaultClient.depositToVirtualIban(
    deployer,
    TESTNET_XLM_SAC,
    2088n,
    180_0000000n,
  );
  console.log("  Pocket #2088 depositTx:", deposit2.hash);

  // Save NON-SECRET public deployment record (zero private keys!)
  const deployment = {
    network: "testnet",
    rpcUrl: TESTNET_RPC_URL,
    xlmSacId: TESTNET_XLM_SAC,
    vaultWasmHash,
    factoryId,
    demoVaultId,
    demoVendorAddress: vendor.publicKey(),
    demoOpsBotAddress: opsBot.publicKey(),
    demoPqRootPrefixHex: toHex(pqMaster.publicKey.subarray(0, 32)),
    deployedAt: new Date().toISOString(),
    verifiedProofs: {
      factoryDeployVaultTx: deployRes.hash,
      muxedDepositTx: depositRes.hash,
      muxedDepositVirtualIban: depositRes.virtualIban,
      secondMuxedDepositTx: deposit2.hash,
      delegatedPayoutTx: payoutRes.hash,
      overLimitRejection: overLimitErr,
      unauthorizedRecipientRejection: badRecipientErr,
      adminEscalationRejection: escalationErr,
      mlDsaFreezeTx: freezeRes.hash,
      mlDsaSweepTx: sweepRes.hash,
      mlDsaUnfreezeTx: unfreezeRes.hash,
    },
  };

  fs.writeFileSync(DEPLOYMENTS_PATH, JSON.stringify(deployment, null, 2) + "\n");
  console.log(`\nSaved live Testnet deployment record to ${DEPLOYMENTS_PATH}`);
  console.log("=== ALL 4 PROTOCOL 30/27 PROOFS VERIFIED LIVE ON STELLAR TESTNET ===");
}

main().catch((err) => {
  console.error("Deployment failed:", err);
  process.exit(1);
});

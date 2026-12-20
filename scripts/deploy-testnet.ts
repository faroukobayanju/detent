import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  BellVaultClient,
  BellVaultFactoryClient,
  CANARY_DOMAIN_MSG,
  SorobanRpcAdapter,
  TESTNET_RPC_URL,
  TESTNET_XLM_SAC,
  buildBlindPolicyTree,
  deriveVirtualIban,
  fetchMuxedDeposits,
  fundWithFriendbot,
  generateMlDsa65Keypair,
  generateMlDsa87Keypair,
  serializeGroth16Vk,
  toHex,
  type SnarkjsVk,
} from "../packages/sdk/src/index.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const VAULT_WASM = path.join(ROOT, "target/wasm32v1-none/release/bellvault.wasm");
const FACTORY_WASM = path.join(ROOT, "target/wasm32v1-none/release/bellvault_factory.wasm");
const ZK_DIR = path.join(ROOT, "apps/web/public/zk");
const ZK_WASM = path.join(ZK_DIR, "blind_policy.wasm");
const ZK_ZKEY = path.join(ZK_DIR, "blind_policy_final.zkey");
const ZK_VK = path.join(ZK_DIR, "verification_key.json");
const DEPLOYMENTS_PATH = path.join(ROOT, "packages/sdk/src/deployments.testnet.json");

function runStellar(args: string[]): string {
  const out = execFileSync("stellar", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return out.trim();
}

function randomFieldSalt(): bigint {
  return BigInt("0x" + crypto.randomBytes(16).toString("hex"));
}

async function main() {
  console.log("=== Detent (BellVault v3) Protocol 30/27/25 Testnet Deployment ===\n");

  if (!fs.existsSync(VAULT_WASM) || !fs.existsSync(FACTORY_WASM)) {
    console.log("Building Soroban WASMs...");
    runStellar(["contract", "build"]);
  }
  if (!fs.existsSync(ZK_WASM) || !fs.existsSync(ZK_ZKEY) || !fs.existsSync(ZK_VK)) {
    throw new Error(`Missing ZK artifacts under ${ZK_DIR}`);
  }

  // 1. Create and fund fresh Testnet accounts via Friendbot
  const deployer = Keypair.random();
  const opsBot = Keypair.random();
  const vendor = Keypair.random();
  const attacker = Keypair.random();
  const canaryClaimant = Keypair.random();
  const pqMaster = generateMlDsa65Keypair();
  const globalCanary = Keypair.random();
  const vaultCanary = Keypair.random();

  const globalCanaryPk = new Uint8Array(StrKey.decodeEd25519PublicKey(globalCanary.publicKey()));
  const vaultCanaryPk = new Uint8Array(StrKey.decodeEd25519PublicKey(vaultCanary.publicKey()));

  console.log("Funding Testnet accounts via Friendbot...");
  await Promise.all([
    fundWithFriendbot(deployer.publicKey()),
    fundWithFriendbot(opsBot.publicKey()),
    fundWithFriendbot(vendor.publicKey()),
    fundWithFriendbot(attacker.publicKey()),
    fundWithFriendbot(canaryClaimant.publicKey()),
  ]);
  console.log("  Deployer       :", deployer.publicKey());
  console.log("  Ops Bot        :", opsBot.publicKey());
  console.log("  Vendor         :", vendor.publicKey());
  console.log("  Canary Claimant:", canaryClaimant.publicKey());

  // 2. Upload BellVault v2 WASM to Protocol 30 Testnet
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

  // 3. Deploy BellVaultFactory v2 via Stellar CLI (constructor: admin, vault_wasm_hash, global_canary_pk)
  console.log("\nDeploying bellvault_factory.wasm v2 to Stellar Testnet...");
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
    "--global_canary_pk",
    toHex(globalCanaryPk),
  ]);
  console.log("  factoryId:", factoryId);

  const factoryClient = new BellVaultFactoryClient(factoryId, TESTNET_RPC_URL);
  const factoryVersion = await factoryClient.version();
  if (factoryVersion !== 3) {
    throw new Error(`Expected factory version 3, got ${factoryVersion}`);
  }
  console.log("  factory version:", factoryVersion);

  // 4. Deploy pre-seeded Demo BellVault v2 through BellVaultFactory
  console.log("\nDeploying demo BellVault v2 through BellVaultFactory...");
  const salt = crypto.randomBytes(32);
  const deployRes = await factoryClient.deployVault(deployer, salt, pqMaster.publicKey);
  const demoVaultId = deployRes.vaultId;
  console.log("  demoVaultId:", demoVaultId);
  console.log("  deployTx   :", deployRes.hash);

  const vaultClient = new BellVaultClient(demoVaultId, TESTNET_RPC_URL);
  const [vaultVersion, vaultFactory] = await Promise.all([
    vaultClient.version(),
    vaultClient.getFactory(),
  ]);
  if (vaultVersion !== 3 || vaultFactory !== factoryId) {
    throw new Error(`Unexpected vault state: version=${vaultVersion}, factory=${vaultFactory}`);
  }
  console.log(`  vault check: v${vaultVersion}, factory=${vaultFactory}`);

  // 5. Register 3 Virtual IBAN pockets via ML-DSA-65 post-quantum auth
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

  // 7. Load Groth16 VK & commit real Poseidon Merkle Blind Policy root (ZERO vendors/caps on-chain!)
  console.log("\nConfiguring BN254 Groth16 ZK Blind Policy on demo vault via ML-DSA-65 auth...");
  const vkJson = JSON.parse(fs.readFileSync(ZK_VK, "utf8")) as SnarkjsVk;
  const serializedVk = serializeGroth16Vk(vkJson);
  const blindTree = await buildBlindPolicyTree([
    {
      recipient: vendor.publicKey(),
      token: TESTNET_XLM_SAC,
      secretPerTxCap: 40_0000000n,
      secretSalt: randomFieldSalt(),
    },
    {
      recipient: deployer.publicKey(),
      token: TESTNET_XLM_SAC,
      secretPerTxCap: 25_0000000n,
      secretSalt: randomFieldSalt(),
    },
  ]);
  const setBlindRes = await vaultClient.setBlindPolicy(deployer, pqMaster.secretKey, {
    policyRoot: blindTree.policyRootBytes32,
    vk: serializedVk,
    enabled: true,
    dailyLimit: 100_0000000n,
  });
  console.log("  policyRootHex  :", toHex(blindTree.policyRootBytes32));
  console.log("  setBlindPolicy :", setBlindRes.hash);

  // 8. Configure live Quantum Canary on demo vault (leave UN-tripped for judges!)
  console.log("\nConfiguring Quantum Canary on demo vault (remains UN-tripped)...");
  const setCanaryRes = await vaultClient.configureQuantumCanary(deployer, pqMaster.secretKey, {
    canaryPk: vaultCanaryPk,
    bountyToken: TESTNET_XLM_SAC,
    bountyAmount: 5_0000000n,
  });
  console.log("  canaryPkHex       :", toHex(vaultCanaryPk));
  console.log("  configureCanaryTx :", setCanaryRes.hash);

  // 9. PROOF 1: Zero-memo CAP-84 W... deposit into Pocket #1042 + live RPC reconciliation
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

  // 10. PROOF 2: Allowed Tier-1 delegated payout (15 XLM to allowlisted vendor)
  console.log("\n[PROOF 2] Executing allowed 15 XLM delegated payout to allowlisted vendor...");
  const payoutRes = await vaultClient.executeDelegatedPayout(
    deployer,
    opsBot,
    TESTNET_XLM_SAC,
    vendor.publicKey(),
    15_0000000n,
  );
  console.log("  delegatedPayoutTx:", payoutRes.hash);

  // 11. PROOF 3: Red-Team on-chain __check_auth rejections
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

  // 12. PROOF 4: Protocol 25 BN254 Groth16 ZK Blind Policy Payout (20 XLM to vendor using Rule 0)
  console.log("\n[PROOF 4] Executing Protocol 25 BN254 Groth16 ZK Blind Policy payout (20 XLM)...");
  const zkPayoutRes = await vaultClient.executeZkBlindPayout(deployer, {
    tokenContractId: TESTNET_XLM_SAC,
    recipient: vendor.publicKey(),
    amount: 20_0000000n,
    tree: blindTree,
    ruleIndex: 0,
    wasmUrl: ZK_WASM,
    zkeyUrl: ZK_ZKEY,
  });
  console.log(`  zkBlindPayoutTx: ${zkPayoutRes.hash} (proveTime=${zkPayoutRes.proveTimeMs}ms)`);

  // 13. PROOF 5: FIPS 204 ML-DSA-65 Emergency Freeze -> Ops Blocked -> Master Sweep -> Unfreeze
  console.log("\n[PROOF 5] Executing 3,309B FIPS 204 ML-DSA-65 emergency freeze & master sweep...");
  const freezeRes = await vaultClient.setFrozen(deployer, pqMaster.secretKey, true);
  console.log(`  mlDsaFreezeTx: ${freezeRes.hash} (sig=${freezeRes.mlDsaSignature?.length}B)`);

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
  console.log(`  mlDsaSweepTx : ${sweepRes.hash} (sig=${sweepRes.mlDsaSignature?.length}B)`);

  const unfreezeRes = await vaultClient.setFrozen(deployer, pqMaster.secretKey, false);
  console.log("  unfreezeTx   :", unfreezeRes.hash);

  // Send a second W... deposit to Pocket #2088 so the live console opens with rich history
  const deposit2 = await vaultClient.depositToVirtualIban(
    deployer,
    TESTNET_XLM_SAC,
    2088n,
    180_0000000n,
  );
  console.log("  Pocket #2088 depositTx:", deposit2.hash);

  // 14. PROOF 6: Ephemeral Q-Day Quantum Canary Trip + Post-Quantum Survival Sweep
  // Executed on a dedicated ephemeral vault from the SAME factory so demoVaultId remains UN-tripped!
  console.log("\n[PROOF 6] Running live Q-Day Quantum Canary trip on ephemeral vault (demo stays healthy)...");
  const ephPqMaster = generateMlDsa65Keypair();
  const ephCanary = Keypair.random();
  const ephCanaryPk = new Uint8Array(StrKey.decodeEd25519PublicKey(ephCanary.publicKey()));
  const ephDeploy = await factoryClient.deployVault(deployer, crypto.randomBytes(32), ephPqMaster.publicKey);
  const ephVaultId = ephDeploy.vaultId;
  const ephVault = new BellVaultClient(ephVaultId, TESTNET_RPC_URL);
  console.log("  canaryTripVaultId:", ephVaultId);

  await ephVault.setDelegate(deployer, ephPqMaster.secretKey, {
    signer: opsBot.publicKey(),
    publicKey32: new Uint8Array(StrKey.decodeEd25519PublicKey(opsBot.publicKey())),
    label: "Ephemeral Q-Day Ops Bot",
    token: TESTNET_XLM_SAC,
    perTxLimit: 50_0000000n,
    dailyLimit: 150_0000000n,
    allowedRecipients: [vendor.publicKey()],
    expiresAt: 0n,
  });
  await ephVault.setBlindPolicy(deployer, ephPqMaster.secretKey, {
    policyRoot: blindTree.policyRootBytes32,
    vk: serializedVk,
    enabled: true,
    dailyLimit: 100_0000000n,
  });
  await ephVault.configureQuantumCanary(deployer, ephPqMaster.secretKey, {
    canaryPk: ephCanaryPk,
    bountyToken: TESTNET_XLM_SAC,
    bountyAmount: 5_0000000n,
  });
  await ephVault.depositToVirtualIban(deployer, TESTNET_XLM_SAC, 9999n, 60_0000000n);

  const canarySig = new Uint8Array(ephCanary.sign(CANARY_DOMAIN_MSG));
  const tripRes = await ephVault.tripQuantumCanary(deployer, canaryClaimant.publicKey(), canarySig);
  console.log("  canaryTripTx:", tripRes.hash);

  const ephEmergency = await ephVault.isQuantumEmergency();
  if (!ephEmergency) {
    throw new Error("Expected ephemeral vault to enter Quantum Emergency after tripQuantumCanary!");
  }

  let qDayEd25519Rejection = "";
  try {
    await ephVault.executeDelegatedPayout(
      deployer,
      opsBot,
      TESTNET_XLM_SAC,
      vendor.publicKey(),
      5_0000000n,
    );
    throw new Error("UNEXPECTED: Ed25519 delegate succeeded in Q-Day mode!");
  } catch (err) {
    qDayEd25519Rejection = err instanceof Error ? err.message : String(err);
    if (!qDayEd25519Rejection.includes("QuantumEmergencyPqOnly")) {
      throw new Error(`Expected QuantumEmergencyPqOnly for Ed25519, got: ${qDayEd25519Rejection}`);
    }
    console.log("  Blocked Ed25519 in Q-Day mode:", qDayEd25519Rejection);
  }

  let qDayZkRejection = "";
  try {
    await ephVault.executeZkBlindPayout(deployer, {
      tokenContractId: TESTNET_XLM_SAC,
      recipient: vendor.publicKey(),
      amount: 5_0000000n,
      tree: blindTree,
      ruleIndex: 0,
      wasmUrl: ZK_WASM,
      zkeyUrl: ZK_ZKEY,
    });
    throw new Error("UNEXPECTED: BN254 ZK Blind Policy succeeded in Q-Day mode!");
  } catch (err) {
    qDayZkRejection = err instanceof Error ? err.message : String(err);
    if (!qDayZkRejection.includes("QuantumEmergencyPqOnly")) {
      throw new Error(`Expected QuantumEmergencyPqOnly for ZK, got: ${qDayZkRejection}`);
    }
    console.log("  Blocked BN254 ZK in Q-Day mode:", qDayZkRejection);
  }

  const survivalSweepRes = await ephVault.executeMasterSweep(
    deployer,
    ephPqMaster.secretKey,
    TESTNET_XLM_SAC,
    deployer.publicKey(),
    20_0000000n,
  );
  console.log(
    `  qDayMlDsaSurvivalSweepTx: ${survivalSweepRes.hash} (sig=${survivalSweepRes.mlDsaSignature?.length}B)`,
  );

  // Rotate ephemeral vault root from ML-DSA-65 -> CNSA 2.0 ML-DSA-87 and verify 4,627B sig on live Testnet!
  const ephPq87 = generateMlDsa87Keypair();
  const rotate87Res = await ephVault.rotatePqRoot(deployer, ephPqMaster.secretKey, ephPq87.publicKey);
  const sweep87Res = await ephVault.executeMasterSweep(
    deployer,
    ephPq87.secretKey,
    TESTNET_XLM_SAC,
    deployer.publicKey(),
    5_0000000n,
  );
  console.log(
    `  mlDsa87RotateTx: ${rotate87Res.hash} | mlDsa87SweepTx: ${sweep87Res.hash} (sig=${sweep87Res.mlDsaSignature?.length}B)`,
  );

  // Confirm demo vault remained healthy & un-tripped
  const demoEmergency = await vaultClient.isQuantumEmergency();
  if (demoEmergency) {
    throw new Error("UNEXPECTED: demo vault entered Quantum Emergency!");
  }

  // Save NON-SECRET public deployment record (zero private keys!)
  const deployment = {
    version: 3,
    network: "testnet",
    rpcUrl: TESTNET_RPC_URL,
    xlmSacId: TESTNET_XLM_SAC,
    vaultWasmHash,
    factoryId,
    demoVaultId,
    globalCanaryPkHex: toHex(globalCanaryPk),
    demoVaultCanaryPkHex: toHex(vaultCanaryPk),
    demoBlindPolicyRootHex: toHex(blindTree.policyRootBytes32),
    demoVendorAddress: vendor.publicKey(),
    demoOpsBotAddress: opsBot.publicKey(),
    demoPqRootPrefixHex: toHex(pqMaster.publicKey.subarray(0, 32)),
    deployedAt: new Date().toISOString(),
    verifiedProofs: {
      factoryDeployVaultTx: deployRes.hash,
      setBlindPolicyTx: setBlindRes.hash,
      configureCanaryTx: setCanaryRes.hash,
      muxedDepositTx: depositRes.hash,
      muxedDepositVirtualIban: depositRes.virtualIban,
      secondMuxedDepositTx: deposit2.hash,
      delegatedPayoutTx: payoutRes.hash,
      overLimitRejection: overLimitErr,
      unauthorizedRecipientRejection: badRecipientErr,
      adminEscalationRejection: escalationErr,
      zkBlindPayoutTx: zkPayoutRes.hash,
      zkProveTimeMs: zkPayoutRes.proveTimeMs,
      mlDsaFreezeTx: freezeRes.hash,
      mlDsaSweepTx: sweepRes.hash,
      mlDsaUnfreezeTx: unfreezeRes.hash,
      canaryTripVaultId: ephVaultId,
      canaryTripDeployTx: ephDeploy.hash,
      canaryTripTx: tripRes.hash,
      qDayEd25519Rejection,
      qDayZkRejection,
      qDayMlDsaSurvivalSweepTx: survivalSweepRes.hash,
      mlDsa87RotateTx: rotate87Res.hash,
      mlDsa87SweepTx: sweep87Res.hash,
    },
  };

  fs.writeFileSync(DEPLOYMENTS_PATH, JSON.stringify(deployment, null, 2) + "\n");
  console.log(`\nSaved live Testnet v2 deployment record to ${DEPLOYMENTS_PATH}`);
  console.log("=== ALL 6 PROTOCOL 30/27/25 PROOFS VERIFIED LIVE ON STELLAR TESTNET ===");
  process.exit(0);
}

main().catch((err) => {
  console.error("Deployment failed:", err);
  process.exit(1);
});

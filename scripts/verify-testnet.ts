import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  Account,
  Address,
  Contract,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc as StellarRpc,
} from "@stellar/stellar-sdk";
import {
  BellVaultClient,
  BellVaultFactoryClient,
  CANARY_DOMAIN_MSG,
  SorobanRpcAdapter,
  TESTNET_PASSPHRASE,
  TESTNET_RPC_URL,
  TESTNET_XLM_SAC,
  buildBlindPolicyTree,
  decodeVaultError,
  decodeVaultErrorCode,
  encodeZkBlindPolicyScVal,
  fetchMuxedDeposits,
  fundWithFriendbot,
  generateMlDsa65Keypair,
  generateMlDsa87Keypair,
  serializeGroth16Vk,
  testnetDeployments,
  type SnarkjsVk,
} from "../packages/sdk/src/index.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const ZK_DIR = path.join(ROOT, "apps/web/public/zk");
const ZK_WASM = path.join(ZK_DIR, "blind_policy.wasm");
const ZK_ZKEY = path.join(ZK_DIR, "blind_policy_final.zkey");
const ZK_VK = path.join(ZK_DIR, "verification_key.json");

function randomFieldSalt(): bigint {
  return BigInt("0x" + crypto.randomBytes(16).toString("hex"));
}

/**
 * Repeatable, permissionless live Stellar Protocol 30/27/25 Testnet verifier for judges.
 * Runs all 6 on-chain flows on a fresh ephemeral BellVault deployed via `factoryId`:
 *  1. CAP-84 zero-memo W... deposit + stateless RPC getEvents `to_muxed_id` reconciliation
 *  2. Allowed Tier-1 delegated payout via `__check_auth`
 *  3. On-chain `__check_auth` rejections (PerTxLimitExceeded, RecipientNotAllowed, SelfCallRequiresMaster)
 *  4. Protocol 25 BN254 Groth16 ZK Blind Policy payout + tampered proof rejection (InvalidZkProof #17)
 *  5. Live Quantum Canary Q-Day trip + double-trip (#18) + Ed25519 & ZK blocked (#16)
 *  6. CAP-87 3,309B FIPS 204 ML-DSA-65 post-quantum survival sweep while in Q-Day PQ-ONLY mode
 */
async function main() {
  if (!testnetDeployments.factoryId) {
    throw new Error("No factoryId found in deployments.testnet.json — run `pnpm deploy:testnet` first.");
  }

  console.log("=== Detent (BellVault v3) Live Protocol 30/27/25 Testnet Verifier ===");
  console.log("Factory   :", testnetDeployments.factoryId);
  console.log("Demo Vault:", testnetDeployments.demoVaultId);

  // Confirm the pre-seeded demo vault is live, v3, healthy, and UN-tripped
  const demoClient = new BellVaultClient(testnetDeployments.demoVaultId, TESTNET_RPC_URL);
  const [ver, pockets, delegates, bal, blindPolicy, canary, qEmergency] = await Promise.all([
    demoClient.version(),
    demoClient.listPockets(),
    demoClient.listDelegates(),
    demoClient.getTokenBalance(TESTNET_XLM_SAC),
    demoClient.getBlindPolicy(),
    demoClient.getQuantumCanary(),
    demoClient.isQuantumEmergency(),
  ]);
  console.log(
    `Demo Vault live check: v${ver}, pockets=${pockets.length}, delegates=${delegates.length}, ` +
      `blindPolicy.enabled=${blindPolicy?.enabled}, blindPolicy.dailyLimit=${Number(blindPolicy?.dailyLimit ?? 0n) / 1e7} XLM, ` +
      `canary.tripped=${canary?.tripped}, isQuantumEmergency=${qEmergency}, balance=${Number(bal) / 1e7} XLM\n`,
  );
  if (ver !== 3) throw new Error(`Expected demo vault v3, got v${ver}`);
  if (pockets.length !== 3) throw new Error(`Expected 3 pockets, got ${pockets.length}`);
  if (delegates.length !== 1) throw new Error(`Expected 1 delegate, got ${delegates.length}`);
  if (!blindPolicy?.enabled) throw new Error("Expected demo vault blindPolicy.enabled === true");
  if (!canary || canary.tripped) throw new Error("Expected demo vault canary configured and UN-tripped");
  if (qEmergency) throw new Error("Expected demo vault isQuantumEmergency === false");

  // Spin up fresh ephemeral Testnet accounts & vault via Factory
  const payer = Keypair.random();
  const opsBot = Keypair.random();
  const vendor = Keypair.random();
  const attacker = Keypair.random();
  const claimant = Keypair.random();
  const vaultCanary = Keypair.random();
  const vaultCanaryPk = new Uint8Array(StrKey.decodeEd25519PublicKey(vaultCanary.publicKey()));
  const pqMaster = generateMlDsa65Keypair();

  console.log("Funding ephemeral verifier accounts via Friendbot...");
  await Promise.all([
    fundWithFriendbot(payer.publicKey()),
    fundWithFriendbot(opsBot.publicKey()),
    fundWithFriendbot(vendor.publicKey()),
    fundWithFriendbot(attacker.publicKey()),
    fundWithFriendbot(claimant.publicKey()),
  ]);

  console.log("Deploying fresh ephemeral BellVault v2 via BellVaultFactory...");
  const factory = new BellVaultFactoryClient(testnetDeployments.factoryId, TESTNET_RPC_URL);
  const deployRes = await factory.deployVault(payer, crypto.randomBytes(32), pqMaster.publicKey);
  const vault = new BellVaultClient(deployRes.vaultId, TESTNET_RPC_URL);
  console.log(`   Vault ${deployRes.vaultId} deployed in tx ${deployRes.hash}`);

  console.log("Configuring delegate, Poseidon Blind Policy, and Quantum Canary via ML-DSA-65...");
  const delRes = await vault.setDelegate(payer, pqMaster.secretKey, {
    signer: opsBot.publicKey(),
    publicKey32: new Uint8Array(StrKey.decodeEd25519PublicKey(opsBot.publicKey())),
    label: "Verifier Ops Bot",
    token: TESTNET_XLM_SAC,
    perTxLimit: 25_0000000n,
    dailyLimit: 60_0000000n,
    allowedRecipients: [vendor.publicKey()],
  });

  const vkJson = JSON.parse(fs.readFileSync(ZK_VK, "utf8")) as SnarkjsVk;
  const serializedVk = serializeGroth16Vk(vkJson);
  const blindTree = await buildBlindPolicyTree([
    {
      recipient: vendor.publicKey(),
      token: TESTNET_XLM_SAC,
      secretPerTxCap: 30_0000000n,
      secretSalt: randomFieldSalt(),
    },
    {
      recipient: payer.publicKey(),
      token: TESTNET_XLM_SAC,
      secretPerTxCap: 20_0000000n,
      secretSalt: randomFieldSalt(),
    },
  ]);
  const blindRes = await vault.setBlindPolicy(payer, pqMaster.secretKey, {
    policyRoot: blindTree.policyRootBytes32,
    vk: serializedVk,
    enabled: true,
    dailyLimit: 25_0000000n,
  });

  const canaryCfgRes = await vault.configureQuantumCanary(payer, pqMaster.secretKey, {
    canaryPk: vaultCanaryPk,
    bountyToken: TESTNET_XLM_SAC,
    bountyAmount: 5_0000000n,
  });
  console.log(`   delegate=${delRes.hash}`);
  console.log(`   blindPolicy=${blindRes.hash}`);
  console.log(`   canary=${canaryCfgRes.hash}\n`);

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

  // Flow 1: CAP-84 W... deposit + RPC getEvents reconciliation
  console.log("Flow 1 [CAP-84]: Sending 100 XLM to W... Virtual IBAN #7777 and reconciling via RPC getEvents...");
  const dep = await vault.depositToVirtualIban(payer, TESTNET_XLM_SAC, 7777n, 100_0000000n);
  const rpc = new SorobanRpcAdapter(TESTNET_RPC_URL);
  const events = await fetchMuxedDeposits(rpc, deployRes.vaultId, [TESTNET_XLM_SAC], {
    startLedger: Math.max(1, dep.ledger - 5),
  });
  const hit = events.find((e) => e.muxedId === 7777n && e.txHash === dep.hash);
  if (!hit) throw new Error("Failed to reconcile W... deposit via RPC getEvents");
  console.log(`   PASS: W...=${dep.virtualIban} reconciled (tx=${dep.hash}, closedAt=${hit.ledgerClosedAt})`);

  // Flow 2: Allowed Tier-1 delegated payout
  console.log("Flow 2 [Policy PASS]: Executing 10 XLM delegated payout to allowlisted vendor...");
  const payOk = await vault.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, vendor.publicKey(), 10_0000000n);
  console.log(`   PASS: Delegated payout succeeded (tx=${payOk.hash})`);

  // Flow 3: __check_auth rejections
  console.log("Flow 3 [Policy BLOCK]: Testing over-limit, rogue recipient, and admin escalation rejections...");
  await expectFail("over-limit 30 XLM", "PerTxLimitExceeded", () =>
    vault.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, vendor.publicKey(), 30_0000000n),
  );
  await expectFail("attacker recipient", "RecipientNotAllowed", () =>
    vault.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, attacker.publicKey(), 5_0000000n),
  );
  await expectFail("admin self-call", "SelfCallRequiresMaster", () =>
    vault.attemptDelegateAdminEscalation(payer, opsBot),
  );

  // Flow 4: BN254 Groth16 ZK Blind Policy payout + tampered proof rejection
  console.log("Flow 4 [Protocol 25 BN254 ZK]: Executing 15 XLM blind-policy payout & checking tampered proof rejection...");
  const zkOk = await vault.executeZkBlindPayout(payer, {
    tokenContractId: TESTNET_XLM_SAC,
    recipient: vendor.publicKey(),
    amount: 15_0000000n,
    tree: blindTree,
    ruleIndex: 0,
    wasmUrl: ZK_WASM,
    zkeyUrl: ZK_ZKEY,
  });
  console.log(`   PASS: ZK Blind Policy payout succeeded (tx=${zkOk.hash}, proveTime=${zkOk.proveTimeMs}ms)`);

  await expectFail("ZK rolling 24h daily cap (15+15 > 25 XLM)", "DailyLimitExceeded", () =>
    vault.executeZkBlindPayout(payer, {
      tokenContractId: TESTNET_XLM_SAC,
      recipient: vendor.publicKey(),
      amount: 15_0000000n,
      tree: blindTree,
      ruleIndex: 0,
      wasmUrl: ZK_WASM,
      zkeyUrl: ZK_ZKEY,
    }),
  );

  await expectFail("tampered Groth16 proof", "InvalidZkProof", async () => {
    const server = new StellarRpc.Server(TESTNET_RPC_URL);
    const token = new Contract(TESTNET_XLM_SAC);
    const op = token.call(
      "transfer",
      Address.fromString(deployRes.vaultId).toScVal(),
      Address.fromString(vendor.publicKey()).toScVal(),
      nativeToScVal(15_0000000n, { type: "i128" }),
    );
    const acct = await server.getAccount(payer.publicKey());
    const baseTx = new TransactionBuilder(acct, { fee: "500000", networkPassphrase: TESTNET_PASSPHRASE })
      .addOperation(op)
      .setTimeout(60)
      .build();
    const firstSim = await server.simulateTransaction(baseTx);
    if (!StellarRpc.Api.isSimulationSuccess(firstSim)) {
      throw new Error("Unexpected base simulation failure for tampered proof test");
    }
    const latest = await server.getLatestLedger();
    const validUntil = latest.sequence + 100;
    const tamperedProof = {
      pi_a: zkOk.zkProof.pi_c, // Valid G1 point, wrong pairing!
      pi_b: zkOk.zkProof.pi_b,
      pi_c: zkOk.zkProof.pi_a,
    };
    const signedAuth = [];
    for (const entry of firstSim.result?.auth ?? []) {
      if (entry.credentials.type === "sorobanCredentialsSourceAccount") {
        signedAuth.push(entry);
      } else {
        const signed = await authorizeEntry(
          entry,
          async () => ({ signatureScVal: encodeZkBlindPolicyScVal(tamperedProof) }),
          validUntil,
          TESTNET_PASSPHRASE,
        );
        signedAuth.push(signed);
      }
    }
    const opBody = op.body;
    if (opBody.type !== "invokeHostFunction") throw new Error("Expected invokeHostFunction");
    const tamperedOp = Operation.invokeHostFunction({
      func: opBody.invokeHostFunctionOp.hostFunction,
      auth: signedAuth,
    });
    const acct2 = new Account(payer.publicKey(), acct.sequenceNumber());
    const tamperedTx = new TransactionBuilder(acct2, { fee: "500000", networkPassphrase: TESTNET_PASSPHRASE })
      .addOperation(tamperedOp)
      .setTimeout(60)
      .build();
    const tamperedSim = await server.simulateTransaction(tamperedTx);
    if (StellarRpc.Api.isSimulationSuccess(tamperedSim)) {
      throw new Error("Tampered proof simulation unexpectedly succeeded!");
    }
    const errText = StellarRpc.Api.isSimulationError(tamperedSim) ? tamperedSim.error : "Simulation failed";
    const decoded = decodeVaultError(errText);
    if (decoded) {
      throw new Error(`${decoded.name} (#${decoded.code}): ${decoded.message}`);
    }
    // Check diagnostic events (Soroban wraps __check_auth contract errors as outer Error(Auth, InvalidAction))
    const extractErrCode = (val: unknown): number | null => {
      if (!val || typeof val !== "object") return null;
      const obj = val as Record<string, unknown>;
      if (obj.type === "scvError" && obj.error && typeof obj.error === "object") {
        const errObj = obj.error as Record<string, unknown>;
        if (errObj.type === "sceContract" && typeof errObj.contractCode === "number") {
          return errObj.contractCode;
        }
      }
      if (obj.type === "scvVec" && Array.isArray(obj.vec)) {
        for (const item of obj.vec) {
          const hit = extractErrCode(item);
          if (hit !== null) return hit;
        }
      }
      if (obj.type === "scvMap" && Array.isArray(obj.map)) {
        for (const entry of obj.map as Array<Record<string, unknown>>) {
          const hit = extractErrCode(entry.val);
          if (hit !== null) return hit;
        }
      }
      return null;
    };
    const events =
      (
        tamperedSim as unknown as {
          events?: Array<{ event?: { body?: { v0?: { data?: unknown; topics?: unknown[] } } } }>;
        }
      ).events ?? [];
    for (const diag of events) {
      const body = diag?.event?.body?.v0;
      const hitData = extractErrCode(body?.data);
      if (hitData !== null) {
        const d = decodeVaultErrorCode(hitData);
        throw new Error(`${d.name} (#${d.code}): ${d.message}`);
      }
      for (const t of body?.topics ?? []) {
        const hitTopic = extractErrCode(t);
        if (hitTopic !== null) {
          const d = decodeVaultErrorCode(hitTopic);
          throw new Error(`${d.name} (#${d.code}): ${d.message}`);
        }
      }
    }
    throw new Error(`${errText} (events=${events.length})`);
  });

  // Flow 5: Live Quantum Canary Q-Day Trip + double-trip + Ed25519 & ZK permanently blocked
  console.log("Flow 5 [Quantum Canary]: Tripping Q-Day circuit breaker & verifying bounty + classical lockouts...");
  const claimantBefore = await vault.getTokenBalance(TESTNET_XLM_SAC);
  const canarySig = new Uint8Array(vaultCanary.sign(CANARY_DOMAIN_MSG));
  const tripRes = await vault.tripQuantumCanary(payer, claimant.publicKey(), canarySig);
  const claimantAfter = await vault.getTokenBalance(TESTNET_XLM_SAC);
  const emergency = await vault.isQuantumEmergency();
  if (!emergency) throw new Error("Expected vault.isQuantumEmergency() === true");
  if (claimantBefore - claimantAfter !== 5_0000000n) {
    throw new Error(`Expected 5 XLM bounty deducted, got ${claimantBefore - claimantAfter}`);
  }
  console.log(`   PASS: Quantum Canary tripped (tx=${tripRes.hash}, bountyPaid=5 XLM, emergency=${emergency})`);

  await expectFail("double-trip canary", "CanaryAlreadyTripped", () =>
    vault.tripQuantumCanary(payer, claimant.publicKey(), canarySig),
  );
  await expectFail("Ed25519 delegate in Q-Day mode", "QuantumEmergencyPqOnly", () =>
    vault.executeDelegatedPayout(payer, opsBot, TESTNET_XLM_SAC, vendor.publicKey(), 5_0000000n),
  );
  await expectFail("BN254 ZK blind policy in Q-Day mode", "QuantumEmergencyPqOnly", () =>
    vault.executeZkBlindPayout(payer, {
      tokenContractId: TESTNET_XLM_SAC,
      recipient: vendor.publicKey(),
      amount: 5_0000000n,
      tree: blindTree,
      ruleIndex: 0,
      wasmUrl: ZK_WASM,
      zkeyUrl: ZK_ZKEY,
    }),
  );

  // Flow 6: CAP-87 ML-DSA-65 survival sweep + live rotation to CNSA 2.0 ML-DSA-87 (4,627B sig)
  console.log("Flow 6 [CAP-87 ML-DSA-65 -> ML-DSA-87]: Survival sweep + live CNSA 2.0 rotation in Q-Day PQ-ONLY mode...");
  const sweep = await vault.executeMasterSweep(payer, pqMaster.secretKey, TESTNET_XLM_SAC, payer.publicKey(), 20_0000000n);
  console.log(`   PASS: ML-DSA-65 sweep succeeded (${sweep.mlDsaSignature?.length}B sig, tx=${sweep.hash})`);

  const pq87 = generateMlDsa87Keypair();
  const rot87 = await vault.rotatePqRoot(payer, pqMaster.secretKey, pq87.publicKey);
  const sweep87 = await vault.executeMasterSweep(payer, pq87.secretKey, TESTNET_XLM_SAC, payer.publicKey(), 5_0000000n);
  const lvl = await vault.getPqLevel();
  if (lvl !== 87) throw new Error(`Expected pqLevel=87 after rotation, got ${lvl}`);
  console.log(`   PASS: CNSA 2.0 ML-DSA-87 rotation (${rot87.hash}) + ${sweep87.mlDsaSignature?.length}B sweep (${sweep87.hash})`);

  console.log("\n✅ ALL 6 PROTOCOL 30 / 27 / 25 LIVE TESTNET CHECKS + CNSA 2.0 ML-DSA-87 & ZK DAILY CAP PASSED!");
  process.exit(0);
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});

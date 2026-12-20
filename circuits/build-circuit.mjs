import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPoseidon } from "circomlibjs";
import * as snarkjs from "snarkjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CIRCUIT_PATH = path.join(__dirname, "blind_policy.circom");
const BUILD_DIR = path.join(__dirname, "build");
const PUBLIC_ZK_DIR = path.join(ROOT, "apps", "web", "public", "zk");
const VECTOR_PATH = path.join(__dirname, "zk_test_vector.json");

const TREE_DEPTH = 4;
const DETERMINISTIC_ENTROPY = "bellvault-p30-groth16-ptau-v1-deterministic-seed";
const DETERMINISTIC_BEACON = "0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20";
const ZKEY_BEACON = "2122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f40";

const BN254_FR_ORDER = BigInt(
  "0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001"
);

function fieldToBeHex32(value) {
  const n = BigInt(value);
  if (n < 0n) {
    throw new Error(`Negative field element: ${n}`);
  }
  return n.toString(16).padStart(64, "0");
}

function bytesToBigIntBe(bytes) {
  return BigInt("0x" + Buffer.from(bytes).toString("hex"));
}

/**
 * Deterministic cross-platform Address-to-Field hash:
 * SHA-256(utf8_bytes_of_strkey) with top byte zeroed -> 248-bit big-endian integer < r.
 */
function addrToBn254Field(strkey) {
  const digest = createHash("sha256").update(strkey, "utf8").digest();
  const masked = Uint8Array.from(digest);
  masked[0] = 0;
  const value = bytesToBigIntBe(masked);
  if (value >= BN254_FR_ORDER) {
    throw new Error("addrToBn254Field exceeded BN254 scalar field order");
  }
  return value;
}

/**
 * Deterministic Payload-to-Field hash:
 * 32-byte signature_payload with top byte zeroed -> 248-bit big-endian integer < r.
 */
function payloadToBn254Field(payload32) {
  if (payload32.length !== 32) {
    throw new Error(`Expected 32-byte payload, got ${payload32.length}`);
  }
  const masked = Uint8Array.from(payload32);
  masked[0] = 0;
  const value = bytesToBigIntBe(masked);
  if (value >= BN254_FR_ORDER) {
    throw new Error("payloadToBn254Field exceeded BN254 scalar field order");
  }
  return value;
}

/**
 * Soroban / Ethereum EIP-197 G1 encoding (64 bytes = 128 hex chars):
 *   be_bytes(X) || be_bytes(Y)
 */
function encodeG1Eip197Hex(pt) {
  const xHex = fieldToBeHex32(pt[0]);
  const yHex = fieldToBeHex32(pt[1]);
  return xHex + yHex;
}

/**
 * Soroban / Ethereum EIP-197 G2 encoding (128 bytes = 256 hex chars):
 *   be_bytes(X.c1) || be_bytes(X.c0) || be_bytes(Y.c1) || be_bytes(Y.c0)
 * Note: snarkjs outputs Fp2 as [c0, c1], so we swap to [c1, c0].
 */
function encodeG2Eip197Hex(pt) {
  const [xC0, xC1] = pt[0];
  const [yC0, yC1] = pt[1];
  return (
    fieldToBeHex32(xC1) +
    fieldToBeHex32(xC0) +
    fieldToBeHex32(yC1) +
    fieldToBeHex32(yC0)
  );
}

function getCircom2Bin() {
  const localBin = path.join(ROOT, "node_modules", ".bin", "circom2");
  if (existsSync(localBin)) {
    return localBin;
  }
  return "circom2";
}

function buildDepth4MerkleProof(poseidon, leafBigInt, leafIndex = 0) {
  const F = poseidon.F;
  const hash2 = (a, b) => F.toObject(poseidon([a, b]));

  // Start with a deterministic zero leaf for unused slots so tree is reproducible
  const zeroLeaf = 0n;
  const leaves = Array.from({ length: 1 << TREE_DEPTH }, (_, idx) =>
    idx === leafIndex ? leafBigInt : zeroLeaf
  );

  const layers = [leaves];
  let current = leaves;
  for (let level = 0; level < TREE_DEPTH; level++) {
    const next = [];
    for (let i = 0; i < current.length; i += 2) {
      next.push(hash2(current[i], current[i + 1]));
    }
    layers.push(next);
    current = next;
  }

  const pathElements = [];
  const pathIndices = [];
  let idx = leafIndex;
  for (let level = 0; level < TREE_DEPTH; level++) {
    const isRight = idx % 2;
    const siblingIdx = isRight ? idx - 1 : idx + 1;
    pathElements.push(layers[level][siblingIdx]);
    pathIndices.push(isRight);
    idx = Math.floor(idx / 2);
  }

  return {
    root: layers[TREE_DEPTH][0],
    pathElements,
    pathIndices,
  };
}

function formatBytes(n) {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${n} B`;
}

async function main() {
  const silentLogger = {
    info: () => {},
    warn: () => {},
    error: (...args) => console.error(...args),
    debug: () => {},
  };

  // Clean previous temp build dir and recreate dirs
  rmSync(BUILD_DIR, { recursive: true, force: true });
  mkdirSync(BUILD_DIR, { recursive: true });
  mkdirSync(PUBLIC_ZK_DIR, { recursive: true });

  // 1. Compile circuit with local circom2
  const circom2Bin = getCircom2Bin();
  console.log(`[1/6] Compiling ${path.relative(ROOT, CIRCUIT_PATH)} with ${circom2Bin}...`);
  const compileOut = execFileSync(
    circom2Bin,
    [CIRCUIT_PATH, "--r1cs", "--wasm", "-l", path.join(ROOT, "node_modules"), "-o", BUILD_DIR],
    { cwd: ROOT, encoding: "utf8" }
  );
  if (compileOut.trim()) {
    console.log(compileOut.trim());
  }

  const r1csPath = path.join(BUILD_DIR, "blind_policy.r1cs");
  const wasmSrcPath = path.join(BUILD_DIR, "blind_policy_js", "blind_policy.wasm");

  if (!existsSync(r1csPath) || !existsSync(wasmSrcPath)) {
    throw new Error("Expected circom2 outputs (r1cs/wasm) were not generated.");
  }

  // Inspect R1CS info to determine power of tau size
  const r1csInfo = await snarkjs.r1cs.info(r1csPath, silentLogger);
  const constraints = r1csInfo.nConstraints;
  const pubInputs = r1csInfo.nPubInputs;
  console.log(
    `      R1CS stats: constraints=${constraints}, wires=${r1csInfo.nVars}, publicInputs=${pubInputs}, privateInputs=${r1csInfo.nPrvInputs}, outputs=${r1csInfo.nOutputs}`
  );
  if (pubInputs !== 5) {
    throw new Error(`Expected exactly 5 public inputs, got ${pubInputs}`);
  }

  const power = constraints < 4096 ? 12 : constraints < 8192 ? 13 : 14;
  console.log(`[2/6] Running deterministic Groth16 setup (BN254, ptau power=${power}, maxConstraints=${1 << power})...`);

  const ptau0 = path.join(BUILD_DIR, "pot_0000.ptau");
  const ptau1 = path.join(BUILD_DIR, "pot_0001.ptau");
  const ptauBeacon = path.join(BUILD_DIR, "pot_beacon.ptau");
  const ptauFinal = path.join(BUILD_DIR, "pot_final.ptau");
  const zkey0 = path.join(BUILD_DIR, "blind_policy_0000.zkey");
  const zkeyFinal = path.join(BUILD_DIR, "blind_policy_final.zkey");
  const vkPath = path.join(BUILD_DIR, "verification_key.json");

  const curve = await snarkjs.curves.getCurveFromName("bn128");
  try {
    await snarkjs.powersOfTau.newAccumulator(curve, power, ptau0, silentLogger);
    await snarkjs.powersOfTau.contribute(
      ptau0,
      ptau1,
      "BellVault P30 Deterministic Contribution",
      DETERMINISTIC_ENTROPY,
      silentLogger
    );
    await snarkjs.powersOfTau.beacon(
      ptau1,
      ptauBeacon,
      "BellVault P30 Final Beacon",
      DETERMINISTIC_BEACON,
      10,
      silentLogger
    );
    await snarkjs.powersOfTau.preparePhase2(ptauBeacon, ptauFinal, silentLogger);

    await snarkjs.zKey.newZKey(r1csPath, ptauFinal, zkey0, silentLogger);
    await snarkjs.zKey.beacon(
      zkey0,
      zkeyFinal,
      "BellVault P30 ZKey Beacon",
      ZKEY_BEACON,
      10,
      silentLogger
    );

    const vKey = await snarkjs.zKey.exportVerificationKey(zkeyFinal, silentLogger);
    writeFileSync(vkPath, JSON.stringify(vKey, null, 2) + "\n");

    if (!Array.isArray(vKey.IC) || vKey.IC.length !== 6) {
      throw new Error(`Expected VK IC length 6, got ${vKey.IC?.length}`);
    }

    // 3. Copy runtime artifacts into apps/web/public/zk/
    console.log(`[3/6] Copying artifacts to ${path.relative(ROOT, PUBLIC_ZK_DIR)}/...`);
    const pubWasm = path.join(PUBLIC_ZK_DIR, "blind_policy.wasm");
    const pubZkey = path.join(PUBLIC_ZK_DIR, "blind_policy_final.zkey");
    const pubVk = path.join(PUBLIC_ZK_DIR, "verification_key.json");
    cpSync(wasmSrcPath, pubWasm);
    cpSync(zkeyFinal, pubZkey);
    cpSync(vkPath, pubVk);

    // 4. Generate real sample proof
    console.log("[4/6] Generating sample Groth16 proof with circomlibjs Poseidon...");
    const poseidon = await buildPoseidon("bn128");
    const F = poseidon.F;

    const recipientStrKey = "GABSGZFQHTPQSYHFMG4TFRK34T6IK5JUV4IUOKAIXJWOWXS6KQOD2O7W";
    const tokenStrKey = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
    const secretPerTxCap = 500000000n;
    const amount = 150000000n;
    const payload32 = new Uint8Array(32).fill(0x42);
    const secretSalt = 1234567890123456789n;

    const recipientField = addrToBn254Field(recipientStrKey);
    const tokenField = addrToBn254Field(tokenStrKey);
    const payloadField = payloadToBn254Field(payload32);

    const leaf = F.toObject(
      poseidon([recipientField, tokenField, secretPerTxCap, secretSalt])
    );
    const merkle = buildDepth4MerkleProof(poseidon, leaf, 0);

    const validInput = {
      policyRoot: merkle.root.toString(),
      recipientField: recipientField.toString(),
      tokenField: tokenField.toString(),
      amount: amount.toString(),
      payloadField: payloadField.toString(),
      secretPerTxCap: secretPerTxCap.toString(),
      secretSalt: secretSalt.toString(),
      pathElements: merkle.pathElements.map((x) => x.toString()),
      pathIndices: merkle.pathIndices,
    };

    const t0 = performance.now();
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(
      validInput,
      pubWasm,
      pubZkey
    );
    const proveMs = Math.round(performance.now() - t0);

    // Confirm exact public signal order
    const expectedSignals = [
      merkle.root.toString(),
      recipientField.toString(),
      tokenField.toString(),
      amount.toString(),
      payloadField.toString(),
    ];
    if (
      publicSignals.length !== 5 ||
      publicSignals.some((s, i) => s !== expectedSignals[i])
    ) {
      throw new Error(
        `Public signal mismatch! Got ${JSON.stringify(publicSignals)}, expected ${JSON.stringify(expectedSignals)}`
      );
    }

    // 5. Verify valid proof, verify payload tamper rejection, and verify over-cap witness failure
    console.log(`[5/6] Verifying proof soundness (proving time: ${proveMs} ms)...`);
    const validVerified = await snarkjs.groth16.verify(vKey, publicSignals, proof);
    if (!validVerified) {
      throw new Error("Valid Groth16 proof failed verification!");
    }

    // Ensure payloadField is genuinely constrained (not optimized away into identity IC[5])
    const tamperedSignals = [...publicSignals];
    tamperedSignals[4] = (payloadField + 1n).toString();
    const tamperedVerified = await snarkjs.groth16.verify(vKey, tamperedSignals, proof);
    if (tamperedVerified) {
      throw new Error("SECURITY FAILURE: tampered payloadField verified true!");
    }

    // Ensure IC[5] is not the point at infinity (0, 1) or (0, 0)
    const ic5Hex = encodeG1Eip197Hex(vKey.IC[5]);
    if (ic5Hex === "0".repeat(128) || (BigInt(vKey.IC[5][0]) === 0n && BigInt(vKey.IC[5][1]) === 1n)) {
      throw new Error("SECURITY FAILURE: VK IC[5] (payloadField) is trivial!");
    }

    // Over-cap witness test (amount = 600000000 > 500000000)
    const overCapInput = {
      ...validInput,
      amount: "600000000",
    };
    let overCapFailed = false;
    try {
      await snarkjs.groth16.fullProve(overCapInput, pubWasm, pubZkey);
    } catch {
      overCapFailed = true;
    }
    if (!overCapFailed) {
      throw new Error("SECURITY FAILURE: over-cap witness unexpectedly succeeded!");
    }

    // Zero-amount witness test (amount = 0)
    const zeroAmountInput = {
      ...validInput,
      amount: "0",
    };
    let zeroAmountFailed = false;
    try {
      await snarkjs.groth16.fullProve(zeroAmountInput, pubWasm, pubZkey);
    } catch {
      zeroAmountFailed = true;
    }
    if (!zeroAmountFailed) {
      throw new Error("SECURITY FAILURE: zero-amount witness unexpectedly succeeded!");
    }

    // 6. Serialize EIP-197 test vector
    console.log(`[6/6] Writing EIP-197 test vector to ${path.relative(ROOT, VECTOR_PATH)}...`);
    const vkSerialized = {
      alpha_g1: encodeG1Eip197Hex(vKey.vk_alpha_1),
      beta_g2: encodeG2Eip197Hex(vKey.vk_beta_2),
      gamma_g2: encodeG2Eip197Hex(vKey.vk_gamma_2),
      delta_g2: encodeG2Eip197Hex(vKey.vk_delta_2),
      ic: vKey.IC.map(encodeG1Eip197Hex),
    };
    const proofSerialized = {
      pi_a: encodeG1Eip197Hex(proof.pi_a),
      pi_b: encodeG2Eip197Hex(proof.pi_b),
      pi_c: encodeG1Eip197Hex(proof.pi_c),
    };

    // Sanity-check exact byte lengths (hex chars = 2 * bytes)
    const lengthChecks = [
      ["vk.alpha_g1", vkSerialized.alpha_g1, 128],
      ["vk.beta_g2", vkSerialized.beta_g2, 256],
      ["vk.gamma_g2", vkSerialized.gamma_g2, 256],
      ["vk.delta_g2", vkSerialized.delta_g2, 256],
      ["proof.pi_a", proofSerialized.pi_a, 128],
      ["proof.pi_b", proofSerialized.pi_b, 256],
      ["proof.pi_c", proofSerialized.pi_c, 128],
      ...vkSerialized.ic.map((hex, i) => [`vk.ic[${i}]`, hex, 128]),
    ];
    for (const [label, hex, expected] of lengthChecks) {
      if (hex.length !== expected) {
        throw new Error(`Invalid EIP-197 hex length for ${label}: ${hex.length} !== ${expected}`);
      }
    }

    const testVector = {
      recipientStrKey,
      tokenStrKey,
      recipientFieldHex: fieldToBeHex32(recipientField),
      tokenFieldHex: fieldToBeHex32(tokenField),
      policyRootHex: fieldToBeHex32(merkle.root),
      amount: amount.toString(),
      payload32Hex: Buffer.from(payload32).toString("hex"),
      payloadFieldHex: fieldToBeHex32(payloadField),
      publicSignals,
      publicSignalsHex: publicSignals.map(fieldToBeHex32),
      vk: vkSerialized,
      proof: proofSerialized,
      meta: {
        constraints,
        powerOfTau: power,
        provingTimeMs: proveMs,
        treeDepth: TREE_DEPTH,
        secretPerTxCap: secretPerTxCap.toString(),
        secretSalt: secretSalt.toString(),
        leafIndex: 0,
      },
    };
    writeFileSync(VECTOR_PATH, JSON.stringify(testVector, null, 2) + "\n");

    const wasmSize = statSync(pubWasm).size;
    const zkeySize = statSync(pubZkey).size;
    const vkSize = statSync(pubVk).size;
    console.log(
      `Done! wasm=${formatBytes(wasmSize)}, zkey=${formatBytes(zkeySize)}, vk=${formatBytes(vkSize)}, prove=${proveMs}ms, constraints=${constraints}, ptau=2^${power}`
    );
    console.log(
      "Verified: valid proof=true, tampered payload=false, over-cap witness rejected, zero-amount witness rejected."
    );
  } finally {
    await curve.terminate();
    rmSync(BUILD_DIR, { recursive: true, force: true });
  }
}

main()
  .then(() => {
    globalThis.curve_bn128?.terminate?.();
    process.exit(0);
  })
  .catch((err) => {
    console.error("build:zk failed:", err);
    globalThis.curve_bn128?.terminate?.();
    process.exit(1);
  });

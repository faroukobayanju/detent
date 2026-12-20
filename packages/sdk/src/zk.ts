import { StrKey, authorizeEntry, hash, xdr } from "@stellar/stellar-sdk";
import { encodeZkBlindPolicyScVal, fromHex } from "./crypto.js";

const TREE_DEPTH = 4 as const;
const MAX_RULES = 1 << TREE_DEPTH; // 16
const MAX_U256 = (1n << 256n) - 1n;
const BN254_FR_ORDER = BigInt(
  "0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001",
);
const UTF8_ENCODER = new TextEncoder();

export interface SnarkjsVk {
  vk_alpha_1: string[];
  vk_beta_2: string[][];
  vk_gamma_2: string[][];
  vk_delta_2: string[][];
  IC: string[][];
}

export interface SnarkjsProof {
  pi_a: string[];
  pi_b: string[][];
  pi_c: string[];
}

export interface BlindPolicyRule {
  recipient: string;
  token: string;
  secretPerTxCap: bigint;
  secretSalt: bigint;
}

export interface BlindPolicyMerkleProof {
  recipient: string;
  token: string;
  secretPerTxCap: bigint;
  secretSalt: bigint;
  recipientField: bigint;
  tokenField: bigint;
  pathElements: bigint[];
  pathIndices: number[];
}

export interface BlindPolicyTree {
  depth: 4;
  policyRoot: bigint;
  policyRootBytes32: Uint8Array;
  leaves: bigint[];
  rules: BlindPolicyRule[];
  getProofForRule(index: number): BlindPolicyMerkleProof;
  findRule(recipient: string, token: string): BlindPolicyMerkleProof | null;
}

export interface SerializedGroth16Vk {
  alpha_g1: Uint8Array;
  beta_g2: Uint8Array;
  gamma_g2: Uint8Array;
  delta_g2: Uint8Array;
  ic: Uint8Array[];
}

export interface SerializedGroth16Proof {
  pi_a: Uint8Array;
  pi_b: Uint8Array;
  pi_c: Uint8Array;
}

function bytesToBigIntBe(bytes: Uint8Array): bigint {
  let result = 0n;
  for (const b of bytes) {
    result = (result << 8n) | BigInt(b);
  }
  return result;
}

/**
 * Extracts the underlying base `C...` or `G...` address from CAP-84 `W...` or classic `M...` muxed addresses.
 */
function normalizeBaseAddress(strKey: string): string {
  if (StrKey.isValidMuxedContract(strKey)) {
    const raw = StrKey.decodeMuxedContract(strKey);
    return StrKey.encodeContract(raw.subarray(0, 32));
  }
  if (StrKey.isValidMed25519PublicKey(strKey)) {
    const raw = StrKey.decodeMed25519PublicKey(strKey);
    return StrKey.encodeEd25519PublicKey(raw.subarray(0, 32));
  }
  return strKey;
}

/**
 * Encodes a non-negative `bigint` as a 32-byte big-endian `Uint8Array`.
 */
export function bigintToBe32(value: bigint): Uint8Array {
  if (value < 0n || value > MAX_U256) {
    throw new RangeError(`Expected uint256 value, got ${value}`);
  }
  return fromHex(value.toString(16).padStart(64, "0"));
}

/**
 * Cross-platform deterministic Address-to-BN254 scalar field hash:
 * SHA-256(utf8(baseStrKey)) with byte [0] zeroed -> 248-bit big-endian bigint (< r).
 * Uses `@stellar/stellar-sdk` pure-JS `hash()` so it works identically in Node.js and browsers.
 */
export function addressToBn254Field(strKey: string): bigint {
  const baseAddr = normalizeBaseAddress(strKey);
  const digest = new Uint8Array(hash(UTF8_ENCODER.encode(baseAddr)));
  digest[0] = 0;
  const value = bytesToBigIntBe(digest);
  if (value >= BN254_FR_ORDER) {
    throw new RangeError("addressToBn254Field exceeded BN254 scalar field order");
  }
  return value;
}

/**
 * Cross-platform deterministic Payload-to-BN254 scalar field encoding:
 * Copies 32-byte payload, zeroes byte [0] -> 248-bit big-endian bigint (< r).
 */
export function payloadToBn254Field(payload32: Uint8Array): bigint {
  if (payload32.length !== 32) {
    throw new RangeError(`Expected 32-byte payload, got ${payload32.length}`);
  }
  const masked = new Uint8Array(payload32);
  masked[0] = 0;
  const value = bytesToBigIntBe(masked);
  if (value >= BN254_FR_ORDER) {
    throw new RangeError("payloadToBn254Field exceeded BN254 scalar field order");
  }
  return value;
}

/**
 * EIP-197 / Soroban BN254 G1 encoding (64 bytes): `be_bytes(X) || be_bytes(Y)`.
 */
function encodeG1Eip197(point: string[]): Uint8Array {
  if (!Array.isArray(point) || point.length < 2) {
    throw new RangeError("Invalid BN254 G1 point");
  }
  const out = new Uint8Array(64);
  out.set(bigintToBe32(BigInt(point[0])), 0);
  out.set(bigintToBe32(BigInt(point[1])), 32);
  return out;
}

/**
 * EIP-197 / Soroban BN254 G2 encoding (128 bytes):
 * `be_bytes(X.c1) || be_bytes(X.c0) || be_bytes(Y.c1) || be_bytes(Y.c0)`.
 * Swaps snarkjs `[c0, c1]` Fp2 ordering to `[c1, c0]`.
 */
function encodeG2Eip197(point: string[][]): Uint8Array {
  if (
    !Array.isArray(point) ||
    point.length < 2 ||
    !Array.isArray(point[0]) ||
    point[0].length < 2 ||
    !Array.isArray(point[1]) ||
    point[1].length < 2
  ) {
    throw new RangeError("Invalid BN254 G2 point");
  }
  const [xC0, xC1] = point[0];
  const [yC0, yC1] = point[1];
  const out = new Uint8Array(128);
  out.set(bigintToBe32(BigInt(xC1)), 0);
  out.set(bigintToBe32(BigInt(xC0)), 32);
  out.set(bigintToBe32(BigInt(yC1)), 64);
  out.set(bigintToBe32(BigInt(yC0)), 96);
  return out;
}

/**
 * Serializes a snarkjs Groth16 verification key JSON into exact Soroban EIP-197 byte buffers.
 */
export function serializeGroth16Vk(vkJson: SnarkjsVk): SerializedGroth16Vk {
  if (!Array.isArray(vkJson.IC) || vkJson.IC.length !== 6) {
    throw new RangeError(`Expected Groth16 VK with IC.length === 6, got ${vkJson.IC?.length}`);
  }
  return {
    alpha_g1: encodeG1Eip197(vkJson.vk_alpha_1),
    beta_g2: encodeG2Eip197(vkJson.vk_beta_2),
    gamma_g2: encodeG2Eip197(vkJson.vk_gamma_2),
    delta_g2: encodeG2Eip197(vkJson.vk_delta_2),
    ic: vkJson.IC.map(encodeG1Eip197),
  };
}

/**
 * Serializes a snarkjs Groth16 proof JSON into exact Soroban EIP-197 byte buffers.
 */
export function serializeGroth16Proof(proofJson: SnarkjsProof): SerializedGroth16Proof {
  return {
    pi_a: encodeG1Eip197(proofJson.pi_a),
    pi_b: encodeG2Eip197(proofJson.pi_b),
    pi_c: encodeG1Eip197(proofJson.pi_c),
  };
}

/**
 * Builds a depth-4 Poseidon Merkle tree over 1..16 blind-policy payout rules using BN254.
 * Dynamically imports `circomlibjs` and explicitly passes `"bn128"` to `buildPoseidon`.
 */
export async function buildBlindPolicyTree(rules: BlindPolicyRule[]): Promise<BlindPolicyTree> {
  if (rules.length < 1 || rules.length > MAX_RULES) {
    throw new RangeError(`BlindPolicyTree requires 1..${MAX_RULES} rules, got ${rules.length}`);
  }

  const { buildPoseidon } = await import("circomlibjs");
  const poseidon = await buildPoseidon("bn128");
  const F = poseidon.F;
  const hash2 = (a: bigint, b: bigint): bigint => F.toObject(poseidon([a, b]));

  const normalizedRules = rules.map((r) => ({ ...r }));
  const recipientFields: bigint[] = [];
  const tokenFields: bigint[] = [];
  const leaves: bigint[] = [];

  for (let i = 0; i < MAX_RULES; i++) {
    if (i < normalizedRules.length) {
      const rule = normalizedRules[i];
      const recipientField = addressToBn254Field(rule.recipient);
      const tokenField = addressToBn254Field(rule.token);
      recipientFields.push(recipientField);
      tokenFields.push(tokenField);
      leaves.push(F.toObject(poseidon([recipientField, tokenField, rule.secretPerTxCap, rule.secretSalt])));
    } else {
      leaves.push(0n);
    }
  }

  const layers: bigint[][] = [leaves];
  let current = leaves;
  for (let level = 0; level < TREE_DEPTH; level++) {
    const next: bigint[] = [];
    for (let i = 0; i < current.length; i += 2) {
      next.push(hash2(current[i], current[i + 1]));
    }
    layers.push(next);
    current = next;
  }

  const policyRoot = layers[TREE_DEPTH][0];
  const policyRootBytes32 = bigintToBe32(policyRoot);

  const getProofForRule = (index: number): BlindPolicyMerkleProof => {
    if (!Number.isInteger(index) || index < 0 || index >= normalizedRules.length) {
      throw new RangeError(`Rule index out of bounds (0..${normalizedRules.length - 1}): ${index}`);
    }
    const rule = normalizedRules[index];
    const pathElements: bigint[] = [];
    const pathIndices: number[] = [];
    let idx = index;
    for (let level = 0; level < TREE_DEPTH; level++) {
      const isRight = idx % 2;
      const siblingIdx = isRight ? idx - 1 : idx + 1;
      pathElements.push(layers[level][siblingIdx]);
      pathIndices.push(isRight);
      idx = Math.floor(idx / 2);
    }
    return {
      recipient: rule.recipient,
      token: rule.token,
      secretPerTxCap: rule.secretPerTxCap,
      secretSalt: rule.secretSalt,
      recipientField: recipientFields[index],
      tokenField: tokenFields[index],
      pathElements,
      pathIndices,
    };
  };

  const findRule = (recipient: string, token: string): BlindPolicyMerkleProof | null => {
    const targetRecipientField = addressToBn254Field(recipient);
    const targetTokenField = addressToBn254Field(token);
    for (let i = 0; i < normalizedRules.length; i++) {
      if (recipientFields[i] === targetRecipientField && tokenFields[i] === targetTokenField) {
        return getProofForRule(i);
      }
    }
    return null;
  };

  return {
    depth: TREE_DEPTH,
    policyRoot,
    policyRootBytes32,
    leaves,
    rules: normalizedRules,
    getProofForRule,
    findRule,
  };
}

/**
 * Generates a BN254 Groth16 blind-policy proof via `snarkjs.groth16.fullProve` (lazy dynamic import).
 */
export async function proveBlindPolicyPayout(params: {
  tree: BlindPolicyTree;
  ruleIndex: number;
  amount: bigint;
  payload32: Uint8Array;
  wasmUrl: string;
  zkeyUrl: string;
}): Promise<{ proof: SerializedGroth16Proof; publicSignals: string[]; proveTimeMs: number }> {
  const merkle = params.tree.getProofForRule(params.ruleIndex);
  const payloadField = payloadToBn254Field(params.payload32);

  const circuitInput = {
    policyRoot: params.tree.policyRoot.toString(),
    recipientField: merkle.recipientField.toString(),
    tokenField: merkle.tokenField.toString(),
    amount: params.amount.toString(),
    payloadField: payloadField.toString(),
    secretPerTxCap: merkle.secretPerTxCap.toString(),
    secretSalt: merkle.secretSalt.toString(),
    pathElements: merkle.pathElements.map((x) => x.toString()),
    pathIndices: merkle.pathIndices,
  };

  const snarkjs = await import("snarkjs");
  const t0 = performance.now();
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(
    circuitInput,
    params.wasmUrl,
    params.zkeyUrl,
  );
  const proveTimeMs = Math.round(performance.now() - t0);

  return {
    proof: serializeGroth16Proof(proof),
    publicSignals: publicSignals.map(String),
    proveTimeMs,
  };
}

/**
 * Signs a Soroban authorization entry with a BN254 Groth16 `ZkBlindPolicy` proof.
 */
export async function signVaultAuthEntryZkBlind(
  entry: xdr.SorobanAuthorizationEntry,
  validUntilLedgerSeq: number,
  networkPassphrase: string,
  proveParams: {
    tree: BlindPolicyTree;
    ruleIndex: number;
    amount: bigint;
    wasmUrl: string;
    zkeyUrl: string;
  },
): Promise<{
  entry: xdr.SorobanAuthorizationEntry;
  proof: SerializedGroth16Proof;
  payload: Uint8Array;
  proveTimeMs: number;
}> {
  let capturedPayload = new Uint8Array(0);
  let capturedProof: SerializedGroth16Proof | null = null;
  let capturedProveTimeMs = 0;

  const signed = await authorizeEntry(
    entry,
    async (_preimage, payload32) => {
      capturedPayload = new Uint8Array(payload32);
      const proved = await proveBlindPolicyPayout({
        ...proveParams,
        payload32: capturedPayload,
      });
      capturedProof = proved.proof;
      capturedProveTimeMs = proved.proveTimeMs;
      return { signatureScVal: encodeZkBlindPolicyScVal(proved.proof) };
    },
    validUntilLedgerSeq,
    networkPassphrase,
  );

  if (!capturedProof) {
    throw new Error("Authorization callback did not produce a ZK blind policy proof");
  }

  return {
    entry: signed,
    proof: capturedProof,
    payload: capturedPayload,
    proveTimeMs: capturedProveTimeMs,
  };
}

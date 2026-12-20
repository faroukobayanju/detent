import { ml_dsa65, ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import {
  Address,
  Keypair,
  StrKey,
  authorizeEntry,
  xdr,
} from "@stellar/stellar-sdk";

export const ML_DSA_65_PUBLIC_KEY_BYTES = 1952;
export const ML_DSA_65_SECRET_KEY_BYTES = 4032;
export const ML_DSA_65_SIGNATURE_BYTES = 3309;
export const ML_DSA_87_PUBLIC_KEY_BYTES = 2592;
export const ML_DSA_87_SECRET_KEY_BYTES = 4896;
export const ML_DSA_87_SIGNATURE_BYTES = 4627;
export const ML_DSA_CONTEXT = new TextEncoder().encode("bellvault-p30-v1");
export const CANARY_DOMAIN_MSG = new TextEncoder().encode("BELLVAULT-QDAY-CANARY-V1");
export const GLOBAL_CANARY_DOMAIN_MSG = new TextEncoder().encode("BELLVAULT-GLOBAL-QDAY-CANARY-V1");

export interface MlDsa65Keypair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export interface DecodedVaultError {
  code: number;
  name: string;
  message: string;
}

const VAULT_ERROR_CATALOG: Record<number, { name: string; message: string }> = {
  1: { name: "InvalidPqKeyLength", message: "ML-DSA public key must be 1,952 bytes (ML-DSA-65) or 2,592 bytes (CNSA 2.0 ML-DSA-87)." },
  2: { name: "InvalidPqSignatureLength", message: "ML-DSA signature must be 3,309 bytes (ML-DSA-65) or 4,627 bytes (CNSA 2.0 ML-DSA-87)." },
  3: { name: "VaultFrozen", message: "Vault is emergency-frozen; only the ML-DSA-65 master root can act." },
  4: { name: "DelegateNotFound", message: "Delegated signer is not registered on this vault." },
  5: { name: "DelegateRevoked", message: "Delegated signer has been revoked." },
  6: { name: "DelegateExpired", message: "Delegated signer policy has expired." },
  7: { name: "UnauthorizedContext", message: "Action is not permitted under this signer's policy." },
  8: { name: "TokenNotAllowed", message: "Token contract is not allowlisted for this delegate." },
  9: { name: "RecipientNotAllowed", message: "Recipient address is not on this delegate's allowlist." },
  10: { name: "InvalidAmount", message: "Transfer or limit amount must be strictly positive." },
  11: { name: "PerTxLimitExceeded", message: "Transaction transfer total exceeds delegate per-tx limit." },
  12: { name: "DailyLimitExceeded", message: "Transaction would exceed delegate rolling 24-hour cap." },
  13: { name: "InvalidDelegateKey", message: "Delegate Ed25519 public key does not match policy." },
  14: { name: "SelfCallRequiresMaster", message: "Vault administration requires ML-DSA-65 post-quantum master auth." },
  15: { name: "PocketNotFound", message: "Requested virtual pocket ID does not exist." },
  16: {
    name: "QuantumEmergencyPqOnly",
    message:
      "Q-Day Quantum Canary tripped! All classical keys (Ed25519 & BN254 ZK) are permanently disabled; only ML-DSA-65 survives.",
  },
  17: {
    name: "InvalidZkProof",
    message: "BN254 Groth16 zero-knowledge proof failed on-chain pairing verification.",
  },
  18: { name: "CanaryAlreadyTripped", message: "Quantum Canary has already been tripped." },
  19: { name: "CanaryNotConfigured", message: "Quantum Canary is not configured on this vault." },
  20: { name: "BlindPolicyNotConfigured", message: "ZK Blind Policy is not configured or disabled." },
};

export function generateMlDsa65Keypair(seed?: Uint8Array): MlDsa65Keypair {
  if (seed !== undefined && seed.length !== 32) {
    throw new RangeError(`ML-DSA-65 seed must be 32 bytes, got ${seed.length}`);
  }
  const { publicKey, secretKey } = ml_dsa65.keygen(seed);
  return {
    publicKey: new Uint8Array(publicKey),
    secretKey: new Uint8Array(secretKey),
  };
}

export function signMlDsa65Payload(
  payload32: Uint8Array,
  secretKey: Uint8Array,
  context: Uint8Array = ML_DSA_CONTEXT,
): Uint8Array {
  if (payload32.length !== 32) {
    throw new RangeError(`Expected 32-byte signature payload, got ${payload32.length}`);
  }
  if (secretKey.length !== ML_DSA_65_SECRET_KEY_BYTES) {
    throw new RangeError(`Expected ${ML_DSA_65_SECRET_KEY_BYTES}-byte ML-DSA-65 secret key, got ${secretKey.length}`);
  }
  if (context.length > 255) {
    throw new RangeError(`FIPS 204 context must be <= 255 bytes, got ${context.length}`);
  }
  return new Uint8Array(ml_dsa65.sign(payload32, secretKey, { context }));
}

export function verifyMlDsa65Payload(
  payload32: Uint8Array,
  signature: Uint8Array,
  publicKey: Uint8Array,
  context: Uint8Array = ML_DSA_CONTEXT,
): boolean {
  if (
    payload32.length !== 32 ||
    signature.length !== ML_DSA_65_SIGNATURE_BYTES ||
    publicKey.length !== ML_DSA_65_PUBLIC_KEY_BYTES ||
    context.length > 255
  ) {
    return false;
  }
  return ml_dsa65.verify(signature, payload32, publicKey, { context });
}

export function generateMlDsa87Keypair(seed?: Uint8Array): MlDsa65Keypair {
  if (seed !== undefined && seed.length !== 32) {
    throw new RangeError(`ML-DSA-87 seed must be 32 bytes, got ${seed.length}`);
  }
  const { publicKey, secretKey } = ml_dsa87.keygen(seed);
  return {
    publicKey: new Uint8Array(publicKey),
    secretKey: new Uint8Array(secretKey),
  };
}

export function signMlDsa87Payload(
  payload32: Uint8Array,
  secretKey: Uint8Array,
  context: Uint8Array = ML_DSA_CONTEXT,
): Uint8Array {
  if (payload32.length !== 32) {
    throw new RangeError(`Expected 32-byte signature payload, got ${payload32.length}`);
  }
  if (secretKey.length !== ML_DSA_87_SECRET_KEY_BYTES) {
    throw new RangeError(`Expected ${ML_DSA_87_SECRET_KEY_BYTES}-byte ML-DSA-87 secret key, got ${secretKey.length}`);
  }
  if (context.length > 255) {
    throw new RangeError(`FIPS 204 context must be <= 255 bytes, got ${context.length}`);
  }
  return new Uint8Array(ml_dsa87.sign(payload32, secretKey, { context }));
}

export function verifyMlDsa87Payload(
  payload32: Uint8Array,
  signature: Uint8Array,
  publicKey: Uint8Array,
  context: Uint8Array = ML_DSA_CONTEXT,
): boolean {
  if (
    payload32.length !== 32 ||
    signature.length !== ML_DSA_87_SIGNATURE_BYTES ||
    publicKey.length !== ML_DSA_87_PUBLIC_KEY_BYTES ||
    context.length > 255
  ) {
    return false;
  }
  return ml_dsa87.verify(signature, payload32, publicKey, { context });
}

/**
 * Encodes `VaultSignature::MasterMlDsa65(Bytes)` to Soroban XDR `ScVal`.
 */
export function encodeMasterMlDsa65ScVal(signature3309: Uint8Array): xdr.ScVal {
  if (signature3309.length !== ML_DSA_65_SIGNATURE_BYTES) {
    throw new RangeError(`Expected ${ML_DSA_65_SIGNATURE_BYTES}-byte ML-DSA-65 signature, got ${signature3309.length}`);
  }
  return xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("MasterMlDsa65"),
    xdr.ScVal.scvBytes(signature3309),
  ]);
}

/**
 * Encodes `VaultSignature::MasterMlDsa87(Bytes)` (CNSA 2.0) to Soroban XDR `ScVal`.
 */
export function encodeMasterMlDsa87ScVal(signature4627: Uint8Array): xdr.ScVal {
  if (signature4627.length !== ML_DSA_87_SIGNATURE_BYTES) {
    throw new RangeError(`Expected ${ML_DSA_87_SIGNATURE_BYTES}-byte ML-DSA-87 signature, got ${signature4627.length}`);
  }
  return xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("MasterMlDsa87"),
    xdr.ScVal.scvBytes(signature4627),
  ]);
}

/**
 * Encodes `VaultSignature::DelegateEd25519(DelegateEd25519Sig)` to Soroban XDR `ScVal`.
 * Map keys are in strict alphabetical order (`public_key`, `signature`, `signer`) matching Soroban struct encoding.
 */
export function encodeDelegateEd25519ScVal(
  delegateKeypair: Keypair,
  payload32: Uint8Array,
): xdr.ScVal {
  if (payload32.length !== 32) {
    throw new RangeError(`Expected 32-byte signature payload, got ${payload32.length}`);
  }
  const rawPk = StrKey.decodeEd25519PublicKey(delegateKeypair.publicKey());
  const rawSig = delegateKeypair.sign(payload32);

  const structMap = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("public_key"),
      val: xdr.ScVal.scvBytes(new Uint8Array(rawPk)),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("signature"),
      val: xdr.ScVal.scvBytes(new Uint8Array(rawSig)),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("signer"),
      val: Address.fromString(delegateKeypair.publicKey()).toScVal(),
    }),
  ]);

  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("DelegateEd25519"), structMap]);
}

/**
 * Encodes `VaultSignature::DelegateCap71(Address)` to Soroban XDR `ScVal`.
 */
export function encodeDelegateCap71ScVal(signerAddress: string): xdr.ScVal {
  return xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("DelegateCap71"),
    Address.fromString(signerAddress).toScVal(),
  ]);
}

/**
 * Encodes `VaultSignature::ZkBlindPolicy(ZkBlindProof)` to Soroban XDR `ScVal`.
 * Map keys are in strict alphabetical order (`pi_a`, `pi_b`, `pi_c`) matching Soroban struct encoding.
 */
export function encodeZkBlindPolicyScVal(proof: {
  pi_a: Uint8Array;
  pi_b: Uint8Array;
  pi_c: Uint8Array;
}): xdr.ScVal {
  if (proof.pi_a.length !== 64) {
    throw new RangeError(`Expected 64-byte BN254 G1 pi_a, got ${proof.pi_a.length}`);
  }
  if (proof.pi_b.length !== 128) {
    throw new RangeError(`Expected 128-byte BN254 G2 pi_b, got ${proof.pi_b.length}`);
  }
  if (proof.pi_c.length !== 64) {
    throw new RangeError(`Expected 64-byte BN254 G1 pi_c, got ${proof.pi_c.length}`);
  }

  const structMap = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("pi_a"),
      val: xdr.ScVal.scvBytes(proof.pi_a),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("pi_b"),
      val: xdr.ScVal.scvBytes(proof.pi_b),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("pi_c"),
      val: xdr.ScVal.scvBytes(proof.pi_c),
    }),
  ]);

  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("ZkBlindPolicy"), structMap]);
}

/**
 * Signs a Soroban authorization entry for a BellVault contract using its FIPS 204 ML-DSA-65 master root key.
 */
export async function signVaultAuthEntryMaster(
  entry: xdr.SorobanAuthorizationEntry,
  mlDsaSecretKey: Uint8Array,
  validUntilLedgerSeq: number,
  networkPassphrase: string,
): Promise<{ entry: xdr.SorobanAuthorizationEntry; signature: Uint8Array; payload: Uint8Array }> {
  let capturedSig: Uint8Array = new Uint8Array(0);
  let capturedPayload: Uint8Array = new Uint8Array(0);

  const signed = await authorizeEntry(
    entry,
    async (_preimage, payload32) => {
      capturedPayload = new Uint8Array(payload32);
      if (mlDsaSecretKey.length === ML_DSA_87_SECRET_KEY_BYTES) {
        capturedSig = signMlDsa87Payload(capturedPayload, mlDsaSecretKey);
        return { signatureScVal: encodeMasterMlDsa87ScVal(capturedSig) };
      }
      capturedSig = signMlDsa65Payload(capturedPayload, mlDsaSecretKey);
      return { signatureScVal: encodeMasterMlDsa65ScVal(capturedSig) };
    },
    validUntilLedgerSeq,
    networkPassphrase,
  );

  return { entry: signed, signature: capturedSig, payload: capturedPayload };
}

/**
 * Signs a Soroban authorization entry for a BellVault contract using a registered Ed25519 delegate keypair.
 */
export async function signVaultAuthEntryDelegate(
  entry: xdr.SorobanAuthorizationEntry,
  delegateKeypair: Keypair,
  validUntilLedgerSeq: number,
  networkPassphrase: string,
): Promise<{ entry: xdr.SorobanAuthorizationEntry; payload: Uint8Array }> {
  let capturedPayload: Uint8Array = new Uint8Array(0);

  const signed = await authorizeEntry(
    entry,
    async (_preimage, payload32) => {
      capturedPayload = new Uint8Array(payload32);
      return { signatureScVal: encodeDelegateEd25519ScVal(delegateKeypair, capturedPayload) };
    },
    validUntilLedgerSeq,
    networkPassphrase,
  );

  return { entry: signed, payload: capturedPayload };
}

export function decodeVaultErrorCode(code: number): DecodedVaultError {
  const found = VAULT_ERROR_CATALOG[code];
  if (!found) {
    return { code, name: `ContractError#${code}`, message: `BellVault contract error #${code}` };
  }
  return { code, ...found };
}

/**
 * Extracts and decodes BellVault `Error(Contract, #N)` codes from Soroban simulation or tx error strings.
 */
export function decodeVaultError(errorMessage: string): DecodedVaultError | null {
  const match = errorMessage.match(/Error\(Contract,\s*#(\d+)\)/);
  if (!match) return null;
  return decodeVaultErrorCode(Number(match[1]));
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function fromHex(hexStr: string): Uint8Array {
  const clean = hexStr.startsWith("0x") ? hexStr.slice(2) : hexStr;
  if (clean.length % 2 !== 0) {
    throw new Error("Invalid hex string length");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

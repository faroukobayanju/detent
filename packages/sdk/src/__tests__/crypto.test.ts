import { describe, expect, it } from "vitest";
import { Keypair, scValToNative } from "@stellar/stellar-sdk";
import {
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SECRET_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  ML_DSA_87_PUBLIC_KEY_BYTES,
  ML_DSA_87_SECRET_KEY_BYTES,
  ML_DSA_87_SIGNATURE_BYTES,
  ML_DSA_CONTEXT,
  decodeVaultError,
  encodeDelegateCap71ScVal,
  encodeDelegateEd25519ScVal,
  encodeMasterMlDsa65ScVal,
  encodeMasterMlDsa87ScVal,
  generateMlDsa65Keypair,
  generateMlDsa87Keypair,
  signMlDsa65Payload,
  signMlDsa87Payload,
  verifyMlDsa65Payload,
  verifyMlDsa87Payload,
} from "../crypto.js";

describe("CAP-87 ML-DSA-65 & BellVault ScVal crypto", () => {
  it("generates exact FIPS 204 ML-DSA-65 keypair and signs/verifies with bellvault-p30-v1 context", () => {
    const kp = generateMlDsa65Keypair(new Uint8Array(32).fill(0x33));
    expect(kp.publicKey.length).toBe(ML_DSA_65_PUBLIC_KEY_BYTES);
    expect(kp.secretKey.length).toBe(ML_DSA_65_SECRET_KEY_BYTES);
    expect(new TextDecoder().decode(ML_DSA_CONTEXT)).toBe("bellvault-p30-v1");

    const payload = new Uint8Array(32).fill(0xab);
    const sig = signMlDsa65Payload(payload, kp.secretKey);
    expect(sig.length).toBe(ML_DSA_65_SIGNATURE_BYTES);
    expect(verifyMlDsa65Payload(payload, sig, kp.publicKey)).toBe(true);

    const tampered = new Uint8Array(sig);
    tampered[0] ^= 0xff;
    expect(verifyMlDsa65Payload(payload, tampered, kp.publicKey)).toBe(false);
  });

  it("encodes VaultSignature variants to exact Soroban ScVal layouts", () => {
    const dummySig = new Uint8Array(ML_DSA_65_SIGNATURE_BYTES).fill(7);
    const masterScVal = encodeMasterMlDsa65ScVal(dummySig);
    const decodedMaster = scValToNative(masterScVal);
    expect(decodedMaster[0]).toBe("MasterMlDsa65");
    expect(decodedMaster[1].length).toBe(3309);

    const kp = Keypair.random();
    const payload = new Uint8Array(32).fill(0x55);
    const delScVal = encodeDelegateEd25519ScVal(kp, payload);
    const decodedDel = scValToNative(delScVal);
    expect(decodedDel[0]).toBe("DelegateEd25519");
    expect(decodedDel[1].signer).toBe(kp.publicKey());
    expect(decodedDel[1].public_key.length).toBe(32);
    expect(decodedDel[1].signature.length).toBe(64);

    const cap71ScVal = encodeDelegateCap71ScVal(kp.publicKey());
    expect(scValToNative(cap71ScVal)).toEqual(["DelegateCap71", kp.publicKey()]);
  });

  it("decodes Soroban ContractError codes into human-readable VaultError labels", () => {
    expect(decodeVaultError("HostError: Error(Contract, #3)")).toEqual({
      code: 3,
      name: "VaultFrozen",
      message: "Vault is emergency-frozen; only the ML-DSA-65 master root can act.",
    });
    expect(decodeVaultError("HostError: Error(Contract, #11)")?.name).toBe("PerTxLimitExceeded");
    expect(decodeVaultError("HostError: Error(Contract, #14)")?.name).toBe("SelfCallRequiresMaster");
    expect(decodeVaultError("unrelated error")).toBeNull();
  });

  it("generates CNSA 2.0 FIPS 204 ML-DSA-87 keypair, signs/verifies, and encodes MasterMlDsa87", () => {
    const kp = generateMlDsa87Keypair(new Uint8Array(32).fill(0x87));
    expect(kp.publicKey.length).toBe(ML_DSA_87_PUBLIC_KEY_BYTES);
    expect(kp.secretKey.length).toBe(ML_DSA_87_SECRET_KEY_BYTES);

    const payload = new Uint8Array(32).fill(0x42);
    const sig = signMlDsa87Payload(payload, kp.secretKey);
    expect(sig.length).toBe(ML_DSA_87_SIGNATURE_BYTES);
    expect(verifyMlDsa87Payload(payload, sig, kp.publicKey)).toBe(true);

    const encoded = scValToNative(encodeMasterMlDsa87ScVal(sig));
    expect(encoded[0]).toBe("MasterMlDsa87");
    expect(encoded[1].length).toBe(4627);
  });
});

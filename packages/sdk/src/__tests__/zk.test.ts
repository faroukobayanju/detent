import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Account, Address, Keypair, MuxedAccount, Networks, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  CANARY_DOMAIN_MSG,
  GLOBAL_CANARY_DOMAIN_MSG,
  decodeVaultError,
  encodeZkBlindPolicyScVal,
  fromHex,
  toHex,
} from "../crypto.js";
import { deriveVirtualIban } from "../muxed.js";
import {
  addressToBn254Field,
  bigintToBe32,
  buildBlindPolicyTree,
  payloadToBn254Field,
  proveBlindPolicyPayout,
  serializeGroth16Vk,
  signVaultAuthEntryZkBlind,
} from "../zk.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../..");
const VECTOR_PATH = path.join(REPO_ROOT, "circuits", "zk_test_vector.json");
const ZK_DIR = path.join(REPO_ROOT, "apps", "web", "public", "zk");
const WASM_PATH = path.join(ZK_DIR, "blind_policy.wasm");
const ZKEY_PATH = path.join(ZK_DIR, "blind_policy_final.zkey");
const VK_PATH = path.join(ZK_DIR, "verification_key.json");

const vector = JSON.parse(readFileSync(VECTOR_PATH, "utf8")) as {
  recipientStrKey: string;
  tokenStrKey: string;
  recipientFieldHex: string;
  tokenFieldHex: string;
  policyRootHex: string;
  amount: string;
  payload32Hex: string;
  payloadFieldHex: string;
  publicSignals: string[];
  publicSignalsHex: string[];
  vk: {
    alpha_g1: string;
    beta_g2: string;
    gamma_g2: string;
    delta_g2: string;
    ic: string[];
  };
  proof: {
    pi_a: string;
    pi_b: string;
    pi_c: string;
  };
  meta: {
    constraints: number;
    powerOfTau: number;
    provingTimeMs: number;
    treeDepth: number;
    secretPerTxCap: string;
    secretSalt: string;
    leafIndex: number;
  };
};

const vkJson = JSON.parse(readFileSync(VK_PATH, "utf8"));

describe("@bellvault/sdk BN254 Groth16 Blind-Policy & Quantum Canary", () => {
  it("matches addressToBn254Field and payloadToBn254Field against circuits/zk_test_vector.json", () => {
    const recipientField = addressToBn254Field(vector.recipientStrKey);
    const tokenField = addressToBn254Field(vector.tokenStrKey);
    const payloadField = payloadToBn254Field(fromHex(vector.payload32Hex));

    expect(toHex(bigintToBe32(recipientField))).toBe(vector.recipientFieldHex);
    expect(toHex(bigintToBe32(tokenField))).toBe(vector.tokenFieldHex);
    expect(toHex(bigintToBe32(payloadField))).toBe(vector.payloadFieldHex);

    // Muxed W... and M... addresses must hash their underlying base C.../G... address
    const baseContract = vector.tokenStrKey;
    const wAddress = deriveVirtualIban(baseContract, 42n);
    expect(addressToBn254Field(wAddress)).toBe(tokenField);

    const mAddress = new MuxedAccount(new Account(vector.recipientStrKey, "1"), "77").accountId();
    expect(addressToBn254Field(mAddress)).toBe(recipientField);

    expect(() => payloadToBn254Field(new Uint8Array(31))).toThrow();
  });

  it("reproduces exact policyRootHex from circuits/zk_test_vector.json via buildBlindPolicyTree", async () => {
    const tree = await buildBlindPolicyTree([
      {
        recipient: vector.recipientStrKey,
        token: vector.tokenStrKey,
        secretPerTxCap: BigInt(vector.meta.secretPerTxCap),
        secretSalt: BigInt(vector.meta.secretSalt),
      },
    ]);

    expect(tree.depth).toBe(4);
    expect(tree.leaves.length).toBe(16);
    expect(toHex(tree.policyRootBytes32)).toBe(vector.policyRootHex);
    expect(toHex(bigintToBe32(tree.policyRoot))).toBe(vector.policyRootHex);

    const proof0 = tree.getProofForRule(0);
    expect(proof0.pathElements.length).toBe(4);
    expect(proof0.pathIndices).toEqual([0, 0, 0, 0]);
    expect(toHex(bigintToBe32(proof0.recipientField))).toBe(vector.recipientFieldHex);
    expect(toHex(bigintToBe32(proof0.tokenField))).toBe(vector.tokenFieldHex);

    const found = tree.findRule(vector.recipientStrKey, deriveVirtualIban(vector.tokenStrKey, 99n));
    expect(found).not.toBeNull();
    expect(found?.secretPerTxCap).toBe(BigInt(vector.meta.secretPerTxCap));
    expect(tree.findRule(Keypair.random().publicKey(), vector.tokenStrKey)).toBeNull();
  });

  it("matches serializeGroth16Vk output bit-for-bit against circuits/zk_test_vector.json", () => {
    const serialized = serializeGroth16Vk(vkJson);

    expect(serialized.alpha_g1.length).toBe(64);
    expect(serialized.beta_g2.length).toBe(128);
    expect(serialized.gamma_g2.length).toBe(128);
    expect(serialized.delta_g2.length).toBe(128);
    expect(serialized.ic.length).toBe(6);

    expect(toHex(serialized.alpha_g1)).toBe(vector.vk.alpha_g1);
    expect(toHex(serialized.beta_g2)).toBe(vector.vk.beta_g2);
    expect(toHex(serialized.gamma_g2)).toBe(vector.vk.gamma_g2);
    expect(toHex(serialized.delta_g2)).toBe(vector.vk.delta_g2);
    for (let i = 0; i < 6; i++) {
      expect(serialized.ic[i].length).toBe(64);
      expect(toHex(serialized.ic[i])).toBe(vector.vk.ic[i]);
    }
  });

  it("generates a real Groth16 proof and encodes ZkBlindPolicy ScVal with alphabetical keys", async () => {
    const tree = await buildBlindPolicyTree([
      {
        recipient: vector.recipientStrKey,
        token: vector.tokenStrKey,
        secretPerTxCap: BigInt(vector.meta.secretPerTxCap),
        secretSalt: BigInt(vector.meta.secretSalt),
      },
    ]);

    const res = await proveBlindPolicyPayout({
      tree,
      ruleIndex: 0,
      amount: BigInt(vector.amount),
      payload32: fromHex(vector.payload32Hex),
      wasmUrl: WASM_PATH,
      zkeyUrl: ZKEY_PATH,
    });

    expect(res.proof.pi_a.length).toBe(64);
    expect(res.proof.pi_b.length).toBe(128);
    expect(res.proof.pi_c.length).toBe(64);
    expect(res.publicSignals).toEqual(vector.publicSignals);
    expect(res.proveTimeMs).toBeGreaterThanOrEqual(0);

    const scVal = encodeZkBlindPolicyScVal(res.proof);
    expect(scVal.type).toBe("scvVec");
    if (scVal.type !== "scvVec") {
      throw new Error("Expected scvVec");
    }
    const [tag, body] = scVal.vec ?? [];
    expect(tag.type === "scvSymbol" ? tag.sym.toString() : "").toBe("ZkBlindPolicy");
    const mapEntries = body.type === "scvMap" ? (body.map ?? []) : [];
    expect(mapEntries.map((e) => (e.key.type === "scvSymbol" ? e.key.sym.toString() : ""))).toEqual([
      "pi_a",
      "pi_b",
      "pi_c",
    ]);

    const decoded = scValToNative(scVal) as [string, Record<string, Uint8Array>];
    expect(decoded[0]).toBe("ZkBlindPolicy");
    expect(decoded[1].pi_a.length).toBe(64);
    expect(decoded[1].pi_b.length).toBe(128);
    expect(decoded[1].pi_c.length).toBe(64);
  }, 30_000);

  it("rejects over-cap payout amount during Groth16 witness/proof generation", async () => {
    const tree = await buildBlindPolicyTree([
      {
        recipient: vector.recipientStrKey,
        token: vector.tokenStrKey,
        secretPerTxCap: BigInt(vector.meta.secretPerTxCap),
        secretSalt: BigInt(vector.meta.secretSalt),
      },
    ]);

    await expect(
      proveBlindPolicyPayout({
        tree,
        ruleIndex: 0,
        amount: 600_000_000n,
        payload32: fromHex(vector.payload32Hex),
        wasmUrl: WASM_PATH,
        zkeyUrl: ZKEY_PATH,
      }),
    ).rejects.toThrow();
  }, 30_000);

  it("decodes Quantum Canary & ZK VaultError codes 16..20 and exposes exact domain messages", () => {
    expect(decodeVaultError("HostError: Error(Contract, #16)")?.name).toBe("QuantumEmergencyPqOnly");
    expect(decodeVaultError("HostError: Error(Contract, #17)")?.name).toBe("InvalidZkProof");
    expect(decodeVaultError("HostError: Error(Contract, #18)")?.name).toBe("CanaryAlreadyTripped");
    expect(decodeVaultError("HostError: Error(Contract, #19)")?.name).toBe("CanaryNotConfigured");
    expect(decodeVaultError("HostError: Error(Contract, #20)")?.name).toBe("BlindPolicyNotConfigured");

    expect(new TextDecoder().decode(CANARY_DOMAIN_MSG)).toBe("BELLVAULT-QDAY-CANARY-V1");
    expect(new TextDecoder().decode(GLOBAL_CANARY_DOMAIN_MSG)).toBe("BELLVAULT-GLOBAL-QDAY-CANARY-V1");
  });

  it("signs a real SorobanAuthorizationEntry with signVaultAuthEntryZkBlind", async () => {
    const tree = await buildBlindPolicyTree([
      {
        recipient: vector.recipientStrKey,
        token: vector.tokenStrKey,
        secretPerTxCap: BigInt(vector.meta.secretPerTxCap),
        secretSalt: BigInt(vector.meta.secretSalt),
      },
    ]);

    const invocation = new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: Address.fromString(vector.tokenStrKey).toScAddress(),
          functionName: "transfer",
          args: [
            Address.fromString(vector.tokenStrKey).toScVal(),
            Address.fromString(vector.recipientStrKey).toScVal(),
            nativeToScVal(BigInt(vector.amount), { type: "i128" }),
          ],
        }),
      ),
      subInvocations: [],
    });

    const entry = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: Address.fromString(vector.tokenStrKey).toScAddress(),
          nonce: xdr.Int64.fromString("1"),
          signatureExpirationLedger: 1000,
          signature: xdr.ScVal.scvVoid(),
        }),
      ),
      rootInvocation: invocation,
    });

    const signed = await signVaultAuthEntryZkBlind(entry, 1000, Networks.TESTNET, {
      tree,
      ruleIndex: 0,
      amount: BigInt(vector.amount),
      wasmUrl: WASM_PATH,
      zkeyUrl: ZKEY_PATH,
    });

    expect(signed.payload.length).toBe(32);
    expect(signed.proof.pi_a.length).toBe(64);
    expect(signed.proof.pi_b.length).toBe(128);
    expect(signed.proof.pi_c.length).toBe(64);
    expect(signed.proveTimeMs).toBeGreaterThanOrEqual(0);
    expect(signed.entry.credentials.type).toBe("sorobanCredentialsAddress");
    if (signed.entry.credentials.type === "sorobanCredentialsAddress") {
      const decodedSig = scValToNative(signed.entry.credentials.address.signature) as [
        string,
        Record<string, Uint8Array>,
      ];
      expect(decodedSig[0]).toBe("ZkBlindPolicy");
      expect(decodedSig[1].pi_a).toEqual(signed.proof.pi_a);
      expect(decodedSig[1].pi_b).toEqual(signed.proof.pi_b);
      expect(decodedSig[1].pi_c).toEqual(signed.proof.pi_c);
    }
  }, 30_000);
});

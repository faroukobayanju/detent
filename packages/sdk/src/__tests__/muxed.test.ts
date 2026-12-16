import { describe, expect, it } from "vitest";
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import {
  decodeVirtualIban,
  deriveVirtualIban,
  isValidVirtualIban,
  parseVirtualIbanAnatomy,
} from "../muxed.js";

const SAMPLE_VAULT_C = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

describe("CAP-84 W... Virtual IBAN codec", () => {
  it("derives and decodes W... muxed contract addresses matching Stellar XDR byte order", () => {
    const cases = [0n, 1n, 402n, 1042n, 9_007_199_254_740_991n, (1n << 64n) - 1n];
    for (const muxedId of cases) {
      const wAddr = deriveVirtualIban(SAMPLE_VAULT_C, muxedId);
      expect(wAddr.startsWith("W")).toBe(true);
      expect(wAddr.length).toBe(69);
      expect(isValidVirtualIban(wAddr)).toBe(true);
      expect(StrKey.isValidMuxedContract(wAddr)).toBe(true);

      const decoded = decodeVirtualIban(wAddr);
      expect(decoded.contractId).toBe(SAMPLE_VAULT_C);
      expect(decoded.muxedId).toBe(muxedId);

      // Cross-check directly against Stellar SDK XDR ScAddress parser
      const addr = Address.fromString(wAddr);
      expect(addr.type).toBe("muxedContract");
      const scAddr = addr.toScAddress() as xdr.ScAddressMuxedContract;
      expect(scAddr.muxedContract.id).toBe(muxedId);
      expect(StrKey.encodeContract(scAddr.muxedContract.contractId.toXdr())).toBe(SAMPLE_VAULT_C);
    }
  });

  it("parses W... anatomy cleanly in a single decode", () => {
    const wAddr = deriveVirtualIban(SAMPLE_VAULT_C, 1042n);
    const anatomy = parseVirtualIbanAnatomy(wAddr);
    expect(anatomy.prefix).toBe("W");
    expect(anatomy.contractId).toBe(SAMPLE_VAULT_C);
    expect(anatomy.muxedId).toBe("1042");
    expect(anatomy.rawBytesHex.length).toBe(80); // 40 bytes = 80 hex chars
  });

  it("rejects out-of-range u64 IDs and non-contract addresses", () => {
    expect(() => deriveVirtualIban(SAMPLE_VAULT_C, -1n)).toThrow();
    expect(() => deriveVirtualIban(SAMPLE_VAULT_C, 1n << 64n)).toThrow();
    expect(() => deriveVirtualIban("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", 1n)).toThrow();
    expect(isValidVirtualIban(SAMPLE_VAULT_C)).toBe(false);
    expect(() => decodeVirtualIban(SAMPLE_VAULT_C)).toThrow();
  });
});

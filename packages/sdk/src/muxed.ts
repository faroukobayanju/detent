import { StrKey } from "@stellar/stellar-sdk";

const MAX_U64 = (1n << 64n) - 1n;

export interface DecodedVirtualIban {
  contractId: string;
  muxedId: bigint;
}

export interface VirtualIbanAnatomy {
  prefix: "W";
  contractId: string;
  muxedId: string;
  rawBytesHex: string;
  contractHashHex: string;
  muxedIdHex: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Derives a Protocol 30 CAP-84 `W...` muxed contract address ("Virtual IBAN")
 * from a base Soroban contract ID (`C...`) and a 64-bit unsigned multiplexing ID.
 */
export function deriveVirtualIban(vaultContractId: string, muxedId: bigint): string {
  if (!StrKey.isValidContract(vaultContractId)) {
    throw new Error(`Invalid Soroban contract ID (expected C...): ${vaultContractId}`);
  }
  if (muxedId < 0n || muxedId > MAX_U64) {
    throw new RangeError(`muxedId must be an unsigned 64-bit integer (0..2^64-1), got ${muxedId}`);
  }

  const contractHash = StrKey.decodeContract(vaultContractId);
  const raw = new Uint8Array(40);
  raw.set(contractHash, 0);

  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  view.setBigUint64(32, muxedId, false); // big-endian u64 per SEP-23 / CAP-84

  return StrKey.encodeMuxedContract(raw);
}

/**
 * Checks whether a string is a valid Protocol 30 CAP-84 `W...` muxed contract StrKey.
 */
export function isValidVirtualIban(address: string): boolean {
  return StrKey.isValidMuxedContract(address);
}

/**
 * Decodes a `W...` muxed contract address into its underlying `C...` contract ID and `u64` ID.
 */
export function decodeVirtualIban(wAddress: string): DecodedVirtualIban {
  if (!StrKey.isValidMuxedContract(wAddress)) {
    throw new Error(`Invalid CAP-84 muxed contract address (expected W...): ${wAddress}`);
  }
  const raw = StrKey.decodeMuxedContract(wAddress);
  const contractHash = raw.subarray(0, 32);
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const muxedId = view.getBigUint64(32, false);

  return {
    contractId: StrKey.encodeContract(contractHash),
    muxedId,
  };
}

/**
 * Parses a `W...` StrKey in a single decode into its full byte-level anatomy for inspection.
 */
export function parseVirtualIbanAnatomy(wAddress: string): VirtualIbanAnatomy {
  if (!StrKey.isValidMuxedContract(wAddress)) {
    throw new Error(`Invalid CAP-84 muxed contract address (expected W...): ${wAddress}`);
  }
  const raw = StrKey.decodeMuxedContract(wAddress);
  const contractHash = raw.subarray(0, 32);
  const muxedBytes = raw.subarray(32, 40);
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const muxedId = view.getBigUint64(32, false);

  return {
    prefix: "W",
    contractId: StrKey.encodeContract(contractHash),
    muxedId: muxedId.toString(),
    rawBytesHex: bytesToHex(raw),
    contractHashHex: bytesToHex(contractHash),
    muxedIdHex: bytesToHex(muxedBytes),
  };
}

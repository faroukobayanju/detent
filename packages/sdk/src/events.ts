import { Address, rpc as StellarRpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { deriveVirtualIban } from "./muxed.js";

export interface RawEventRecord {
  id: string;
  ledger: number;
  ledgerClosedAt: string;
  contractId: string;
  txHash: string;
  topic: xdr.ScVal[];
  value: xdr.ScVal;
}

export interface EventRpcAdapter {
  getLatestLedger(): Promise<{ sequence: number }>;
  getEvents(request: {
    startLedger: number;
    filters: Array<{
      type: "contract";
      contractIds: string[];
      topics: string[][];
    }>;
    limit?: number;
  }): Promise<{ events: RawEventRecord[] }>;
}

export interface MuxedDepositEvent {
  id: string;
  ledger: number;
  ledgerClosedAt: string;
  tokenContract: string;
  txHash: string;
  from: string;
  toVault: string;
  amount: bigint;
  muxedId: bigint | null;
  virtualIban: string | null;
}

export interface FetchMuxedDepositsOptions {
  startLedger?: number;
  maxLookbackLedgers?: number;
  limit?: number;
}

const DEFAULT_LOOKBACK_LEDGERS = 15_000;

/**
 * Live Stellar Soroban RPC adapter implementing `EventRpcAdapter`.
 */
export class SorobanRpcAdapter implements EventRpcAdapter {
  private readonly server: StellarRpc.Server;

  constructor(rpcUrl: string) {
    this.server = new StellarRpc.Server(rpcUrl);
  }

  async getLatestLedger(): Promise<{ sequence: number }> {
    const latest = await this.server.getLatestLedger();
    return { sequence: latest.sequence };
  }

  async getEvents(request: {
    startLedger: number;
    filters: Array<{
      type: "contract";
      contractIds: string[];
      topics: string[][];
    }>;
    limit?: number;
  }): Promise<{ events: RawEventRecord[] }> {
    const res = await this.server.getEvents({
      startLedger: request.startLedger,
      filters: request.filters,
      limit: request.limit ?? 200,
    });

    const events: RawEventRecord[] = (res.events ?? []).map((e) => ({
      id: e.id,
      ledger: e.ledger,
      ledgerClosedAt: e.ledgerClosedAt,
      contractId:
        typeof e.contractId === "string"
          ? e.contractId
          : (e.contractId as unknown as { contractId?: () => string })?.contractId?.() ?? "",
      txHash: e.txHash ?? "",
      topic: e.topic,
      value: e.value,
    }));

    return { events };
  }
}

/**
 * Fetches and decodes SAC `transfer` events sent to a BellVault `C...` contract (both `W...` muxed
 * transfers carrying `to_muxed_id` and plain `C...` transfers) directly from Stellar RPC.
 * Safely clamps `startLedger` against `getLatestLedger()` to prevent 7-day retention RPC errors.
 */
export async function fetchMuxedDeposits(
  rpcAdapter: EventRpcAdapter,
  vaultContractId: string,
  tokenContracts: string[],
  options: FetchMuxedDepositsOptions = {},
): Promise<MuxedDepositEvent[]> {
  if (tokenContracts.length === 0) return [];

  const latest = await rpcAdapter.getLatestLedger();
  const maxLookback = options.maxLookbackLedgers ?? DEFAULT_LOOKBACK_LEDGERS;
  const minSafeLedger = Math.max(1, latest.sequence - maxLookback);
  const requested = options.startLedger ?? minSafeLedger;
  const startLedger = Math.max(requested, minSafeLedger);

  const transferTopic = xdr.ScVal.scvSymbol("transfer").toXdr("base64");
  const vaultTopic = Address.fromString(vaultContractId).toScVal().toXdr("base64");

  // Match SAC transfer events where topic = ["transfer", anyFrom, vaultContractId, ...]
  const res = await rpcAdapter.getEvents({
    startLedger,
    filters: [
      {
        type: "contract",
        contractIds: tokenContracts,
        topics: [
          [transferTopic, "*", vaultTopic, "*"],
          [transferTopic, "*", vaultTopic],
        ],
      },
    ],
    limit: options.limit ?? 200,
  });

  const deposits: MuxedDepositEvent[] = [];
  for (const evt of res.events) {
    try {
      const fromNative = evt.topic[1] ? scValToNative(evt.topic[1]) : "";
      const toNative = evt.topic[2] ? scValToNative(evt.topic[2]) : vaultContractId;
      if (toNative !== vaultContractId) continue;

      const decodedVal = scValToNative(evt.value);
      let amount: bigint;
      let muxedId: bigint | null = null;

      if (typeof decodedVal === "bigint" || typeof decodedVal === "number") {
        amount = BigInt(decodedVal);
      } else if (decodedVal && typeof decodedVal === "object" && "amount" in decodedVal) {
        amount = BigInt((decodedVal as { amount: bigint | number }).amount);
        const rawMuxed = (decodedVal as { to_muxed_id?: bigint | number | null }).to_muxed_id;
        if (rawMuxed !== undefined && rawMuxed !== null) {
          muxedId = BigInt(rawMuxed);
        }
      } else {
        continue;
      }

      deposits.push({
        id: evt.id,
        ledger: evt.ledger,
        ledgerClosedAt: evt.ledgerClosedAt,
        tokenContract: evt.contractId,
        txHash: evt.txHash,
        from: String(fromNative),
        toVault: String(toNative),
        amount,
        muxedId,
        virtualIban: muxedId !== null ? deriveVirtualIban(vaultContractId, muxedId) : null,
      });
    } catch {
      // Skip malformed non-transfer events safely
    }
  }

  return deposits.sort((a, b) => b.ledger - a.ledger);
}

/**
 * Aggregates reconciled deposit totals per muxed ID string (or `"untagged"` for plain `C...` deposits).
 */
export function reconcilePocketTotals(deposits: MuxedDepositEvent[]): Map<string, bigint> {
  const totals = new Map<string, bigint>();
  for (const d of deposits) {
    const key = d.muxedId !== null ? d.muxedId.toString() : "untagged";
    totals.set(key, (totals.get(key) ?? 0n) + d.amount);
  }
  return totals;
}

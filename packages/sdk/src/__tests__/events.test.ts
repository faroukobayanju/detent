import { describe, expect, it } from "vitest";
import { Address, Keypair, xdr } from "@stellar/stellar-sdk";
import {
  EventRpcAdapter,
  fetchMuxedDeposits,
  reconcilePocketTotals,
} from "../events.js";

const VAULT_C = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const TOKEN_C = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

describe("Stateless RPC getEvents CAP-84 deposit reconciler", () => {
  it("clamps startLedger safely to retention window and decodes to_muxed_id + plain deposits", async () => {
    const payer = Keypair.random().publicKey();
    let capturedStartLedger = 0;

    const muxedValue = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("amount"),
        val: xdr.ScVal.scvI128(new xdr.Int128Parts({ hi: 0n, lo: 250_0000000n })),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("to_muxed_id"),
        val: xdr.ScVal.scvU64(1042n),
      }),
    ]);

    const plainValue = xdr.ScVal.scvI128(new xdr.Int128Parts({ hi: 0n, lo: 50_0000000n }));

    const fakeRpc: EventRpcAdapter = {
      async getLatestLedger() {
        return { sequence: 500_000 };
      },
      async getEvents(req) {
        capturedStartLedger = req.startLedger;
        return {
          events: [
            {
              id: "evt-1",
              ledger: 499_990,
              ledgerClosedAt: "2026-12-16T21:00:00.412Z",
              contractId: TOKEN_C,
              txHash: "a".repeat(64),
              topic: [
                xdr.ScVal.scvSymbol("transfer"),
                Address.fromString(payer).toScVal(),
                Address.fromString(VAULT_C).toScVal(),
                xdr.ScVal.scvString("native"),
              ],
              value: muxedValue,
            },
            {
              id: "evt-2",
              ledger: 499_995,
              ledgerClosedAt: "2026-12-16T21:00:05.891Z",
              contractId: TOKEN_C,
              txHash: "b".repeat(64),
              topic: [
                xdr.ScVal.scvSymbol("transfer"),
                Address.fromString(payer).toScVal(),
                Address.fromString(VAULT_C).toScVal(),
              ],
              value: plainValue,
            },
          ],
        };
      },
    };

    // Requesting stale ledger 10 must clamp cleanly to 500_000 - 10_000 = 490_000
    const deposits = await fetchMuxedDeposits(fakeRpc, VAULT_C, [TOKEN_C], {
      startLedger: 10,
      maxLookbackLedgers: 10_000,
    });

    expect(capturedStartLedger).toBe(490_000);
    expect(deposits.length).toBe(2);
    // Sorted newest ledger first: evt-2 (499_995) then evt-1 (499_990)
    expect(deposits[0].muxedId).toBeNull();
    expect(deposits[0].amount).toBe(50_0000000n);
    expect(deposits[1].muxedId).toBe(1042n);
    expect(deposits[1].amount).toBe(250_0000000n);
    expect(deposits[1].virtualIban?.startsWith("W")).toBe(true);
    expect(deposits[1].ledgerClosedAt).toBe("2026-12-16T21:00:00.412Z");

    const totals = reconcilePocketTotals(deposits);
    expect(totals.get("1042")).toBe(250_0000000n);
    expect(totals.get("untagged")).toBe(50_0000000n);
  });

  it("defaults maxLookbackLedgers to 9_000 so Soroban RPC does not silently drop events", async () => {
    let capturedStartLedger = 0;
    const fakeRpc: EventRpcAdapter = {
      async getLatestLedger() {
        return { sequence: 6_356_000 };
      },
      async getEvents(req) {
        capturedStartLedger = req.startLedger;
        return { events: [] };
      },
    };
    await fetchMuxedDeposits(fakeRpc, VAULT_C, [TOKEN_C]);
    expect(capturedStartLedger).toBe(6_347_000);
  });
});

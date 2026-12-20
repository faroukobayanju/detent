import {
  Account,
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc as StellarRpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  decodeVaultError,
  decodeVaultErrorCode,
  signVaultAuthEntryDelegate,
  signVaultAuthEntryMaster,
} from "./crypto.js";
import { deriveVirtualIban } from "./muxed.js";
import {
  type BlindPolicyTree,
  type SerializedGroth16Proof,
  type SerializedGroth16Vk,
  signVaultAuthEntryZkBlind,
} from "./zk.js";

export const TESTNET_RPC_URL = "https://soroban-testnet.stellar.org";
export const TESTNET_PASSPHRASE = Networks.TESTNET;
export const TESTNET_XLM_SAC = Asset.native().contractId(Networks.TESTNET);
export const TESTNET_FRIENDBOT_URL = "https://friendbot.stellar.org";

export type FeePayerSigner =
  | Keypair
  | {
      publicKey: string;
      signTransaction: (txXdr: string, networkPassphrase: string) => Promise<string>;
    };

export interface OnChainPocket {
  id: bigint;
  label: string;
  token: string;
  expectedAmount: bigint;
  assignedDelegate: string | null;
  createdAt: bigint;
  virtualIban: string;
}

export interface OnChainDelegatePolicy {
  signer: string;
  authMode: "Ed25519" | "Cap71";
  publicKey: Uint8Array | null;
  label: string;
  token: string;
  perTxLimit: bigint;
  dailyLimit: bigint;
  allowedRecipients: string[];
  expiresAt: bigint;
  revoked: boolean;
}

export interface OnChainSpendWindow {
  windowStart: bigint;
  windowSpent: bigint;
}

export interface SubmittedTxResult {
  hash: string;
  ledger: number;
  returnValue?: unknown;
  mlDsaSignature?: Uint8Array;
  authPayload?: Uint8Array;
  zkProof?: SerializedGroth16Proof;
  proveTimeMs?: number;
}

function extractContractErrorFromScVal(val: unknown): number | null {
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
      const hit = extractContractErrorFromScVal(item);
      if (hit !== null) return hit;
    }
  }
  if (obj.type === "scvMap" && Array.isArray(obj.map)) {
    for (const entry of obj.map as Array<Record<string, unknown>>) {
      const hit = extractContractErrorFromScVal(entry.val);
      if (hit !== null) return hit;
    }
  }
  return null;
}

function extractEventContractId(diag: unknown): string | null {
  try {
    const raw = (diag as { event?: { contractId?: unknown } })?.event?.contractId;
    if (!raw) return null;
    if (typeof raw === "string") return raw;
    if (raw instanceof Uint8Array && raw.length === 32) {
      return StrKey.encodeContract(raw);
    }
    if (typeof (raw as { hash?: () => Uint8Array }).hash === "function") {
      const h = (raw as { hash: () => Uint8Array }).hash();
      if (h.length === 32) return StrKey.encodeContract(h);
    }
    return null;
  } catch {
    return null;
  }
}

function formatSimulationError(
  sim: StellarRpc.Api.SimulateTransactionResponse,
  vaultContractId?: string,
): string {
  const errMsg = StellarRpc.Api.isSimulationError(sim) ? sim.error : "Simulation failed";
  const fromMsg = decodeVaultError(errMsg);
  if (fromMsg) {
    return `${fromMsg.name} (#${fromMsg.code}): ${fromMsg.message}`;
  }
  // Soroban wraps custom account __check_auth contract errors as outer Error(Auth, InvalidAction)
  // while emitting the exact VaultError code inside simulation diagnostic events.
  // Only decode as a VaultError when emitted by the vault itself (or when contractId is absent);
  // SAC/token contracts reuse numeric error codes (e.g. SAC #10 = insufficient balance).
  const events = (sim as unknown as { events?: xdr.DiagnosticEvent[] }).events ?? [];
  let fallbackNonVaultError: string | null = null;
  for (const diag of events) {
    try {
      const eventContractId = extractEventContractId(diag);
      const body = (diag as unknown as { event?: { body?: { v0?: { data?: unknown; topics?: unknown[] } } } })
        .event?.body?.v0;
      const hitCode =
        extractContractErrorFromScVal(body?.data) ??
        (body?.topics ?? []).reduce<number | null>(
          (acc, t) => acc ?? extractContractErrorFromScVal(t),
          null,
        );
      if (hitCode !== null) {
        if (!vaultContractId || !eventContractId || eventContractId === vaultContractId) {
          const d = decodeVaultErrorCode(hitCode);
          return `${d.name} (#${d.code}): ${d.message}`;
        }
        if (!fallbackNonVaultError) {
          fallbackNonVaultError =
            hitCode === 10
              ? `Token/SAC Contract Error (#10): Insufficient vault token balance (${errMsg}).`
              : `External Contract Error (#${hitCode}): ${errMsg}`;
        }
      }
    } catch {
      // ignore non-standard event structures
    }
  }
  return fallbackNonVaultError ?? errMsg;
}

function decodeFactoryErrorCode(code: number): { code: number; name: string; message: string } {
  if (code === 1) {
    return {
      code: 1,
      name: "InvalidPqKeyLength",
      message: "ML-DSA-65 public key must be exactly 1,952 bytes.",
    };
  }
  if (code === 2) {
    return {
      code: 2,
      name: "CanaryAlreadyTripped",
      message: "Global Quantum Canary has already been tripped.",
    };
  }
  return { code, name: `FactoryError#${code}`, message: `BellVaultFactory contract error #${code}` };
}

function formatFactorySimulationError(sim: StellarRpc.Api.SimulateTransactionResponse): string {
  const errMsg = StellarRpc.Api.isSimulationError(sim) ? sim.error : "Factory simulation failed";
  const match = errMsg.match(/Error\(Contract,\s*#(\d+)\)/);
  if (match) {
    const d = decodeFactoryErrorCode(Number(match[1]));
    return `${d.name} (#${d.code}): ${d.message}`;
  }
  const events = (sim as unknown as { events?: xdr.DiagnosticEvent[] }).events ?? [];
  for (const diag of events) {
    try {
      const body = (diag as unknown as { event?: { body?: { v0?: { data?: unknown; topics?: unknown[] } } } })
        .event?.body?.v0;
      const hitData = extractContractErrorFromScVal(body?.data);
      if (hitData !== null) {
        const d = decodeFactoryErrorCode(hitData);
        return `${d.name} (#${d.code}): ${d.message}`;
      }
      for (const t of body?.topics ?? []) {
        const hitTopic = extractContractErrorFromScVal(t);
        if (hitTopic !== null) {
          const d = decodeFactoryErrorCode(hitTopic);
          return `${d.name} (#${d.code}): ${d.message}`;
        }
      }
    } catch {
      // ignore non-standard event structures
    }
  }
  return errMsg;
}

const READONLY_DUMMY_PUBLIC = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

async function fundWithFriendbot(publicKey: string): Promise<void> {
  const res = await fetch(`${TESTNET_FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) {
    const text = await res.text();
    if (!text.includes("createAccountAlreadyExist")) {
      throw new Error(`Friendbot failed (${res.status}): ${text}`);
    }
  }
}

export { fundWithFriendbot };

function getPayerPublicKey(payer: FeePayerSigner): string {
  return payer instanceof Keypair ? payer.publicKey() : payer.publicKey;
}

async function signAndSendTx(
  server: StellarRpc.Server,
  tx: Transaction,
  payer: FeePayerSigner,
  networkPassphrase: string,
): Promise<SubmittedTxResult> {
  let signedTx: Transaction;
  if (payer instanceof Keypair) {
    tx.sign(payer);
    signedTx = tx;
  } else {
    const signedXdr = await payer.signTransaction(tx.toXDR(), networkPassphrase);
    signedTx = new Transaction(signedXdr, networkPassphrase);
  }

  const sendRes = await server.sendTransaction(signedTx);
  if (sendRes.status === "ERROR") {
    throw new Error(`sendTransaction ERROR: ${JSON.stringify(sendRes.errorResult ?? sendRes)}`);
  }

  for (let attempt = 0; attempt < 40; attempt++) {
    const status = await server.getTransaction(sendRes.hash);
    if (status.status === "SUCCESS") {
      return {
        hash: sendRes.hash,
        ledger: status.ledger,
        returnValue: status.returnValue ? scValToNative(status.returnValue) : undefined,
      };
    }
    if (status.status === "FAILED") {
      throw new Error(`Transaction failed on ledger (${sendRes.hash}): ${JSON.stringify(status.resultXdr)}`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }

  throw new Error(`Timed out waiting for transaction ${sendRes.hash}`);
}

/**
 * Typed client for interacting with a deployed Protocol 30 BellVault smart account.
 */
export class BellVaultClient {
  public readonly server: StellarRpc.Server;
  public readonly contract: Contract;
  public readonly vaultId: string;
  public readonly networkPassphrase: string;

  constructor(
    vaultId: string,
    rpcUrl: string = TESTNET_RPC_URL,
    networkPassphrase: string = TESTNET_PASSPHRASE,
  ) {
    this.vaultId = vaultId;
    this.networkPassphrase = networkPassphrase;
    this.server = new StellarRpc.Server(rpcUrl);
    this.contract = new Contract(vaultId);
  }

  private async simulateRead<T>(operation: xdr.Operation): Promise<T> {
    const dummy = new Account(READONLY_DUMMY_PUBLIC, "0");
    const tx = new TransactionBuilder(dummy, {
      fee: "100000",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(operation)
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (!StellarRpc.Api.isSimulationSuccess(sim) || !sim.result) {
      const msg = StellarRpc.Api.isSimulationError(sim) ? sim.error : "Simulation failed";
      throw new Error(msg);
    }
    return scValToNative(sim.result.retval) as T;
  }

  async version(): Promise<number> {
    return Number(await this.simulateRead(this.contract.call("version")));
  }

  async isFrozen(): Promise<boolean> {
    return Boolean(await this.simulateRead(this.contract.call("is_frozen")));
  }

  async isQuantumEmergency(): Promise<boolean> {
    return Boolean(await this.simulateRead(this.contract.call("is_quantum_emergency")));
  }

  async getFactory(): Promise<string | null> {
    const raw = await this.simulateRead<string | null | undefined>(this.contract.call("get_factory"));
    return raw ? String(raw) : null;
  }

  async getBlindPolicy(): Promise<{ policyRoot: Uint8Array; enabled: boolean; dailyLimit: bigint } | null> {
    const raw = await this.simulateRead<Record<string, unknown> | null | undefined>(
      this.contract.call("get_blind_policy"),
    );
    if (!raw) return null;
    return {
      policyRoot: new Uint8Array(raw.policy_root as Uint8Array),
      enabled: Boolean(raw.enabled),
      dailyLimit: BigInt((raw.daily_limit as bigint | number | string | undefined) ?? 0n),
    };
  }

  async getBlindSpendWindow(): Promise<OnChainSpendWindow> {
    const raw = await this.simulateRead<Record<string, unknown>>(
      this.contract.call("get_blind_spend_window"),
    );
    return {
      windowStart: BigInt((raw?.window_start as bigint | number | string | undefined) ?? 0n),
      windowSpent: BigInt((raw?.window_spent as bigint | number | string | undefined) ?? 0n),
    };
  }

  async getPqLevel(): Promise<number> {
    return Number(await this.simulateRead(this.contract.call("get_pq_level")));
  }

  async getQuantumCanary(): Promise<{
    canaryPk: Uint8Array;
    bountyToken: string;
    bountyAmount: bigint;
    tripped: boolean;
    trippedAt: bigint;
    claimant: string | null;
  } | null> {
    const raw = await this.simulateRead<Record<string, unknown> | null | undefined>(
      this.contract.call("get_quantum_canary"),
    );
    if (!raw) return null;
    return {
      canaryPk: new Uint8Array(raw.canary_pk as Uint8Array),
      bountyToken: String(raw.bounty_token),
      bountyAmount: BigInt(raw.bounty_amount as bigint | number),
      tripped: Boolean(raw.tripped),
      trippedAt: BigInt(raw.tripped_at as bigint | number),
      claimant: raw.claimant ? String(raw.claimant) : null,
    };
  }

  async getPqRoot(): Promise<Uint8Array> {
    const raw = await this.simulateRead<Uint8Array>(this.contract.call("get_pq_root"));
    return new Uint8Array(raw);
  }

  async getTokenBalance(tokenContractId: string): Promise<bigint> {
    const token = new Contract(tokenContractId);
    const bal = await this.simulateRead<bigint | number>(
      token.call("balance", Address.fromString(this.vaultId).toScVal()),
    );
    return BigInt(bal);
  }

  async listPockets(): Promise<OnChainPocket[]> {
    const rows = await this.simulateRead<Array<Record<string, unknown>>>(
      this.contract.call("list_pockets"),
    );
    return rows.map((r) => {
      const id = BigInt(r.id as bigint | number);
      return {
        id,
        label: String(r.label),
        token: String(r.token),
        expectedAmount: BigInt(r.expected_amount as bigint | number),
        assignedDelegate: r.assigned_delegate ? String(r.assigned_delegate) : null,
        createdAt: BigInt(r.created_at as bigint | number),
        virtualIban: deriveVirtualIban(this.vaultId, id),
      };
    });
  }

  async listDelegates(): Promise<OnChainDelegatePolicy[]> {
    const rows = await this.simulateRead<Array<Record<string, unknown>>>(
      this.contract.call("list_delegates"),
    );
    return rows.map((r) => {
      const cred = r.credential as [string, Uint8Array?] | undefined;
      const authMode: "Ed25519" | "Cap71" = cred?.[0] === "Cap71" ? "Cap71" : "Ed25519";
      const publicKey = cred?.[0] === "Ed25519" && cred[1] ? new Uint8Array(cred[1]) : null;
      return {
        signer: String(r.signer),
        authMode,
        publicKey,
        label: String(r.label),
        token: String(r.token),
        perTxLimit: BigInt(r.per_tx_limit as bigint | number),
        dailyLimit: BigInt(r.daily_limit as bigint | number),
        allowedRecipients: ((r.allowed_recipients as string[]) ?? []).map(String),
        expiresAt: BigInt(r.expires_at as bigint | number),
        revoked: Boolean(r.revoked),
      };
    });
  }

  async getSpendWindow(signerAddress: string): Promise<OnChainSpendWindow> {
    const w = await this.simulateRead<Record<string, unknown>>(
      this.contract.call("get_spend_window", Address.fromString(signerAddress).toScVal()),
    );
    return {
      windowStart: BigInt(w.window_start as bigint | number),
      windowSpent: BigInt(w.window_spent as bigint | number),
    };
  }

  /**
   * Executes a zero-memo CAP-84 `W...` SAC transfer from `payer` into this vault under `muxedId`.
   */
  async depositToVirtualIban(
    payer: FeePayerSigner,
    tokenContractId: string,
    muxedId: bigint,
    amount: bigint,
  ): Promise<SubmittedTxResult & { virtualIban: string }> {
    const virtualIban = deriveVirtualIban(this.vaultId, muxedId);
    const payerPub = getPayerPublicKey(payer);
    const account = await this.server.getAccount(payerPub);
    const token = new Contract(tokenContractId);

    const tx = new TransactionBuilder(account, {
      fee: "200000",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(
        token.call(
          "transfer",
          Address.fromString(payerPub).toScVal(),
          Address.fromString(virtualIban).toScVal(),
          nativeToScVal(amount, { type: "i128" }),
        ),
      )
      .setTimeout(60)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (!StellarRpc.Api.isSimulationSuccess(sim)) {
      throw new Error(StellarRpc.Api.isSimulationError(sim) ? sim.error : "Deposit simulation failed");
    }
    const assembled = StellarRpc.assembleTransaction(tx, sim).build();
    const res = await signAndSendTx(this.server, assembled, payer, this.networkPassphrase);
    return { ...res, virtualIban };
  }

  /**
   * Internal helper that builds, simulates, signs all vault custom-account auth entries
   * (either with Master ML-DSA-65 or Delegate Ed25519), re-simulates to get exact resource
   * footprint/fees for the 3,309-byte PQ signature, and submits to Stellar Testnet.
   */
  private async invokeWithVaultAuth(
    payer: FeePayerSigner,
    operation: xdr.Operation,
    authMode:
      | { kind: "master"; mlDsaSecretKey: Uint8Array }
      | { kind: "delegate"; delegateKeypair: Keypair }
      | {
          kind: "zk";
          tree: BlindPolicyTree;
          ruleIndex: number;
          amount: bigint;
          wasmUrl: string;
          zkeyUrl: string;
        },
  ): Promise<SubmittedTxResult> {
    const payerPub = getPayerPublicKey(payer);
    const account = await this.server.getAccount(payerPub);

    const baseTx = new TransactionBuilder(account, {
      fee: "500000",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(operation)
      .setTimeout(60)
      .build();

    const firstSim = await this.server.simulateTransaction(baseTx);
    if (!StellarRpc.Api.isSimulationSuccess(firstSim)) {
      throw new Error(formatSimulationError(firstSim, this.vaultId));
    }

    const latest = await this.server.getLatestLedger();
    const validUntil = latest.sequence + 100;
    const rawAuth = firstSim.result?.auth ?? [];

    let mlDsaSignature: Uint8Array | undefined;
    let authPayload: Uint8Array | undefined;
    let zkProof: SerializedGroth16Proof | undefined;
    let proveTimeMs: number | undefined;

    const signedAuth: xdr.SorobanAuthorizationEntry[] = [];
    for (const entry of rawAuth) {
      if (entry.credentials.type === "sorobanCredentialsSourceAccount") {
        signedAuth.push(entry);
        continue;
      }
      if (authMode.kind === "master") {
        const res = await signVaultAuthEntryMaster(
          entry,
          authMode.mlDsaSecretKey,
          validUntil,
          this.networkPassphrase,
        );
        mlDsaSignature = res.signature;
        authPayload = res.payload;
        signedAuth.push(res.entry);
      } else if (authMode.kind === "zk") {
        const res = await signVaultAuthEntryZkBlind(entry, validUntil, this.networkPassphrase, {
          tree: authMode.tree,
          ruleIndex: authMode.ruleIndex,
          amount: authMode.amount,
          wasmUrl: authMode.wasmUrl,
          zkeyUrl: authMode.zkeyUrl,
        });
        authPayload = res.payload;
        zkProof = res.proof;
        proveTimeMs = res.proveTimeMs;
        signedAuth.push(res.entry);
      } else {
        const res = await signVaultAuthEntryDelegate(
          entry,
          authMode.delegateKeypair,
          validUntil,
          this.networkPassphrase,
        );
        authPayload = res.payload;
        signedAuth.push(res.entry);
      }
    }

    // Re-build tx with signed auth entries and re-simulate so Soroban meters exact ML-DSA-65 / policy CPU & writes
    const opBody = operation.body;
    if (opBody.type !== "invokeHostFunction") {
      throw new Error("Expected invokeHostFunction operation");
    }
    const signedOp = Operation.invokeHostFunction({
      func: opBody.invokeHostFunctionOp.hostFunction,
      auth: signedAuth,
    });

    const signedAccount = await this.server.getAccount(payerPub);
    const txWithAuth = new TransactionBuilder(signedAccount, {
      fee: "500000",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(signedOp)
      .setTimeout(60)
      .build();

    const finalSim = await this.server.simulateTransaction(txWithAuth);
    if (!StellarRpc.Api.isSimulationSuccess(finalSim)) {
      throw new Error(formatSimulationError(finalSim, this.vaultId));
    }

    const assembled = StellarRpc.assembleTransaction(txWithAuth, finalSim).build();
    const sent = await signAndSendTx(this.server, assembled, payer, this.networkPassphrase);
    return { ...sent, mlDsaSignature, authPayload, zkProof, proveTimeMs };
  }

  /**
   * Executes a standard SAC `transfer(from: vaultId, to, amount)` authorized by a delegated signer.
   */
  async executeDelegatedPayout(
    payer: FeePayerSigner,
    delegateKeypair: Keypair,
    tokenContractId: string,
    recipient: string,
    amount: bigint,
  ): Promise<SubmittedTxResult> {
    const token = new Contract(tokenContractId);
    const op = token.call(
      "transfer",
      Address.fromString(this.vaultId).toScVal(),
      Address.fromString(recipient).toScVal(),
      nativeToScVal(amount, { type: "i128" }),
    );
    return this.invokeWithVaultAuth(payer, op, { kind: "delegate", delegateKeypair });
  }

  /**
   * Executes a standard SAC `transfer(from: vaultId, to, amount)` authorized by the ML-DSA-65 master root.
   */
  async executeMasterSweep(
    payer: FeePayerSigner,
    mlDsaSecretKey: Uint8Array,
    tokenContractId: string,
    recipient: string,
    amount: bigint,
  ): Promise<SubmittedTxResult> {
    const token = new Contract(tokenContractId);
    const op = token.call(
      "transfer",
      Address.fromString(this.vaultId).toScVal(),
      Address.fromString(recipient).toScVal(),
      nativeToScVal(amount, { type: "i128" }),
    );
    return this.invokeWithVaultAuth(payer, op, { kind: "master", mlDsaSecretKey });
  }

  async setFrozen(
    payer: FeePayerSigner,
    mlDsaSecretKey: Uint8Array,
    frozen: boolean,
  ): Promise<SubmittedTxResult> {
    const op = this.contract.call("set_frozen", xdr.ScVal.scvBool(frozen));
    return this.invokeWithVaultAuth(payer, op, { kind: "master", mlDsaSecretKey });
  }

  async registerPocket(
    payer: FeePayerSigner,
    mlDsaSecretKey: Uint8Array,
    params: {
      id: bigint;
      label: string;
      token: string;
      expectedAmount: bigint;
      assignedDelegate?: string | null;
    },
  ): Promise<SubmittedTxResult> {
    const delegateVal = params.assignedDelegate
      ? Address.fromString(params.assignedDelegate).toScVal()
      : xdr.ScVal.scvVoid();
    const op = this.contract.call(
      "register_pocket",
      nativeToScVal(params.id, { type: "u64" }),
      nativeToScVal(params.label, { type: "string" }),
      Address.fromString(params.token).toScVal(),
      nativeToScVal(params.expectedAmount, { type: "i128" }),
      delegateVal,
    );
    return this.invokeWithVaultAuth(payer, op, { kind: "master", mlDsaSecretKey });
  }

  async setDelegate(
    payer: FeePayerSigner,
    mlDsaSecretKey: Uint8Array,
    params: {
      signer: string;
      publicKey32: Uint8Array;
      label: string;
      token: string;
      perTxLimit: bigint;
      dailyLimit: bigint;
      allowedRecipients: string[];
      expiresAt?: bigint;
    },
  ): Promise<SubmittedTxResult> {
    const op = this.contract.call(
      "set_delegate",
      Address.fromString(params.signer).toScVal(),
      xdr.ScVal.scvBytes(params.publicKey32),
      nativeToScVal(params.label, { type: "string" }),
      Address.fromString(params.token).toScVal(),
      nativeToScVal(params.perTxLimit, { type: "i128" }),
      nativeToScVal(params.dailyLimit, { type: "i128" }),
      xdr.ScVal.scvVec(params.allowedRecipients.map((a) => Address.fromString(a).toScVal())),
      nativeToScVal(params.expiresAt ?? 0n, { type: "u64" }),
    );
    return this.invokeWithVaultAuth(payer, op, { kind: "master", mlDsaSecretKey });
  }

  async revokeDelegate(
    payer: FeePayerSigner,
    mlDsaSecretKey: Uint8Array,
    signer: string,
  ): Promise<SubmittedTxResult> {
    const op = this.contract.call("revoke_delegate", Address.fromString(signer).toScVal());
    return this.invokeWithVaultAuth(payer, op, { kind: "master", mlDsaSecretKey });
  }

  /**
   * Rotates the vault's post-quantum root key (ML-DSA-65 1,952B <-> CNSA 2.0 ML-DSA-87 2,592B)
   * without changing the vault's `C…` or any `W…` deposit address.
   */
  async rotatePqRoot(
    payer: FeePayerSigner,
    currentMlDsaSecretKey: Uint8Array,
    newMlDsaPublicKey: Uint8Array,
  ): Promise<SubmittedTxResult> {
    const op = this.contract.call("rotate_pq_root", xdr.ScVal.scvBytes(newMlDsaPublicKey));
    return this.invokeWithVaultAuth(payer, op, { kind: "master", mlDsaSecretKey: currentMlDsaSecretKey });
  }

  /**
   * Configures the BN254 Groth16 blind-policy verifier on-chain. Requires master ML-DSA auth.
   * Struct map keys are strictly alphabetical: `alpha_g1`, `beta_g2`, `delta_g2`, `gamma_g2`, `ic`.
   */
  async setBlindPolicy(
    payer: FeePayerSigner,
    mlDsaSecretKey: Uint8Array,
    params: { policyRoot: Uint8Array; vk: SerializedGroth16Vk; enabled: boolean; dailyLimit?: bigint },
  ): Promise<SubmittedTxResult> {
    if (params.policyRoot.length !== 32) {
      throw new RangeError(`Expected 32-byte policyRoot, got ${params.policyRoot.length}`);
    }
    if (params.vk.ic.length !== 6) {
      throw new RangeError(`Expected Groth16 VK with 6 IC points, got ${params.vk.ic.length}`);
    }
    const vkMap = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("alpha_g1"),
        val: xdr.ScVal.scvBytes(params.vk.alpha_g1),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("beta_g2"),
        val: xdr.ScVal.scvBytes(params.vk.beta_g2),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("delta_g2"),
        val: xdr.ScVal.scvBytes(params.vk.delta_g2),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("gamma_g2"),
        val: xdr.ScVal.scvBytes(params.vk.gamma_g2),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("ic"),
        val: xdr.ScVal.scvVec(params.vk.ic.map((pt) => xdr.ScVal.scvBytes(pt))),
      }),
    ]);

    const op = this.contract.call(
      "set_blind_policy",
      xdr.ScVal.scvBytes(params.policyRoot),
      vkMap,
      xdr.ScVal.scvBool(params.enabled),
      nativeToScVal(params.dailyLimit ?? 0n, { type: "i128" }),
    );
    return this.invokeWithVaultAuth(payer, op, { kind: "master", mlDsaSecretKey });
  }

  /**
   * Executes a SAC `transfer(from: vaultId, to, amount)` authorized by a BN254 Groth16 blind policy proof.
   */
  async executeZkBlindPayout(
    payer: FeePayerSigner,
    params: {
      tokenContractId: string;
      recipient: string;
      amount: bigint;
      tree: BlindPolicyTree;
      ruleIndex: number;
      wasmUrl: string;
      zkeyUrl: string;
    },
  ): Promise<SubmittedTxResult & { zkProof: SerializedGroth16Proof; proveTimeMs: number }> {
    const token = new Contract(params.tokenContractId);
    const op = token.call(
      "transfer",
      Address.fromString(this.vaultId).toScVal(),
      Address.fromString(params.recipient).toScVal(),
      nativeToScVal(params.amount, { type: "i128" }),
    );
    const res = await this.invokeWithVaultAuth(payer, op, {
      kind: "zk",
      tree: params.tree,
      ruleIndex: params.ruleIndex,
      amount: params.amount,
      wasmUrl: params.wasmUrl,
      zkeyUrl: params.zkeyUrl,
    });
    if (!res.zkProof || res.proveTimeMs === undefined) {
      throw new Error("Expected ZK blind policy proof from vault authorization step");
    }
    return { ...res, zkProof: res.zkProof, proveTimeMs: res.proveTimeMs };
  }

  /**
   * Configures the vault's Quantum Canary circuit breaker. Requires ML-DSA-65 master auth.
   */
  async configureQuantumCanary(
    payer: FeePayerSigner,
    mlDsaSecretKey: Uint8Array,
    params: { canaryPk: Uint8Array; bountyToken: string; bountyAmount: bigint },
  ): Promise<SubmittedTxResult> {
    if (params.canaryPk.length !== 32) {
      throw new RangeError(`Expected 32-byte canaryPk, got ${params.canaryPk.length}`);
    }
    const op = this.contract.call(
      "configure_quantum_canary",
      xdr.ScVal.scvBytes(params.canaryPk),
      Address.fromString(params.bountyToken).toScVal(),
      nativeToScVal(params.bountyAmount, { type: "i128" }),
    );
    return this.invokeWithVaultAuth(payer, op, { kind: "master", mlDsaSecretKey });
  }

  /**
   * Permissionlessly trips this vault's Quantum Canary with an Ed25519 signature over `CANARY_DOMAIN_MSG`.
   */
  async tripQuantumCanary(
    payer: FeePayerSigner,
    claimant: string,
    signature64: Uint8Array,
  ): Promise<SubmittedTxResult> {
    if (signature64.length !== 64) {
      throw new RangeError(`Expected 64-byte Ed25519 canary signature, got ${signature64.length}`);
    }
    const payerPub = getPayerPublicKey(payer);
    const account = await this.server.getAccount(payerPub);

    const tx = new TransactionBuilder(account, {
      fee: "300000",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(
        this.contract.call(
          "trip_quantum_canary",
          Address.fromString(claimant).toScVal(),
          xdr.ScVal.scvBytes(signature64),
        ),
      )
      .setTimeout(60)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (!StellarRpc.Api.isSimulationSuccess(sim)) {
      throw new Error(formatSimulationError(sim, this.vaultId));
    }
    const assembled = StellarRpc.assembleTransaction(tx, sim).build();
    return signAndSendTx(this.server, assembled, payer, this.networkPassphrase);
  }

  /**
   * Attempts a vault admin call signed by a delegated signer — expected to fail on-chain
   * with `SelfCallRequiresMaster (#14)` (used by the Red-Team Proof Lab).
   */
  async attemptDelegateAdminEscalation(
    payer: FeePayerSigner,
    delegateKeypair: Keypair,
  ): Promise<SubmittedTxResult> {
    const op = this.contract.call("set_frozen", xdr.ScVal.scvBool(false));
    return this.invokeWithVaultAuth(payer, op, { kind: "delegate", delegateKeypair });
  }
}

/**
 * Typed client for `BellVaultFactory` (1-click deterministic deployment of quantum-safe vaults).
 */
export class BellVaultFactoryClient {
  public readonly server: StellarRpc.Server;
  public readonly contract: Contract;
  public readonly factoryId: string;
  public readonly networkPassphrase: string;

  constructor(
    factoryId: string,
    rpcUrl: string = TESTNET_RPC_URL,
    networkPassphrase: string = TESTNET_PASSPHRASE,
  ) {
    this.factoryId = factoryId;
    this.networkPassphrase = networkPassphrase;
    this.server = new StellarRpc.Server(rpcUrl);
    this.contract = new Contract(factoryId);
  }

  private async simulateRead<T>(operation: xdr.Operation): Promise<T> {
    const dummy = new Account(READONLY_DUMMY_PUBLIC, "0");
    const tx = new TransactionBuilder(dummy, {
      fee: "100000",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(operation)
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (!StellarRpc.Api.isSimulationSuccess(sim) || !sim.result) {
      throw new Error(StellarRpc.Api.isSimulationError(sim) ? sim.error : "Factory simulation failed");
    }
    return scValToNative(sim.result.retval) as T;
  }

  async version(): Promise<number> {
    return Number(await this.simulateRead(this.contract.call("version")));
  }

  async globalCanaryPk(): Promise<Uint8Array> {
    const raw = await this.simulateRead<Uint8Array>(this.contract.call("global_canary_pk"));
    return new Uint8Array(raw);
  }

  async isQuantumEmergency(): Promise<boolean> {
    return Boolean(await this.simulateRead(this.contract.call("is_quantum_emergency")));
  }

  /**
   * Permissionlessly trips the factory's global Q-Day canary across all deployed vaults.
   */
  async tripGlobalCanary(
    payer: FeePayerSigner,
    signature64: Uint8Array,
  ): Promise<SubmittedTxResult> {
    if (signature64.length !== 64) {
      throw new RangeError(`Expected 64-byte Ed25519 global canary signature, got ${signature64.length}`);
    }
    const payerPub = getPayerPublicKey(payer);
    const account = await this.server.getAccount(payerPub);

    const tx = new TransactionBuilder(account, {
      fee: "300000",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call("trip_global_canary", xdr.ScVal.scvBytes(signature64)))
      .setTimeout(60)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (!StellarRpc.Api.isSimulationSuccess(sim)) {
      throw new Error(formatFactorySimulationError(sim));
    }
    const assembled = StellarRpc.assembleTransaction(tx, sim).build();
    return signAndSendTx(this.server, assembled, payer, this.networkPassphrase);
  }

  async listVaults(): Promise<string[]> {
    const rows = await this.simulateRead<string[]>(this.contract.call("list_vaults"));
    return rows.map(String);
  }

  async deployVault(
    payer: FeePayerSigner,
    salt32: Uint8Array,
    mlDsaPublicKey1952: Uint8Array,
  ): Promise<SubmittedTxResult & { vaultId: string }> {
    const payerPub = getPayerPublicKey(payer);
    const account = await this.server.getAccount(payerPub);

    const tx = new TransactionBuilder(account, {
      fee: "500000",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(
        this.contract.call(
          "deploy_vault",
          xdr.ScVal.scvBytes(salt32),
          xdr.ScVal.scvBytes(mlDsaPublicKey1952),
        ),
      )
      .setTimeout(60)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (!StellarRpc.Api.isSimulationSuccess(sim)) {
      throw new Error(StellarRpc.Api.isSimulationError(sim) ? sim.error : "deploy_vault simulation failed");
    }

    const assembled = StellarRpc.assembleTransaction(tx, sim).build();
    const res = await signAndSendTx(this.server, assembled, payer, this.networkPassphrase);
    return { ...res, vaultId: String(res.returnValue) };
  }
}

# BellVault v2 — The Full Orbit Trinity on Stellar Protocol 30

> **One Soroban `__check_auth` smart account uniting the three 2026 Stellar pillars: Protocol 30 CAP-84 `W…` Virtual IBANs (2⁶⁴ memo-less deposit addresses), Protocol 25 BN254 Groth16 + Poseidon Blind Spending Policies (zero vendors or caps leaked on-chain), and Protocol 30 CAP-87 FIPS 204 ML-DSA-65 post-quantum custody backed by a live on-chain Quantum Canary circuit breaker.**

Built for **Stellar Hacks: Full Orbit (2026 Year in Review)** against **Protocol 30 ("Bell")**, `soroban-sdk 30.0.0`, `stellar-cli 30.0.1`, and `@stellar/stellar-sdk 17.4.0`.

---

## Why BellVault v2 (The Full Orbit Trinity)

In 2026, monthly payment volume on Stellar grew 10× to $18.5B/month and tokenized real-world assets surpassed $5B. Yet businesses, payment processors, marketplaces, and cross-border treasuries settling USDC/XLM on Soroban still hit three walls: memo-less reconciliation at scale, confidential treasury policy enforcement without exposing vendor lists and caps on public block explorers, and an irreversible quantum-safe failover path that preserves customer deposit addresses when Q-Day arrives.

**BellVault v2 fuses four 2026 Stellar primitives inside ONE `__check_auth` contract with zero database dependencies and zero committed secrets:**

1. **Protocol 30 "Bell" — CAP-84 `W…` Virtual IBANs:** One deployed `BellVault` contract deterministically derives 18 quintillion (`2⁶⁴`) memo-less `W…` muxed contract addresses (`StrKey.encodeMuxedContract`). Incoming transfers emit `to_muxed_id` in immutable ledger events with **CAP-88** close timestamps; `@bellvault/sdk` reconciles every deposit directly from Stellar RPC `getEvents` with zero database.
2. **Protocol 25 "X-Ray" — BN254 Groth16 + Poseidon Blind Spending Policies:** Confidential vendor allowlists and per-tx spending caps sit inside a depth-4 Poseidon Merkle tree committed only as a 32-byte `policy_root`. Authorized payouts submit a 256-byte Groth16 proof (`pi_a` 64B, `pi_b` 128B, `pi_c` 64B) verified natively inside `__check_auth` via `env.crypto().bn254().pairing_check` — **zero vendors or caps revealed on Stellar Expert**.
3. **Protocol 30 "Bell" — CAP-87 ML-DSA-65 + Live On-Chain Quantum Canary Circuit Breaker:** Master governance (freeze/unfreeze, unlimited sweeps even while frozen, delegate/pocket/policy management, contract upgrades, key rotation) verifies 3,309-byte FIPS 204 ML-DSA-65 signatures (`1,952`-byte public key, domain context `b"bellvault-p30-v1"`) natively via `env.crypto().ml_dsa_65_verify`. A permissionless Ed25519 Quantum Canary + bounty (both per-vault via `b"BELLVAULT-QDAY-CANARY-V1"` and factory-global via `b"BELLVAULT-GLOBAL-QDAY-CANARY-V1"`) permanently kills **both** Ed25519/CAP-71 delegates *and* BN254 Groth16 ZK proofs (`QuantumEmergencyPqOnly #16`) the exact ledger Q-Day arrives — leaving only FIPS 204 ML-DSA-65 active without breaking any `W…` deposit address.
4. **Protocol 27 "Zipper" — CAP-71 Delegated Auth & Policy Engine:** Direct `SAC.transfer` payouts invoke `bellvault.__check_auth`, enforcing strict `DelegateCredential::Ed25519` vs `DelegateCredential::Cap71` isolation, batch-split transfer accumulation across all `auth_contexts`, CAP-88 same-second-safe rolling 24h windows, token/recipient allowlists (including muxed `W…`/`M…` destinations), and admin self-call blocking (`SelfCallRequiresMaster #14`).

---

## Architecture

```text
  ANY STELLAR WALLET / PAYER / BROWSER SANDBOX
         │
         │  1. Pillar 1 · CAP-84 W… deposit (zero memo, C_VAULT + u64 muxed_id)
         ▼
  ┌─────────────────────────────────────────────────────────────────────────┐
  │  STELLAR PROTOCOL 30 LEDGER (Testnet · Protocols 25 / 27 / 30)          │
  │                                                                         │
  │  ┌──────────────────────┐   emits ["transfer", from, C_VAULT]           │
  │  │ XLM / USDC SAC Token │──► { amount: i128, to_muxed_id: u64 }         │
  │  └──────────┬───────────┘     + CAP-88 closeTime                        │
  │             │                                         │                 │
  │  2. Outgoing│ SAC.transfer(from: C_VAULT, to, amount) │ 3. RPC getEvents│
  │     invokes │ native host __check_auth()              ▼                 │
  │             ▼                                 ┌───────────────────┐     │
  │  ┌───────────────────────────────────────┐    │ @bellvault/sdk    │     │
  │  │ BellVault Custom Account (C_VAULT)    │◄───│ - W… codec        │     │
  │  │  ├─ Pillar 1: CAP-84 Pocket Registry  │    │ - snarkjs Groth16 │     │
  │  │  ├─ Pillar 2: BN254 Groth16 Verifier  │    │ - ML-DSA-65 auth  │     │
  │  │  │   (pairing_check · blind policy)   │    │ - RPC reconciler  │     │
  │  │  ├─ Pillar 3: ML-DSA-65 Root +        │    └─────────┬─────────┘     │
  │  │  │   Quantum Canary (#16 kills Ed25519│              │               │
  │  │  │   & BN254 ZK; PQ root survives)    │              ▼               │
  │  │  └─ CAP-71 / Ed25519 Policy Engine    │    ┌───────────────────┐     │
  │  └───────────────────────────────────────┘    │ apps/web (Next.js)│     │
  │             ▲                                 │ - Virtual IBANs   │     │
  │  deployed   │ deploy_vault(bound_salt)        │ - Blind Policy    │     │
  │  ┌──────────┴───────────┐  global Q-Day flag  │ - 60s Proof Lab   │     │
  │  │ BellVaultFactory v2  │◄────────────────────│   (6 live proofs) │     │
  │  └──────────────────────┘  trip_global_canary └───────────────────┘     │
  └─────────────────────────────────────────────────────────────────────────┘
```

---

## Live Stellar Protocol 30 Testnet Deployments & All 6 Verifiable Proofs

Every contract ID, hash, and metric below is copied verbatim from [`packages/sdk/src/deployments.testnet.json`](packages/sdk/src/deployments.testnet.json) (`version: 2`, deployed `2026-12-20T21:20:43.170Z` on `https://soroban-testnet.stellar.org`):

### Deployed Contracts & Parameters

| Artifact | Value | Explorer |
|---|---|---|
| **BellVaultFactory (v2)** | `CCEHSESZRVK3MI4C77ZDCX7TWT7L6ZDJTT3OQMPPR3KLUHOCIKY6MUK3` | [View Contract](https://stellar.expert/explorer/testnet/contract/CCEHSESZRVK3MI4C77ZDCX7TWT7L6ZDJTT3OQMPPR3KLUHOCIKY6MUK3) |
| **Pre-Seeded Demo BellVault** | `CAVAV3OAE5C67G365BSSDHP6WBFY6YFCY5D3ABQHVNUVEZOYENDCCXXN` | [View Contract](https://stellar.expert/explorer/testnet/contract/CAVAV3OAE5C67G365BSSDHP6WBFY6YFCY5D3ABQHVNUVEZOYENDCCXXN) |
| **Canary-Tripped Q-Day Proof Vault** | `CC7YJDHJ4T4677RXPC645VUDVPTJCKEMZXZAYLOSEDSHZ77FUEWLH5JT` | [View Contract](https://stellar.expert/explorer/testnet/contract/CC7YJDHJ4T4677RXPC645VUDVPTJCKEMZXZAYLOSEDSHZ77FUEWLH5JT) |
| **Native XLM SAC (Testnet)** | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | [View Contract](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |
| **BellVault WASM Hash** | `176f27d6919aa164e65c116c306a5bfec8257dbed7ecaa517ae0652de06fb9a4` | — |
| **Demo Virtual IBAN (`#1042`)** | `WAVAV3OAE5C67G365BSSDHP6WBFY6YFCY5D3ABQHVNUVEZOYENDCCAAAAAAAAAAECJNJK` | — |
| **Demo Blind Policy Root (Poseidon)** | `032ad5be86a8415a3542f1eafdbfef0e8b7dc6367ebfe36f698ea2b4975f7c22` | — |
| **Demo PQ Root Prefix (ML-DSA-65)** | `88ff394f19524a80ec9fd9822202fd83cf751bb158f1d54a9b2dab56f8884c29` | — |
| **Global Canary Ed25519 PK** | `52301965671b5b43651da7982cf02d35724d7c77f2f34306a1695d8f8d310476` | — |
| **Demo Vault Canary Ed25519 PK** | `dc80bc2da9678aad8b04ca5292f0e0431c6a98056f111e3a1ebeb9dda72d87e5` | — |
| **Demo Vendor Address** | `GADS7ORFEAPKBSZXIWZOQQWZHW22YN33GDKKTXZE4TMGN6SUU4ERVKBA` | — |
| **Demo Ops Bot Address** | `GBENA54UOTDYJ2BWFQSQWU242XMVXEJQO3XFHC747FU2LRSYERXYA76D` | — |
| **Recorded ZK Prove Time** | `580 ms` | — |

### Setup & All 6 Verifiable On-Chain Proofs

| Proof / Step | On-Chain Tx Hash / Result | Explorer Link |
|---|---|---|
| **Setup — Factory Deploy Demo Vault** | `b12e47e46dea6d768b8ebef959155e42aec17b3f9d37b9edd001fa2296daeaf6` | [View Tx](https://stellar.expert/explorer/testnet/tx/b12e47e46dea6d768b8ebef959155e42aec17b3f9d37b9edd001fa2296daeaf6) |
| **Setup — Set Blind Policy Root & Groth16 VK** | `82766ace94338f38f5250a7bfa559e2a2fb68fe9b1d20e6a2bd16d54b3aa767b` | [View Tx](https://stellar.expert/explorer/testnet/tx/82766ace94338f38f5250a7bfa559e2a2fb68fe9b1d20e6a2bd16d54b3aa767b) |
| **Setup — Configure Vault Quantum Canary** | `43208c5355786bd1bb0b41254f9db35ecd4373bb8934a285622c72527f508efe` | [View Tx](https://stellar.expert/explorer/testnet/tx/43208c5355786bd1bb0b41254f9db35ecd4373bb8934a285622c72527f508efe) |
| **Proof 1 — Zero-Memo CAP-84 `W…` Deposit** | `bc68c2fd1431ec751158096562d92768be1a57caa36c35a60562ffbab1171f29` | [View Tx](https://stellar.expert/explorer/testnet/tx/bc68c2fd1431ec751158096562d92768be1a57caa36c35a60562ffbab1171f29) |
| **Proof 1b — Second CAP-84 `W…` Deposit** | `49775bc5de3f9ce4f9db01a098bb7210285a96dcb6cb8dd6af1cae52fec85bb4` | [View Tx](https://stellar.expert/explorer/testnet/tx/49775bc5de3f9ce4f9db01a098bb7210285a96dcb6cb8dd6af1cae52fec85bb4) |
| **Proof 2 — Allowed Delegated Payout** | `3517e894b632a9251b6b2e17a2e77532cc263ac9ed91abd68a218ee1a13e5b90` | [View Tx](https://stellar.expert/explorer/testnet/tx/3517e894b632a9251b6b2e17a2e77532cc263ac9ed91abd68a218ee1a13e5b90) |
| **Proof 3 — On-Chain `__check_auth` Attack Blocks** | `PerTxLimitExceeded (#11)`, `RecipientNotAllowed (#9)`, `SelfCallRequiresMaster (#14)` | Reproducible live via `pnpm verify:testnet` & 60s Proof Lab |
| **Proof 4a — 3,309B FIPS 204 ML-DSA-65 Freeze** | `55cdc22adb0134acccc740881d1230e914e99b6be2c74365ca78fd20518ac2eb` | [View Tx](https://stellar.expert/explorer/testnet/tx/55cdc22adb0134acccc740881d1230e914e99b6be2c74365ca78fd20518ac2eb) |
| **Proof 4b — 3,309B ML-DSA-65 Sweep (While Frozen)** | `70894639d15190eaeea3e898a2f42b42f98caa83198ba806f0875c6fca4cb396` | [View Tx](https://stellar.expert/explorer/testnet/tx/70894639d15190eaeea3e898a2f42b42f98caa83198ba806f0875c6fca4cb396) |
| **Proof 4c — 3,309B ML-DSA-65 Unfreeze** | `632a0ce5eaa671de82e1ed5f20923d5deba18ec98a334bf76c7f44497f0a0f8b` | [View Tx](https://stellar.expert/explorer/testnet/tx/632a0ce5eaa671de82e1ed5f20923d5deba18ec98a334bf76c7f44497f0a0f8b) |
| **Proof 5 — BN254 Groth16 Blind Policy Payout** (`580 ms` prove) | `3b29f9eca438a8350f7bc19944bd84ef6d0150c0bc408dc5bf6f737375801adb` | [View Tx](https://stellar.expert/explorer/testnet/tx/3b29f9eca438a8350f7bc19944bd84ef6d0150c0bc408dc5bf6f737375801adb) |
| **Proof 6a — Deploy Dedicated Canary Drill Vault** | `64e176a114a32baef2593d48cc5ea2cca705544b90b95439bc2fa9eb3f385c0d` | [View Tx](https://stellar.expert/explorer/testnet/tx/64e176a114a32baef2593d48cc5ea2cca705544b90b95439bc2fa9eb3f385c0d) |
| **Proof 6b — Trip Live Quantum Canary Circuit Breaker** | `75072c8b275f958f2c10d1db41a70b4d75014aa162b101b35406e27f1adffba9` | [View Tx](https://stellar.expert/explorer/testnet/tx/75072c8b275f958f2c10d1db41a70b4d75014aa162b101b35406e27f1adffba9) |
| **Proof 6c — Post-Canary Rejections** | `QuantumEmergencyPqOnly (#16)` on **both** Ed25519 delegate & BN254 Groth16 proof | Reproducible live via `pnpm verify:testnet` & 60s Proof Lab |
| **Proof 6d — ML-DSA-65 Q-Day Survival Sweep** | `46ff011c1877c5bc2ad81f860929891242724f58ea422704dee7222a9d35abb4` | [View Tx](https://stellar.expert/explorer/testnet/tx/46ff011c1877c5bc2ad81f860929891242724f58ea422704dee7222a9d35abb4) |

---

## How to Run (Zero Secrets, Zero Database)

### Prerequisites
- **Node.js `>= 22.12`** and **`pnpm`**
- Optional (only to rebuild/test Soroban Rust contracts): **Rust** with `wasm32v1-none` target and **Stellar CLI `30.0.1`**

### 1. Start the Web Console (One Command)
```bash
pnpm install && pnpm dev
```
Open **[http://localhost:3000](http://localhost:3000)** to inspect the live pre-seeded v2 vault (`CAVAV3OAE…CCXXN`) directly from Stellar Testnet RPC, or click **"Launch Sandbox Vault"** to spin up your own Friendbot-funded vault and run all 6 proofs in-browser (no browser extension or manual funding required).

### 2. Full Verification Suite
```bash
cargo test --workspace     # 24 Rust tests (23 bellvault + 1 bellvault-factory)
stellar contract build     # Builds bellvault.wasm + bellvault_factory.wasm
pnpm test                  # 14 @bellvault/sdk Vitest tests across 4 files (incl. bit-for-bit zk_test_vector.json & real snarkjs Groth16 proof)
pnpm build                 # Builds @bellvault/sdk + Next.js 15 production bundle
pnpm verify:testnet        # Runs all 6 live Protocol 25/27/30 flows on Stellar Testnet
```

### 3. Optional: Rebuild Circom 2 Circuit & Groth16 Artifacts
```bash
pnpm build:zk              # Recompiles circuits/blind_policy.circom -> apps/web/public/zk/ & circuits/zk_test_vector.json
```

---

## Repository Structure

```text
├── circuits/
│   ├── blind_policy.circom        # Depth-4 Poseidon Merkle blind spending policy circuit
│   ├── build-circuit.mjs          # Compiles circuit, exports .wasm/.zkey/vk & zk_test_vector.json
│   └── zk_test_vector.json        # Cross-platform Rust <-> TypeScript BN254 Groth16 test vector
├── contracts/
│   ├── bellvault/                 # Soroban Protocol 30 smart account (23 tests: auth, zk, canary, policy)
│   └── factory/                   # Front-run-resistant BellVaultFactory v2 + global canary (1 test)
├── packages/
│   └── sdk/                       # @bellvault/sdk (CAP-84 W… codec, ML-DSA-65, BN254 Groth16, RPC reconciler; 14 Vitest tests)
├── apps/
│   └── web/
│       ├── public/zk/             # Browser-served blind_policy.wasm, blind_policy_final.zkey, verification_key.json
│       └── src/                   # Next.js 15 App Router Treasury Console & 60s 6-Proof Red-Team Lab
├── scripts/
│   ├── deploy-testnet.ts          # Builds, uploads, deploys factory v2 + demo vault, records all 6 proofs
│   └── verify-testnet.ts          # Permissionless end-to-end live Protocol 25/27/30 Testnet verifier
└── docs/
    └── designs/                   # Approved architecture & design specification
```

---

## Honest Scope & Limitations

- **Unaudited Testnet Preview:** BellVault's smart-account contracts (`contracts/bellvault`, `contracts/factory`) are an unaudited Protocol 30 Testnet build and have not undergone an external third-party security audit. Do not use with real mainnet funds prior to formal audit.
- **Hackathon Groth16 Setup:** `circuits/build-circuit.mjs` uses deterministic hackathon beacon constants for the Powers of Tau step and `snarkjs.zKey.newZKey` (which uses `snarkjs`'s internal CSPRNG) for Phase 2. Production deployments MUST replace this with an auditable multi-party trusted setup ceremony.
- **Permissionless Quantum Canary Bounty Trade-off:** `trip_quantum_canary` is intentionally permissionless so anyone holding the broken Ed25519 canary signature can lock the vault immediately. A mempool observer could front-run the transaction and substitute their own `claimant` address to capture the bounty, though the permanent `QuantumEmergencyPqOnly (#16)` lockdown invariant still holds unconditionally.
- **RPC Event Retention:** Stateless reconciliation reads directly from Soroban RPC `getEvents` (clamped safely to recent ledgers). Production deployments requiring multi-month historical accounting should pair `@bellvault/sdk` with a persistent indexer such as Galexie or Mercury.
- **CAP-71 Client Support:** The smart contract enforces both `DelegateCredential::Ed25519` and native Protocol 27 `DelegateCredential::Cap71` (`env.custom_account().delegate_auth`) with strict credential-mode isolation. The interactive browser sandbox runs `Ed25519`, `ZkBlindPolicy`, and `MasterMlDsa65` live on Testnet, while CAP-71 credential isolation is verified in Rust unit tests.

## License

MIT

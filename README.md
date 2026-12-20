<p align="center">
  <img src="docs/brand/detent-lockup-dark.svg" alt="Detent — Post-Quantum Treasury on Stellar Protocol 30" width="760" />
</p>

<p align="center">
  <strong>One Soroban smart account uniting CAP-84 <code>W…</code> Virtual IBANs, Protocol 25 BN254 Groth16 Blind Spending Policies, and CAP-87 FIPS 204 ML-DSA-65 post-quantum custody backed by a live on-chain Quantum Canary circuit breaker.</strong>
</p>

<p align="center">
  Built for <strong>Stellar Hacks: Full Orbit (2026 Year in Review)</strong> · Protocol 30 (&quot;Bell&quot;) · <code>soroban-sdk 30.0.0</code> · <code>stellar-cli 30.0.1</code> · <code>@stellar/stellar-sdk 17.4.0</code>
</p>

---

<p align="center">
  <img src="docs/screenshots/detent-console-hero.png" alt="Detent Treasury Console" width="900" />
</p>

---

## Why We Built Detent & What Problem It Solves

In 2026, monthly payment volume on Stellar grew 10× to **$18.5B/month** and tokenized real-world assets surpassed **$5B**. Yet CFOs, payment processors, marketplaces, and cross-border treasuries settling USDC and XLM on public ledgers still hit three operational failures:

1. **Memo-Drop Reconciliation Failures:** Sharing one treasury address forces every bank, wallet, exchange, and AI agent to attach a fragile text memo. One omitted memo breaks reconciliation and strands customer funds in support queues.
2. **Public Policy & Vendor Leakage:** Smart-account treasuries store allowlists and per-transaction caps in plaintext contract storage. Competitors, scrapers, and attackers can read every supplier relationship and spending threshold straight from Stellar Expert.
3. **Catastrophic Q-Day Migration:** Moving corporate custody off Ed25519 when quantum threats arrive normally requires rotating every customer deposit address and redeploying accounts under panic conditions.

**Detent** (built on the **BellVault v2** Soroban core) solves all three inside one `__check_auth` smart account — with **zero backend database** and **zero required secrets**.

---

## Why Detent Can Only Exist on Stellar 2026

Detent fuses four protocol upgrades that landed on Stellar during 2026 into a single working treasury system:

| Protocol Upgrade | Primitive Used in Detent | Concrete Security / Product Job |
|---|---|---|
| **Protocol 30 &quot;Bell&quot; (CAP-84)** | Muxed Contract Addresses (`W…`) | One vault contract deterministically derives `2⁶⁴` memo-less deposit addresses (`32B contract hash + 8B u64 ID`). Incoming transfers emit `to_muxed_id` in immutable events; `@bellvault/sdk` reconciles every deposit directly from Soroban RPC `getEvents`. |
| **Protocol 25 &quot;X-Ray&quot;** | BN254 Pairing + Poseidon Host Functions | Confidential vendor allowlists and per-tx caps live in a depth-4 Poseidon Merkle tree committed on-chain as one opaque 32-byte `policy_root`. Payouts submit a 256-byte Groth16 proof verified natively via `env.crypto().bn254().pairing_check` inside `__check_auth`. |
| **Protocol 30 &quot;Bell&quot; (CAP-87)** | Native FIPS 204 ML-DSA-65 | Master governance (freeze/unfreeze, emergency sweeps even while frozen, delegate/pocket/policy management, upgrades, key rotation) verifies 3,309-byte lattice signatures (`1,952B` PK, domain context `b"bellvault-p30-v1"`) natively via `env.crypto().ml_dsa_65_verify`. |
| **Protocol 27 &quot;Zipper&quot; (CAP-71) &amp; Protocol 28 (CAP-88)** | Delegated Auth &amp; Timestamp Safety | Daily ops bots run strict `DelegateCredential::Ed25519` vs `DelegateCredential::Cap71` policies with batch-split transfer accumulation, CAP-88 same-second-safe rolling 24-hour windows, and self-call admin blocking (`SelfCallRequiresMaster #14`). |

### The Quantum Canary Circuit Breaker (Fail-Safe Detent)

A **detent** is a mechanical catch that snaps a mechanism into a fail-safe locked position. Both individual vaults (`b"BELLVAULT-QDAY-CANARY-V1"`) and `BellVaultFactory v2` (`b"BELLVAULT-GLOBAL-QDAY-CANARY-V1"`) expose a permissionless **Quantum Canary** armed with a live XLM bounty:

- Anyone who presents a valid Ed25519 signature from the canary key permanently flips `is_quantum_emergency = true`.
- The vault immediately and irreversibly rejects **both** `DelegateEd25519`, `DelegateCap71`, **and** `ZkBlindPolicy` (since BN254 pairings are not post-quantum safe) with `QuantumEmergencyPqOnly (#16)`.
- The **3,309-byte FIPS 204 ML-DSA-65 master root** survives untouched — and every existing `W…` customer deposit address keeps receiving funds.

---

## Architecture

<p align="center">
  <img src="diagrams/detent-architecture.png" alt="Detent Architecture Diagram" width="900" />
</p>

- Source Mermaid: [`diagrams/detent-architecture.mmd`](diagrams/detent-architecture.mmd)
- Crisp Vector SVG: [`diagrams/detent-architecture.svg`](diagrams/detent-architecture.svg)
- Editable Scene: [`diagrams/detent-architecture.excalidraw`](diagrams/detent-architecture.excalidraw) *(open via File → Open on excalidraw.com to edit boxes and arrows)*

---

## Console Tour

- **Virtual IBANs (`W…`):** Derive any `0 .. 2⁶⁴-1` deposit address + QR code, register labeled pockets on-chain (ML-DSA-65 signed), pay via Friendbot sandbox or Varial/Freighter, and reconcile live from Soroban RPC `getEvents`.
- **Delegated Policies:** Inspect active ops bots, rolling 24-hour CAP-88-safe spend bars, vendor allowlists, emergency freeze/unfreeze, and delegate revocation.
- **ZK Blind Policy Studio:** Compare private browser-only vendor/cap rules side-by-side with the opaque 32-byte `policyRoot` on Stellar Expert, then generate live 256-byte BN254 Groth16 proofs in-browser (including local witness failure on over-cap payouts).
- **60s Red-Team Lab:** Launch a fresh Friendbot-funded personal vault in one click and run all 6 live Protocol 30/27/25 proofs directly from the browser — with results pinned across tab switches.
- **Protocol Inspector:** Decode raw 40-byte CAP-84 `W…` StrKey payloads, inspect live Quantum Canary state and ML-DSA-65 key bytes, review the 3-layer crypto spec, and jump directly to every verified Stellar Expert contract and transaction.

<p align="center">
  <img src="docs/screenshots/detent-redteam-lab.png" alt="Detent 60-Second Full Orbit Live Testnet Proof Lab" width="900" />
</p>

---

## Live Stellar Protocol 30 Testnet Deployments & Verifiable Proofs

Copied verbatim from [`packages/sdk/src/deployments.testnet.json`](packages/sdk/src/deployments.testnet.json) (`version: 2`, deployed on `https://soroban-testnet.stellar.org`):

### Deployed Contracts & Parameters

| Artifact | Value | Explorer |
|---|---|---|
| **BellVaultFactory (v2)** | `CCEHSESZRVK3MI4C77ZDCX7TWT7L6ZDJTT3OQMPPR3KLUHOCIKY6MUK3` | [View Contract](https://stellar.expert/explorer/testnet/contract/CCEHSESZRVK3MI4C77ZDCX7TWT7L6ZDJTT3OQMPPR3KLUHOCIKY6MUK3) |
| **Pre-Seeded Demo Vault** | `CAVAV3OAE5C67G365BSSDHP6WBFY6YFCY5D3ABQHVNUVEZOYENDCCXXN` | [View Contract](https://stellar.expert/explorer/testnet/contract/CAVAV3OAE5C67G365BSSDHP6WBFY6YFCY5D3ABQHVNUVEZOYENDCCXXN) |
| **Canary-Tripped Q-Day Proof Vault** | `CC7YJDHJ4T4677RXPC645VUDVPTJCKEMZXZAYLOSEDSHZ77FUEWLH5JT` | [View Contract](https://stellar.expert/explorer/testnet/contract/CC7YJDHJ4T4677RXPC645VUDVPTJCKEMZXZAYLOSEDSHZ77FUEWLH5JT) |
| **Native XLM SAC (Testnet)** | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | [View Contract](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |
| **BellVault WASM Hash** | `176f27d6919aa164e65c116c306a5bfec8257dbed7ecaa517ae0652de06fb9a4` | — |
| **Demo Virtual IBAN (`#1042`)** | `WAVAV3OAE5C67G365BSSDHP6WBFY6YFCY5D3ABQHVNUVEZOYENDCCAAAAAAAAAAECJNJK` | — |
| **Demo Blind Policy Root (Poseidon)** | `032ad5be86a8415a3542f1eafdbfef0e8b7dc6367ebfe36f698ea2b4975f7c22` | — |
| **Demo PQ Root Prefix (ML-DSA-65)** | `88ff394f19524a80ec9fd9822202fd83cf751bb158f1d54a9b2dab56f8884c29` | — |
| **Global Canary Ed25519 PK** | `52301965671b5b43651da7982cf02d35724d7c77f2f34306a1695d8f8d310476` | — |
| **Demo Vault Canary Ed25519 PK** | `dc80bc2da9678aad8b04ca5292f0e0431c6a98056f111e3a1ebeb9dda72d87e5` | — |
| **Recorded ZK Prove Time** | `580 ms` | — |

### Setup & All 6 Verified On-Chain Proofs

| Proof / Step | On-Chain Tx Hash / Result | Explorer Link |
|---|---|---|
| **Setup — Factory Deploy Demo Vault** | `b12e47e46dea6d768b8ebef959155e42aec17b3f9d37b9edd001fa2296daeaf6` | [View Tx](https://stellar.expert/explorer/testnet/tx/b12e47e46dea6d768b8ebef959155e42aec17b3f9d37b9edd001fa2296daeaf6) |
| **Setup — Set Blind Policy Root & Groth16 VK** | `82766ace94338f38f5250a7bfa559e2a2fb68fe9b1d20e6a2bd16d54b3aa767b` | [View Tx](https://stellar.expert/explorer/testnet/tx/82766ace94338f38f5250a7bfa559e2a2fb68fe9b1d20e6a2bd16d54b3aa767b) |
| **Setup — Configure Vault Quantum Canary** | `43208c5355786bd1bb0b41254f9db35ecd4373bb8934a285622c72527f508efe` | [View Tx](https://stellar.expert/explorer/testnet/tx/43208c5355786bd1bb0b41254f9db35ecd4373bb8934a285622c72527f508efe) |
| **Proof 1 — Zero-Memo CAP-84 `W…` Deposit** | `bc68c2fd1431ec751158096562d92768be1a57caa36c35a60562ffbab1171f29` | [View Tx](https://stellar.expert/explorer/testnet/tx/bc68c2fd1431ec751158096562d92768be1a57caa36c35a60562ffbab1171f29) |
| **Proof 1b — Second CAP-84 `W…` Deposit** | `49775bc5de3f9ce4f9db01a098bb7210285a96dcb6cb8dd6af1cae52fec85bb4` | [View Tx](https://stellar.expert/explorer/testnet/tx/49775bc5de3f9ce4f9db01a098bb7210285a96dcb6cb8dd6af1cae52fec85bb4) |
| **Proof 2 — Allowed Delegated Payout** | `3517e894b632a9251b6b2e17a2e77532cc263ac9ed91abd68a218ee1a13e5b90` | [View Tx](https://stellar.expert/explorer/testnet/tx/3517e894b632a9251b6b2e17a2e77532cc263ac9ed91abd68a218ee1a13e5b90) |
| **Proof 3 — On-Chain `__check_auth` Blocks** | `PerTxLimitExceeded (#11)`, `RecipientNotAllowed (#9)`, `SelfCallRequiresMaster (#14)` | Reproducible live via `pnpm verify:testnet` & 60s Proof Lab |
| **Proof 4a — 3,309B FIPS 204 ML-DSA-65 Freeze** | `55cdc22adb0134acccc740881d1230e914e99b6be2c74365ca78fd20518ac2eb` | [View Tx](https://stellar.expert/explorer/testnet/tx/55cdc22adb0134acccc740881d1230e914e99b6be2c74365ca78fd20518ac2eb) |
| **Proof 4b — 3,309B ML-DSA-65 Sweep (While Frozen)** | `70894639d15190eaeea3e898a2f42b42f98caa83198ba806f0875c6fca4cb396` | [View Tx](https://stellar.expert/explorer/testnet/tx/70894639d15190eaeea3e898a2f42b42f98caa83198ba806f0875c6fca4cb396) |
| **Proof 4c — 3,309B ML-DSA-65 Unfreeze** | `632a0ce5eaa671de82e1ed5f20923d5deba18ec98a334bf76c7f44497f0a0f8b` | [View Tx](https://stellar.expert/explorer/testnet/tx/632a0ce5eaa671de82e1ed5f20923d5deba18ec98a334bf76c7f44497f0a0f8b) |
| **Proof 5 — BN254 Groth16 Blind Policy Payout** | `3b29f9eca438a8350f7bc19944bd84ef6d0150c0bc408dc5bf6f737375801adb` | [View Tx](https://stellar.expert/explorer/testnet/tx/3b29f9eca438a8350f7bc19944bd84ef6d0150c0bc408dc5bf6f737375801adb) |
| **Proof 6a — Deploy Dedicated Canary Drill Vault** | `64e176a114a32baef2593d48cc5ea2cca705544b90b95439bc2fa9eb3f385c0d` | [View Tx](https://stellar.expert/explorer/testnet/tx/64e176a114a32baef2593d48cc5ea2cca705544b90b95439bc2fa9eb3f385c0d) |
| **Proof 6b — Trip Live Quantum Canary Breaker** | `75072c8b275f958f2c10d1db41a70b4d75014aa162b101b35406e27f1adffba9` | [View Tx](https://stellar.expert/explorer/testnet/tx/75072c8b275f958f2c10d1db41a70b4d75014aa162b101b35406e27f1adffba9) |
| **Proof 6c — Post-Canary Lockout** | `QuantumEmergencyPqOnly (#16)` on both Ed25519 delegate & BN254 Groth16 proof | Reproducible live via `pnpm verify:testnet` & 60s Proof Lab |
| **Proof 6d — ML-DSA-65 Q-Day Survival Sweep** | `46ff011c1877c5bc2ad81f860929891242724f58ea422704dee7222a9d35abb4` | [View Tx](https://stellar.expert/explorer/testnet/tx/46ff011c1877c5bc2ad81f860929891242724f58ea422704dee7222a9d35abb4) |

---

## How to Run (Zero Secrets, Zero Database)

### Prerequisites
- **Node.js `>= 22.12`** and **`pnpm`**
- Optional (for Soroban contract builds & tests): **Rust** with `wasm32v1-none` target and **Stellar CLI `30.0.1`**

### 1. Start the Console (One Command)

```bash
pnpm install && pnpm dev
```

Open **[http://localhost:3000](http://localhost:3000)**. You immediately inspect the live pre-seeded Testnet vault (`CAVAV3OAE…CCXXN`) with zero login. Click **Launch Sandbox** to deploy your own Friendbot-funded vault and run all 6 proofs right from the browser.

### 2. Full Automated Verification Suite

```bash
cargo test --workspace     # 24 Soroban Rust tests (23 bellvault + 1 bellvault-factory)
stellar contract build     # Builds bellvault.wasm + bellvault_factory.wasm
pnpm test                  # 15 @bellvault/sdk Vitest tests across 4 files
pnpm build                 # Builds @bellvault/sdk + Next.js 15 production bundle
pnpm verify:testnet        # Executes all 6 live Protocol 25/27/30 flows on Stellar Testnet
```

### 3. Optional: Rebuild Circom 2 Circuit Artifacts

```bash
pnpm build:zk              # Compiles circuits/blind_policy.circom -> apps/web/public/zk/ & circuits/zk_test_vector.json
```

---

## Repository Structure

```text
├── circuits/
│   ├── blind_policy.circom        # Depth-4 Poseidon Merkle blind spending policy circuit (3,084 constraints)
│   ├── build-circuit.mjs          # Compiles circuit, exports .wasm/.zkey/vk & zk_test_vector.json
│   └── zk_test_vector.json        # Cross-platform Rust <-> TypeScript BN254 Groth16 test vector
├── contracts/
│   ├── bellvault/                 # Soroban Protocol 30 smart account (23 tests: auth, zk, canary, policy)
│   └── factory/                   # Front-run-resistant BellVaultFactory v2 + global canary (1 test)
├── packages/
│   └── sdk/                       # @bellvault/sdk (CAP-84 W… codec, ML-DSA-65, BN254 Groth16, RPC reconciler; 15 Vitest tests)
├── apps/
│   └── web/
│       ├── public/                # Detent SVG logo mark, favicon, and browser-served /zk/* artifacts
│       └── src/                   # Next.js 15 App Router Treasury Console & 60s 6-Proof Red-Team Lab
├── diagrams/                      # detent-architecture.{mmd,excalidraw,svg,png}
├── docs/
│   ├── brand/                     # Detent vector marks, dark variants, lockup SVG & PNGs
│   ├── designs/                   # Original architecture & design spec
│   └── screenshots/               # Verified desktop & mobile UI screenshots
└── scripts/
    ├── deploy-testnet.ts          # Builds, uploads, deploys factory v2 + demo vault, records proofs
    └── verify-testnet.ts          # Permissionless end-to-end live Protocol 25/27/30 Testnet verifier
```

---

## Honest Scope & Limitations

- **Internal Namespace Note:** Detent is built on the live **BellVault v2** Testnet deployment (`contracts/bellvault`, `contracts/factory`, `@bellvault/sdk`, domain separator `b"bellvault-p30-v1"`). Keeping those identifiers preserves full compatibility with the already-deployed, explorer-verified Protocol 30 Testnet contracts.
- **Unaudited Testnet Preview:** Smart-account contracts have not undergone an external third-party security audit. Do not hold mainnet funds prior to formal audit.
- **Hackathon Groth16 Setup:** `circuits/build-circuit.mjs` uses deterministic hackathon beacon constants for the Powers of Tau step and `snarkjs.zKey.newZKey` for Phase 2. Production deployments must run an auditable multi-party trusted setup ceremony.
- **Permissionless Quantum Canary Bounty Trade-Off:** `trip_quantum_canary` is intentionally permissionless so anyone holding the broken Ed25519 canary signature can lock the vault immediately. A mempool observer could front-run the call to capture the bounty, though the permanent `QuantumEmergencyPqOnly (#16)` lockdown holds unconditionally.
- **RPC Event Retention:** Soroban RPC `getEvents` reliably returns events within recent ledger windows (Detent clamps `maxLookbackLedgers` to `9,000` ledgers because `soroban-testnet.stellar.org` silently drops results above `10,000`). Multi-month historical accounting should pair `@bellvault/sdk` with a persistent indexer such as Galexie or Mercury.
- **CAP-71 Browser Flow:** Contracts enforce strict `DelegateCredential::Ed25519` vs `DelegateCredential::Cap71` (`env.custom_account().delegate_auth`) isolation (tested in Rust). The interactive browser sandbox executes `Ed25519`, `ZkBlindPolicy`, and `MasterMlDsa65` live on Testnet.

## License

MIT

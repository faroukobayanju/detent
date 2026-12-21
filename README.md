<p align="center">
  <img src="docs/brand/detent-lockup-dark.svg" alt="Detent — Post-Quantum Treasury on Stellar Protocol 30" width="760" />
</p>

<p align="center">
  <strong>One Soroban smart account uniting CAP-84 <code>W…</code> Virtual IBANs, Protocol 25 BN254 Groth16 Blind Spending Policies, and CAP-87 FIPS 204 ML-DSA-65 post-quantum custody backed by a live on-chain Quantum Canary circuit breaker.</strong>
</p>

<p align="center">
  <strong>Live Console:</strong> <a href="https://detent-stellar.vercel.app">detent-stellar.vercel.app</a> &nbsp;·&nbsp; Built for <strong>Stellar Hacks: Full Orbit (2026 Year in Review)</strong> · Protocol 30 (&quot;Bell&quot;) · <code>soroban-sdk 30.0.0</code> · <code>stellar-cli 30.0.1</code> · <code>@stellar/stellar-sdk 17.4.0</code>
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

**Detent** (built on the **BellVault v3** Soroban core) solves all three inside one `__check_auth` smart account — with **zero backend database** and **zero required secrets**.

---

## Why Detent Can Only Exist on Stellar 2026

Detent fuses four protocol upgrades that landed on Stellar during 2026 into a single working treasury system:

| Protocol Upgrade | Primitive Used in Detent | Concrete Security / Product Job |
|---|---|---|
| **Protocol 30 &quot;Bell&quot; (CAP-84)** | Muxed Contract Addresses (`W…`) | One vault contract deterministically derives `2⁶⁴` memo-less deposit addresses (`32B contract hash + 8B u64 ID`). Incoming transfers emit `to_muxed_id` in immutable events; `@bellvault/sdk` reconciles every deposit directly from Soroban RPC `getEvents`. |
| **Protocol 25 &quot;X-Ray&quot;** | BN254 Pairing + Poseidon Host Functions | Confidential vendor allowlists and per-tx caps live in a depth-4 Poseidon Merkle tree committed on-chain as one opaque 32-byte `policy_root`. Payouts submit a 256-byte Groth16 proof verified natively via `env.crypto().bn254().pairing_check` inside `__check_auth`. |
| **Protocol 30 &quot;Bell&quot; (CAP-87)** | Native FIPS 204 ML-DSA-65 / ML-DSA-87 | Master governance (freeze/unfreeze, emergency sweeps even while frozen, delegate/pocket/policy management, upgrades, key rotation) verifies `3,309B` ML-DSA-65 (`1,952B` PK) **and** CNSA 2.0 `4,627B` ML-DSA-87 (`2,592B` PK, domain context `b"bellvault-p30-v1"`) natively via `env.crypto().ml_dsa_65_verify` / `ml_dsa_87_verify`, including live zero-address-change rotation. |
| **Protocol 27 &quot;Zipper&quot; (CAP-71) &amp; Protocol 30 &quot;Bell&quot; (CAP-88)** | Delegated Auth &amp; Millisecond Close Times | Daily ops bots run strict `DelegateCredential::Ed25519` vs `DelegateCredential::Cap71` policies with batch-split transfer accumulation, CAP-88 same-second-safe rolling 24-hour windows (on **both** delegates and ZK blind policies), and self-call admin blocking (`SelfCallRequiresMaster #14`). |

### The Quantum Canary Circuit Breaker (Fail-Safe Detent)

A **detent** is a mechanical catch that snaps a mechanism into a fail-safe locked position. Both individual vaults (`b"BELLVAULT-QDAY-CANARY-V1"`) and `BellVaultFactory v3` (`b"BELLVAULT-GLOBAL-QDAY-CANARY-V1"`) expose a permissionless **Quantum Canary** armed with a live XLM bounty:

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

Copied verbatim from [`packages/sdk/src/deployments.testnet.json`](packages/sdk/src/deployments.testnet.json) (`version: 3`, deployed on `https://soroban-testnet.stellar.org`):

### Deployed Contracts & Parameters

| Artifact | Value | Explorer |
|---|---|---|
| **BellVaultFactory (v3)** | `CBTUBTOYBXOYRKKZGCMEHWENFDWQTJCD7PAEDB3UUM56ANF766YUV5RC` | [View Contract](https://stellar.expert/explorer/testnet/contract/CBTUBTOYBXOYRKKZGCMEHWENFDWQTJCD7PAEDB3UUM56ANF766YUV5RC) |
| **Pre-Seeded Demo Vault (v3)** | `CDRGYSQPD6KJS5FPZTK34ZQXT57OSV2JCPD4F5IHGPCM3JC3L6HD63QV` | [View Contract](https://stellar.expert/explorer/testnet/contract/CDRGYSQPD6KJS5FPZTK34ZQXT57OSV2JCPD4F5IHGPCM3JC3L6HD63QV) |
| **Canary-Tripped + ML-DSA-87 Proof Vault** | `CAYNAXRPPPNH2MLCDSZV3RNBTGJ7IAIR7ANHPP2SU474SGWYOGVVBRTX` | [View Contract](https://stellar.expert/explorer/testnet/contract/CAYNAXRPPPNH2MLCDSZV3RNBTGJ7IAIR7ANHPP2SU474SGWYOGVVBRTX) |
| **Native XLM SAC (Testnet)** | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | [View Contract](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |
| **BellVault v3 WASM Hash** | `ad11fc5aa7568449672d7f6a2def03cc586e6237c52ba3d5170d4e4aca4112f5` | — |
| **Demo Virtual IBAN (`#1042`)** | `WDRGYSQPD6KJS5FPZTK34ZQXT57OSV2JCPD4F5IHGPCM3JC3L6HD6AAAAAAAAAAECKAJ6` | — |
| **Demo Blind Policy Root (Poseidon)** | `1e082466d52b7deb7b979a04b10164f13f575386013dd0466899d35cc125d32c` | — |
| **Demo Vault Canary Ed25519 PK** | `fb5d96e96d93755a5e80a20dda4510c0e5fd0f826a2c9e78771848e4f1d57843` | — |
| **Recorded ZK Prove Time** | `653 ms` | — |

### Setup & All 6+ Verified On-Chain Proofs (v3)

| Proof / Step | On-Chain Tx Hash / Result | Explorer Link |
|---|---|---|
| **Setup — Factory Deploy Demo Vault (v3)** | `487c1922aea669ff26e8232e2d89133e01c25f63818d6ad36500f351b533f858` | [View Tx](https://stellar.expert/explorer/testnet/tx/487c1922aea669ff26e8232e2d89133e01c25f63818d6ad36500f351b533f858) |
| **Setup — Set Blind Policy Root & 100 XLM Daily Cap** | `a12aa279694d87ef8c29fc6ac153dc8073c4e5f127d14956a6c97a12552cd9f1` | [View Tx](https://stellar.expert/explorer/testnet/tx/a12aa279694d87ef8c29fc6ac153dc8073c4e5f127d14956a6c97a12552cd9f1) |
| **Setup — Configure Vault Quantum Canary** | `a7b22e5deafd85189325bfe80e579504913bf48684ff589e6501cc65e8ec28ff` | [View Tx](https://stellar.expert/explorer/testnet/tx/a7b22e5deafd85189325bfe80e579504913bf48684ff589e6501cc65e8ec28ff) |
| **Proof 1 — Zero-Memo CAP-84 `W…` Deposit (`#1042`)** | `5c394119cf1dd228a17c49a0e043484d0150e7e77fc270c165e65aca3a8f594b` | [View Tx](https://stellar.expert/explorer/testnet/tx/5c394119cf1dd228a17c49a0e043484d0150e7e77fc270c165e65aca3a8f594b) |
| **Proof 1b — Second CAP-84 `W…` Deposit (`#2088`)** | `00ac6ce2d090bb70f733e65f74655de46497e5c91c648ea9ad9796bffb915eb3` | [View Tx](https://stellar.expert/explorer/testnet/tx/00ac6ce2d090bb70f733e65f74655de46497e5c91c648ea9ad9796bffb915eb3) |
| **Proof 2 — Allowed Delegated Payout** | `64d5fdacdf99d9a26272be39144309f7cc15b1c65f63168f16667354a21fd286` | [View Tx](https://stellar.expert/explorer/testnet/tx/64d5fdacdf99d9a26272be39144309f7cc15b1c65f63168f16667354a21fd286) |
| **Proof 3 — On-Chain `__check_auth` Blocks** | `PerTxLimitExceeded (#11)`, `RecipientNotAllowed (#9)`, `SelfCallRequiresMaster (#14)` | Reproducible live via `pnpm verify:testnet` & 60s Proof Lab |
| **Proof 4a — 3,309B FIPS 204 ML-DSA-65 Freeze** | `7c45590465e04a6ca883b99673673e19c34ce70ff0450d3c0a69662df8bac038` | [View Tx](https://stellar.expert/explorer/testnet/tx/7c45590465e04a6ca883b99673673e19c34ce70ff0450d3c0a69662df8bac038) |
| **Proof 4b — 3,309B ML-DSA-65 Sweep (While Frozen)** | `200c867f44f99ee20ff49cd8e313d66b1036c7d9adad7a4773790f1c537eef25` | [View Tx](https://stellar.expert/explorer/testnet/tx/200c867f44f99ee20ff49cd8e313d66b1036c7d9adad7a4773790f1c537eef25) |
| **Proof 4c — 3,309B ML-DSA-65 Unfreeze** | `3fb2fe599a48aa2ab5954de238238b46d219ffb6d76ad04d607a6091596698ac` | [View Tx](https://stellar.expert/explorer/testnet/tx/3fb2fe599a48aa2ab5954de238238b46d219ffb6d76ad04d607a6091596698ac) |
| **Proof 5 — BN254 Groth16 Blind Policy Payout** | `c49e13e03f7250b495444387dbaebe40b8a07c09c056bc1e3fa00513c524ee5c` | [View Tx](https://stellar.expert/explorer/testnet/tx/c49e13e03f7250b495444387dbaebe40b8a07c09c056bc1e3fa00513c524ee5c) |
| **Proof 6a — Trip Live Quantum Canary Breaker** | `329fd38797e21f5bbdb3f2dbca71f73d9a34766f7041841c6c93e52c86e8b07f` | [View Tx](https://stellar.expert/explorer/testnet/tx/329fd38797e21f5bbdb3f2dbca71f73d9a34766f7041841c6c93e52c86e8b07f) |
| **Proof 6b — Post-Canary Lockout** | `QuantumEmergencyPqOnly (#16)` on both Ed25519 delegate & BN254 Groth16 proof | Reproducible live via `pnpm verify:testnet` & 60s Proof Lab |
| **Proof 6c — ML-DSA-65 Q-Day Survival Sweep (3,309B)** | `9f2479a4e1fe4141f39aad00db876697977c2c7e77a2dc084e50552f9cdd3d81` | [View Tx](https://stellar.expert/explorer/testnet/tx/9f2479a4e1fe4141f39aad00db876697977c2c7e77a2dc084e50552f9cdd3d81) |
| **Proof 7a — Rotate Root `ML-DSA-65 → ML-DSA-87` (CNSA 2.0)** | `48a50b42fee279b7e94817e6ec6cba34bf4310a5e0711dfc8a47d92f24bdfc1c` | [View Tx](https://stellar.expert/explorer/testnet/tx/48a50b42fee279b7e94817e6ec6cba34bf4310a5e0711dfc8a47d92f24bdfc1c) |
| **Proof 7b — CNSA 2.0 ML-DSA-87 Sweep (4,627B Sig)** | `2c6ee61e3274d6952316538de7c63a96fdf42267b5e1a4b18b518e503bb8cd21` | [View Tx](https://stellar.expert/explorer/testnet/tx/2c6ee61e3274d6952316538de7c63a96fdf42267b5e1a4b18b518e503bb8cd21) |

---

## How to Run (Zero Secrets, Zero Database)

### Prerequisites
- **Node.js `>= 22.12`** and **`pnpm`**
- Optional (for Soroban contract builds & tests): **Rust** with `wasm32v1-none` target and **Stellar CLI `30.0.1`**

### 1. Start the Console (One Command)

```bash
pnpm install && pnpm dev
```

Open **[https://detent-stellar.vercel.app](https://detent-stellar.vercel.app)** (or run locally at **[http://localhost:3000](http://localhost:3000)**). You immediately inspect the live pre-seeded v3 Testnet vault (`CDRGYSQPD…HD63QV`) with zero login. Click **Launch Sandbox** to deploy your own Friendbot-funded vault and run all 6 proofs right from the browser.

### 2. Full Automated Verification Suite

```bash
cargo test --workspace     # 26 Soroban Rust tests (25 bellvault + 1 bellvault-factory)
stellar contract build     # Builds bellvault.wasm + bellvault_factory.wasm
pnpm test                  # 16 @bellvault/sdk Vitest tests across 4 files
pnpm build                 # Builds @bellvault/sdk + Next.js 15 production bundle
pnpm verify:testnet        # Executes all 6+ live Protocol 25/27/30 flows incl. ZK daily cap & ML-DSA-87 rotation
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
│   ├── bellvault/                 # Soroban Protocol 30 smart account (25 tests: auth, zk, canary, policy)
│   └── factory/                   # Front-run-resistant BellVaultFactory v3 + global canary (1 test)
├── packages/
│   └── sdk/                       # @bellvault/sdk (CAP-84 W… codec, ML-DSA-65/87, BN254 Groth16, RPC reconciler; 16 Vitest tests)
├── apps/
│   └── web/
│       ├── public/                # Detent SVG logo mark, favicon, and browser-served /zk/* artifacts
│       └── src/                   # Next.js 15 App Router Treasury Console & 60s 6-Proof Red-Team Lab
├── diagrams/                      # detent-architecture.{mmd,excalidraw,svg,png}
├── docs/
│   ├── brand/                     # Detent vector marks, dark variants, lockup SVG & PNGs
│   ├── demo/                      # Rendered 1080p demo video (detent-demo.mp4)
│   ├── designs/                   # Original architecture & design spec
│   ├── research/                  # Deep primary-source research report (Dec 2026)
│   ├── screenshots/               # Verified desktop & mobile UI screenshots
│   └── submission/                # DoraHacks BUIDL copy-paste submission kit
└── scripts/
    ├── deploy-testnet.ts          # Builds, uploads, deploys factory v3 + demo vault, records proofs
    └── verify-testnet.ts          # Permissionless end-to-end live Protocol 25/27/30 Testnet verifier
```

---

## Honest Scope & Limitations

- **Primary-Source Research & Risk Analysis:** See [`docs/research/2026-12-20-detent-stellar-deep-research.md`](docs/research/2026-12-20-detent-stellar-deep-research.md) for the full Protocol 25/27/30, NIST FIPS 204 / CNSA 2.0, competitive landscape, and Devil's Advocate analysis.
- **Internal Namespace Note:** Detent is built on the live **BellVault v3** Testnet deployment (`contracts/bellvault`, `contracts/factory`, `@bellvault/sdk`, domain separator `b"bellvault-p30-v1"`). Keeping those identifiers preserves full compatibility with the deployed contracts.
- **Unaudited Testnet Preview:** Smart-account contracts have not undergone an external third-party security audit. Do not hold mainnet funds prior to formal audit.
- **Hackathon Groth16 Setup:** `circuits/build-circuit.mjs` uses deterministic hackathon beacon constants for the Powers of Tau step and `snarkjs.zKey.newZKey` for Phase 2. Production deployments must run an auditable multi-party trusted setup ceremony.
- **Permissionless Quantum Canary Bounty Trade-Off:** `trip_quantum_canary` is intentionally permissionless so anyone holding the broken Ed25519 canary signature can lock the vault immediately. A mempool observer could front-run the call to capture the bounty, though the permanent `QuantumEmergencyPqOnly (#16)` lockdown holds unconditionally.
- **RPC Event Retention:** Soroban RPC `getEvents` reliably returns events within recent ledger windows (Detent clamps `maxLookbackLedgers` to `9,000` ledgers because `soroban-testnet.stellar.org` silently drops results above `10,000`). Multi-month historical accounting should pair `@bellvault/sdk` with a persistent indexer such as Galexie or Mercury.
- **CAP-71 Browser Flow:** Contracts enforce strict `DelegateCredential::Ed25519` vs `DelegateCredential::Cap71` (`env.custom_account().delegate_auth`) isolation (tested in Rust). The interactive browser sandbox executes `Ed25519`, `ZkBlindPolicy`, and `MasterMlDsa65` live on Testnet.

## License

MIT

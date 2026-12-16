# BellVault — One-Contract Virtual IBANs & Post-Quantum Programmable Treasury on Stellar Protocol 30

> **One Soroban smart contract. 2⁶⁴ memo-less `W…` payment addresses. Policy-capped daily ops. Native NIST FIPS 204 ML-DSA-65 post-quantum master custody.**

Built for **Stellar Hacks: Full Orbit (2026 Year in Review)** against **Protocol 30 ("Bell")**, `soroban-sdk 30.0.0`, `stellar-cli 30.0.1`, and `@stellar/stellar-sdk 17.4.0`.

---

## Why BellVault (and Why It Could Only Exist on Stellar 2026)

In 2026, monthly payment volume on Stellar grew 10× to $18.5B/month and tokenized real-world assets surpassed $5B. Yet businesses, payment processors, marketplaces, and cross-border treasuries settling USDC/XLM on Soroban still hit two operational walls:

1. **Memo-based reconciliation breaks at scale:** Shared Stellar deposit addresses depend on memos that payers forget or wallets strip, trapping customer funds. Before **Protocol 30 (CAP-84)**, Soroban contracts (`C…`) could not receive memos at all (`MEMO_NONE`), forcing teams to deploy a separate contract per invoice or customer and pay unsustainable deployment and TTL rent overhead.
2. **All-or-nothing treasury custody:** Holding revenue behind one key forces an unsafe choice between giving ops staff or automated payout bots unrestricted wallet access, or bottlenecking founders on every routine payout — while long-term reserves sit on Ed25519 keys with no quantum-safe migration path that preserves deposit addresses.

**BellVault solves both with four 2026 Stellar primitives fused into one zero-database product:**

- **CAP-84 `W…` Virtual IBANs (Protocol 30 "Bell"):** One deployed `BellVault` smart contract deterministically derives 18 quintillion (`2⁶⁴`) unique, memo-less `W…` muxed contract addresses (`StrKey.encodeMuxedContract`). Payers send standard SAC XLM/USDC transfers from *any* Stellar wallet (Varial/Freighter, MetaMask, Lobstr, Stellar Lab, CLI) with zero memo and zero custom payer UX.
- **Stateless Live Reconciliation via Stellar RPC `getEvents`:** Incoming `W…` SAC transfers emit `to_muxed_id` in immutable ledger events with **CAP-88** close timestamps. `@bellvault/sdk` and the web console reconstruct 100% of reconciled deposits and virtual pocket balances directly from Stellar RPC with **zero centralized database**.
- **Native `__check_auth` Delegated Spending Policies (Protocol 27 "Zipper" CAP-71 + Ed25519):** Outgoing payouts invoke standard `SAC.transfer(from: VAULT_C_ADDR, to, amount)` directly. Soroban invokes `bellvault.__check_auth`, enforcing:
  - Per-transaction spending cap (accumulated across **all** `auth_contexts` in a batch to block split-transfer bypasses)
  - Rolling 24-hour cap safe under **CAP-88** same-second consecutive ledgers
  - Token and recipient allowlists (supporting both plain `G…`/`C…` and `W…`/`M…` muxed destinations)
  - Strict separation between `DelegateCredential::Ed25519` and `DelegateCredential::Cap71`
  - Admin privilege-escalation protection (`SelfCallRequiresMaster` blocks delegates from invoking any admin method on `bellvault` itself)
  - Proactive TTL extensions on instance, spend-window, and active delegate persistent storage
- **Native Post-Quantum Master Root (Protocol 30 "Bell" CAP-87 ML-DSA-65):** Emergency freeze/unfreeze, unlimited sweeps (even while frozen), delegate/pocket administration, contract upgrades, and PQ root key rotation are verified directly inside Stellar Core via `env.crypto().ml_dsa_65_verify` (1,952-byte public key, 3,309-byte FIPS 204 signature signed in-browser with `@noble/post-quantum`, domain context `"bellvault-p30-v1"`) — without ever changing customer `W…` deposit addresses.

---

## Architecture

```text
  ANY STELLAR WALLET (Varial / MetaMask / Stellar Lab / Instant Sandbox)
         │
         │  1. Standard SAC transfer(from, to: W... [C_VAULT + u64 muxed_id], amount)
         ▼
  ┌─────────────────────────────────────────────────────────────────────────┐
  │  STELLAR PROTOCOL 30 LEDGER (Testnet)                                   │
  │                                                                         │
  │  ┌──────────────────────┐    emits ["transfer", from, C_VAULT]          │
  │  │ XLM / USDC SAC Token │───► { amount: i128, to_muxed_id: u64 }        │
  │  └──────────┬───────────┘      + CAP-88 closeTime                       │
  │             │                                         │                 │
  │  2. Outgoing│ SAC.transfer(from: C_VAULT, to, amount) │ 3. RPC getEvents│
  │     invokes │ native host __check_auth()              ▼                 │
  │             ▼                                 ┌───────────────────┐     │
  │  ┌───────────────────────────────────────┐    │ @bellvault/sdk    │     │
  │  │ BellVault Custom Account (C_VAULT)    │◄───│ - W... codec      │     │
  │  │  ├─ MasterMlDsa65 -> ml_dsa_65_verify │    │ - ML-DSA-65 auth  │     │
  │  │  ├─ DelegateEd25519 / CAP-71 Auth     │    │ - RPC reconciler  │     │
  │  │  ├─ Policy Engine (caps, allowlists)  │    └─────────┬─────────┘     │
  │  │  └─ On-chain Pocket & Delegate Store  │              │               │
  │  └───────────────────────────────────────┘              ▼               │
  │             ▲                                 ┌───────────────────┐     │
  │  deployed   │ deploy_contract(bound_salt)     │ apps/web (Next.js)│     │
  │  ┌──────────┴───────────┐                     │ - Virtual IBANs   │     │
  │  │ BellVaultFactory     │                     │ - Policy Manager  │     │
  │  └──────────────────────┘                     │ - 60s Red-Team Lab│     │
  └───────────────────────────────────────────────│ - Proto Inspector │─────┘
                                                  └───────────────────┘
```

---

## Live Stellar Protocol 30 Testnet Deployments & Verifiable Proofs

Every contract ID and transaction hash below is live on **Stellar Testnet** (`https://soroban-testnet.stellar.org`):

| Artifact | On-Chain ID / Hash | Explorer Link |
|---|---|---|
| **BellVaultFactory** | `CDXQHE2DARARI36ASKB7WNISNJ3CYPOYYDOG72G4W5OHA7E5W4EPKJ2I` | [View Contract](https://stellar.expert/explorer/testnet/contract/CDXQHE2DARARI36ASKB7WNISNJ3CYPOYYDOG72G4W5OHA7E5W4EPKJ2I) |
| **Pre-Seeded Demo BellVault** | `CCY543PGULEQ62QZMQEIVZVLEJKJQCWCN52WJVH4Q2DWM67XPGKTOQKS` | [View Contract](https://stellar.expert/explorer/testnet/contract/CCY543PGULEQ62QZMQEIVZVLEJKJQCWCN52WJVH4Q2DWM67XPGKTOQKS) |
| **BellVault WASM Hash** | `bfb3bfe6b62adb4dca1319b5c4e5aa7551345f5b15f2e56ee05847a171dfd3a2` | — |
| **Factory Deploy Vault Tx** | `d2beb245c0f6db8ee462ea3dc956fc9321f4e20a6ae70376a9205c403a48560d` | [View Tx](https://stellar.expert/explorer/testnet/tx/d2beb245c0f6db8ee462ea3dc956fc9321f4e20a6ae70376a9205c403a48560d) |
| **Proof 1 — Zero-Memo CAP-84 `W…` Deposit** (`WCY543…ECJLUU`, Pocket `#1042`) | `456eb714d3f82666d42f9623bea612c1ee39f1e8d67fbeea95eec6d6d5bffbd8` | [View Tx](https://stellar.expert/explorer/testnet/tx/456eb714d3f82666d42f9623bea612c1ee39f1e8d67fbeea95eec6d6d5bffbd8) |
| **Proof 2 — Allowed Delegated Payout (15 XLM)** | `72261707f01780ae65b2a90f626043dd9b7ed25f739648c4ab0573eb30090133` | [View Tx](https://stellar.expert/explorer/testnet/tx/72261707f01780ae65b2a90f626043dd9b7ed25f739648c4ab0573eb30090133) |
| **Proof 3 — On-Chain `__check_auth` Attack Blocks** | `PerTxLimitExceeded (#11)`, `RecipientNotAllowed (#9)`, `SelfCallRequiresMaster (#14)`, `VaultFrozen (#3)` | Reproducible live via `pnpm verify:testnet` or the 60s Red-Team Lab |
| **Proof 4a — 3,309B FIPS 204 ML-DSA-65 Emergency Freeze** | `6f063fa6fe7eaf302be5d4b3d57aa5e13022c5c9c6006e1ef1eae5800e07f4e7` | [View Tx](https://stellar.expert/explorer/testnet/tx/6f063fa6fe7eaf302be5d4b3d57aa5e13022c5c9c6006e1ef1eae5800e07f4e7) |
| **Proof 4b — 3,309B FIPS 204 ML-DSA-65 Master Sweep (While Frozen)** | `92af94e716836f613f4841edbae7119aa6e54dc0e87fad59141bbab27c205586` | [View Tx](https://stellar.expert/explorer/testnet/tx/92af94e716836f613f4841edbae7119aa6e54dc0e87fad59141bbab27c205586) |
| **Proof 4c — 3,309B FIPS 204 ML-DSA-65 Unfreeze** | `435a7fe55d0187febf5558d2e47952fb260dc6c10803d29664763db450852109` | [View Tx](https://stellar.expert/explorer/testnet/tx/435a7fe55d0187febf5558d2e47952fb260dc6c10803d29664763db450852109) |

---

## How to Run (Zero Secrets, Zero Database)

### Prerequisites
- **Node.js `>= 22.12`** and **`pnpm`** (for the web console, TypeScript SDK, and live Testnet verifier)
- Optional (only if rebuilding/testing Soroban Rust contracts): **Rust** with `wasm32v1-none` target and **Stellar CLI `30.0.1`**

### 1. Start the Web Console (One Command)
```bash
pnpm install && pnpm dev
```
Open **[http://localhost:3000](http://localhost:3000)**:
- On load, the console reads the live pre-seeded Testnet vault directly from Stellar Testnet RPC (real balance, 3 registered `W…` Virtual IBANs, live reconciled `to_muxed_id` deposits, and delegated policy).
- Click **"Launch Sandbox Vault"** (or open the **60s Red-Team Lab** tab) to spin up your own Friendbot-funded ML-DSA-65 Testnet vault via `BellVaultFactory` and run all 4 Protocol 30/27 proofs live in the browser — **no browser extension or manual funding required**.

### 2. Run the Automated Live Testnet Verifier
```bash
pnpm verify:testnet
```
Deploys a fresh quantum-safe `BellVault` through `BellVaultFactory` on live Stellar Testnet and verifies all 7 end-to-end Protocol 30/27 checks (CAP-84 `W…` deposit + RPC `getEvents` reconciliation, allowed delegated payout, over-limit/rogue-recipient/admin-escalation `__check_auth` rejections, and 3,309-byte ML-DSA-65 freeze + master sweep).

### 3. Run All Unit & Contract Tests
```bash
cargo test --workspace     # 17 Rust tests (incl. real @noble/post-quantum -> soroban-sdk ML-DSA-65 interop)
pnpm test                  # 7 @bellvault/sdk Vitest tests (W... XDR byte-order, ML-DSA-65, RPC clamping)
pnpm build                 # Builds @bellvault/sdk + Next.js production bundle
```

---

## Repository Structure

```text
├── contracts/
│   ├── bellvault/        # Soroban Protocol 30 CustomAccountInterface smart account (16 tests)
│   └── factory/          # Front-run-resistant deterministic BellVaultFactory (1 test)
├── packages/
│   └── sdk/              # Reusable @bellvault/sdk (CAP-84 W... codec, ML-DSA-65 auth, RPC reconciler)
├── apps/
│   └── web/              # Next.js 15 App Router Treasury Console & 60s Red-Team Proof Lab
├── scripts/
│   ├── deploy-testnet.ts # Builds, uploads, deploys factory + demo vault, records proofs
│   └── verify-testnet.ts # Permissionless end-to-end live Protocol 30 Testnet verifier
└── docs/
    └── designs/          # Approved architecture & design specification
```

---

## Honest Scope & Limitations

- **Unaudited Testnet Preview:** BellVault's smart-account contracts (`contracts/bellvault`, `contracts/factory`) have not undergone an external third-party security audit. Do not use with real mainnet funds prior to formal audit.
- **RPC Event Retention:** Stateless reconciliation reads directly from Soroban RPC `getEvents` (clamped safely to recent ledgers). Production deployments requiring multi-month historical accounting would pair `@bellvault/sdk` with a persistent indexer such as Galexie or Mercury.
- **CAP-71 Client Support:** The smart contract enforces both `DelegateCredential::Ed25519` and native Protocol 27 `DelegateCredential::Cap71` (`env.custom_account().delegate_auth`) with strict credential-mode isolation; the interactive browser sandbox exercises `DelegateEd25519` + `MasterMlDsa65` end-to-end on Testnet while CAP-71 credential isolation is verified in Rust unit tests.

## License

MIT

# Deep Research Report: Detent on Stellar Protocol 30 ("Bell")

**Date:** December 20, 2026  
**Subject:** Technical, Cryptographic, Competitive, Market, and Risk Analysis of **Detent** (`contracts/bellvault`, `contracts/factory`, `@bellvault/sdk`, `apps/web`) on Stellar Protocol 30 ("Bell")  
**Methodology:** Combined `/deep-research` (FINER research questions, evidence hierarchy grading, cross-source synthesis, Devil's Advocate vulnerability analysis, APA-style references) and `/research` (primary-source-first investigation saved in-repository).  
**Status:** Evidence-grounded research artifact (no contract or app code modified).

---

## 1. Executive Summary

Detent is an institutional Soroban smart-account treasury that fuses four Stellar protocol capabilities shipped across 2026 into a single `__check_auth` contract (`27,741 B` optimized WASM):

1. **CAP-84 `W…` Muxed Contract Addresses (Protocol 30 "Bell"):** `2⁶⁴` deterministic memo-less deposit addresses routed into one vault balance and reconciled statelessly from Soroban RPC `getEvents`.
2. **BN254 Groth16 + Poseidon Blind Spending Policies (Protocol 25 "X-Ray", CAP-74/CAP-75):** Private corporate vendor allowlists and per-transaction caps enforced inside `__check_auth` via a `256 B` proof and native `bn254().pairing_check` over a `3,084`-constraint Circom 2 circuit (`456–622 ms` measured browser/Node prove time).
3. **CAP-87 FIPS 204 ML-DSA-65 + Live Quantum Canary Circuit Breaker (Protocol 30 "Bell"):** `1,952 B` public key / `3,309 B` signature lattice master governance with a permissionless Ed25519 bounty switch (`local OR factory global`) that permanently disables *both* Ed25519/CAP-71 delegates and BN254 Groth16 proofs (`QuantumEmergencyPqOnly #16`) while leaving ML-DSA-65 active and preserving every `W…` deposit address.
4. **CAP-71 Delegated Auth (Protocol 27 "Zipper") & CAP-88 Timestamp Safety (Protocol 30 "Bell"):** Strict `DelegateCredential::Ed25519` vs `DelegateCredential::Cap71` isolation, batch-split transfer accumulation, same-second-safe rolling 24-hour windows, and self-call admin blocking (`SelfCallRequiresMaster #14`).

**Core Verdict:**  
Detent occupies a **genuinely uncontested technical intersection** on Stellar—and arguably across public L1s in December 2026. Neither Ethereum (targeting H1 2027 *Hegotá* for protocol-level PQC) nor Solana (targeting February 2027 for native ML-DSA-44 mainnet verification) currently ships native mainnet **ML-DSA-65 + BN254 Groth16 + Poseidon + `W…` contract multiplexing + delegated smart-account auth** in one production consensus release. On Stellar specifically, Detent sits *above* OpenZeppelin's Smart Account Kit and *orthogonal to* OpenZeppelin Confidential Tokens and Stellar Private Payments (which hide amounts/parties rather than hiding *treasury spending policies* and enforcing *one-way quantum failover*).

However, the **Devil's Advocate audit surfaces six real production blockers** that must be disclosed honestly and solved before mainnet custody: (1) the hackathon Groth16 setup (`snarkjs.zKey.newZKey` / deterministic PtAU beacon) requires an auditable MPC ceremony; (2) **BN254 pairings are NOT post-quantum**, leaving a *post-Q-Day privacy gap* once the canary kills ZK blind policies; (3) **NSA CNSA 2.0 mandates ML-DSA-87, not ML-DSA-65**, for U.S. national-security-tier systems (though CAP-87 already supports ML-DSA-87!); (4) permissionless canary tripping introduces **mempool bounty front-running** and **canary-key custody risk** (false-positive bricking of classical lanes); (5) Soroban public RPC `getEvents` **silently drops results above `10,000` ledgers** (verified empirically on `soroban-testnet.stellar.org`); and (6) **downstream wallet/exchange UI validation** for 69-char `W…` addresses is still rolling out across Stellar ecosystem wallets.

---

## 2. Research Questions (FINER-Scored) & Scope

| ID | Research Question | F | I | N | E | R | Total /25 |
|---|---|---|---|---|---|---|---|
| **RQ1** | Does Stellar's 2026 Protocol 25–30 stack uniquely enable Detent's combined `W…` + Blind ZK + ML-DSA-65 + Canary architecture compared to Ethereum and Solana as of December 2026? | 5 | 5 | 5 | 5 | 5 | **25** |
| **RQ2** | How does Detent differentiate from existing Stellar tooling (OpenZeppelin Smart Account Kit, Confidential Tokens, Stellar Private Payments) and cross-chain institutional treasuries (Safe, Squads, Fireblocks)? | 5 | 5 | 4 | 5 | 5 | **24** |
| **RQ3** | Does Stellar's 2026 institutional growth (payments & RWAs) and regulatory PQC roadmap (NIST IR 8547 / CNSA 2.0) validate real market demand for Detent? | 4 | 5 | 4 | 5 | 5 | **23** |
| **RQ4** | What are the decisive cryptographic, economic, operational, and ecosystem failure modes separating Detent's Testnet prototype from mainnet institutional custody? | 5 | 5 | 5 | 5 | 5 | **25** |

**In Scope:** Stellar Protocol 25/27/28/30 specs (CAP-71, CAP-74, CAP-75, CAP-84, CAP-87, CAP-88), NIST FIPS 204 & IR 8547, NSA CNSA 2.0, Stellar Q2–Q3 2026 network data, competing smart-account/privacy/treasury stacks, and direct measurements from this repository.  
**Out of Scope:** Formal cryptographic proof of Circom 2 soundness, full third-party smart-contract audit, proprietary institutional willingness-to-pay surveys (flagged as `[MATERIAL GAP]`).

---

## 3. Methodology & Source Evidence Grading

Every factual claim in this report is mapped to its primary source (or flagged as `[MATERIAL GAP]` when primary measurement is unavailable) using a 5-level evidence rubric adapted from technical systems research:

| Grade | Evidence Class | Sources Used in This Report |
|---|---|---|
| **Level I** | Formal standards, protocol specs & live ledger execution | `stellar/stellar-protocol` CAP-0071, CAP-0084, CAP-0087, CAP-0088; NIST FIPS 204 & IR 8547; NSA CNSA 2.0 / CNSSP 15; live Stellar Protocol 30 Testnet tx proofs & `soroban-testnet.stellar.org` RPC measurements |
| **Level II** | Official vendor documentation & quarterly transparency reports | `stellar.org` Protocol 25/27/30 guides & Q2/Q3 2026 reports; OpenZeppelin Stellar Contracts docs; Solana & Ethereum official PQC roadmaps; Fireblocks technical research |
| **Level III** | Reproducible repository artifacts & local test suites | `target/wasm32v1-none/release/*.wasm`, `apps/web/public/zk/*`, `cargo test --workspace` (24/24), Vitest (15/15), `pnpm verify:testnet` (6/6 live flows) |
| **Level IV** | Ecosystem databases, developer blogs & secondary syntheses | Blockworks, Token Terminal, Altcoin Buzz, Helius, EduNode, OpenQuantumSafe reference tables |
| **Level V** | General support/UX documentation & qualitative reports | Exchange missing-memo recovery guides (Binance, Bybit, Crypto.com), community wallet compatibility discussions |

---

## 4. Technical & Cryptographic Deep Dive on Stellar 2026 (RQ1)

### 4.1 Exact Mapping of 2026 Stellar Protocol Upgrades to Detent

| Protocol | Primary CAPs | Key Primitives | Detent Usage | Source Grade |
|---|---|---|---|---|
| **Protocol 25 "X-Ray"** (Jan 2026) | CAP-0074 (BN254), CAP-0075 (Poseidon/Poseidon2) | Native `bn254().g1_add`, `g1_msm`, `pairing_check`; native Poseidon permutations | `contracts/bellvault/src/zk.rs` verifies 256B Groth16 proofs (`pi_a` 64B, `pi_b` 128B EIP-197 swapped, `pi_c` 64B) over 5 public inputs `[policyRoot, recipientField, tokenField, amount, payloadField]` | **Level I** |
| **Protocol 27 "Zipper"** (Jul 2026) | CAP-0071-01 (delegated auth), CAP-0071-02 (`ADDRESS_V2` credentials) | `env.custom_account().get_delegated_signers()` & `delegate_auth()` | `contracts/bellvault/src/auth.rs` enforces strict isolation between `DelegateCredential::Ed25519` and `DelegateCredential::Cap71` | **Level I** |
| **Protocol 30 "Bell"** (Nov 2026) | **CAP-0084** (muxed contract addresses) | `SC_ADDRESS_TYPE_MUXED_CONTRACT` (`W…`, 69-char StrKey: 32B contract hash + 8B big-endian `u64` ID) | `packages/sdk/src/muxed.ts` derives `2⁶⁴` zero-memo deposit addresses; `events.ts` decodes `to_muxed_id` from SAC `transfer` events | **Level I** |
| **Protocol 30 "Bell"** (Nov 2026) | **CAP-0087** (ML-DSA host functions) | Native verification for **ML-DSA-44**, **ML-DSA-65**, and **ML-DSA-87** (FIPS 204) | `auth.rs` calls `env.crypto().ml_dsa_65_verify(&pk, &payload, &sig, b"bellvault-p30-v1")` (`1,952 B` pk, `3,309 B` sig) | **Level I** |
| **Protocol 30 "Bell"** (Nov 2026) | **CAP-0088** (millisecond close times) | `TimePointMs` allowing consecutive ledgers to share the same whole-second `timestamp()` | `policy.rs` handles same-second consecutive ledgers safely in rolling 24h windows (`test_cap88_same_second_consecutive_ledger_accumulates_and_resets_after_86400s`) | **Level I** |

> **Correction / Note on CAP-0088:** Both `README.md` and `AGENTS.md` previously attributed CAP-88 to Protocol 28 "Adapter" in prose while implementing it correctly against `soroban-sdk 30.0.0`. Primary `stellar/stellar-protocol` sources confirm **CAP-0088 shipped in Protocol 30 ("Bell")** alongside CAP-0084 and CAP-0087 (`stellar.org` Protocol 30 guide). Updating that one line in docs will keep judge-facing accuracy airtight.

### 4.2 Ground-Truth Detent Artifact & Performance Metrics (Measured in Repo)

| Metric | Measured Value | Source |
|---|---|---|
| `bellvault.wasm` (optimized release) | `27,741 B` (`27K`, SHA-256 `176f27d6…fb9a4`) | `stellar contract build` |
| `bellvault_factory.wasm` (optimized release) | `4,564 B` (`4.5K`, SHA-256 `7d61ff69…5708`) | `stellar contract build` |
| Circom 2 circuit (`circuits/blind_policy.circom`) | `76` LOC · `3,084` R1CS constraints · depth-4 Poseidon Merkle (max `16` rules) | Repo build & `BlindPolicyTab` |
| Browser-served ZK artifacts (`apps/web/public/zk/`) | `blind_policy.wasm` (`2.2 MB`), `blind_policy_final.zkey` (`1.3 MB`), `verification_key.json` (`3.8 KB`) | `ls -lh apps/web/public/zk/` |
| Groth16 proof footprint | `256 B` (`pi_a` `64 B` + `pi_b` `128 B` + `pi_c` `64 B`) | `zk.rs` |
| Measured Groth16 client/Node prove time | **`456 ms`** (live browser QA), **`580 ms`** (deploy proof), **`622 ms`** (`pnpm verify:testnet`) | Live Testnet runs (Dec 20, 2026) |
| ML-DSA-65 payload footprint (FIPS 204) | `1,952 B` pk · `3,309 B` sig · `4,032 B` sk (`5,261 B` pk + sig) | FIPS 204 / OpenQuantumSafe / `crypto.ts` |
| Automated verification coverage | `24` Rust tests (`23` bellvault + `1` factory) · `15` Vitest tests · `6/6` live Testnet flows | `cargo test`, `pnpm test`, `pnpm verify:testnet` |
| Live RPC `getEvents` retention window quirk | `<= 10,000` ledgers returns events; `15,000` silently returns `0` events on `soroban-testnet.stellar.org` | Direct Node test (Dec 20, 2026) |
| Exact Soroban CPU instructions & stroop fees (live Mainnet) | **`[MATERIAL GAP]`** — Testnet tx builders set static generous ceilings (`100,000–500,000` stroops in `client.ts`); exact dynamic CPU/mem breakdown of `ml_dsa_65_verify` vs `bn254().pairing_check` was not benchmarked from Soroban `meta` XDR | Not yet measured |

### 4.3 Cross-Chain Feasibility Comparison (Why Stellar 2026 Specifically?)

| Capability | Stellar Protocol 30 (Dec 2026) | Ethereum L1 (Dec 2026) | Solana Mainnet (Dec 2026) |
|---|---|---|---|
| **Native ML-DSA Host Verification** | **LIVE on mainnet & testnet** (CAP-87: ML-DSA-44/65/87) | Not native yet; roadmap targets **H1 2027 (*Hegotá*)** / smart-contract verifiers historically heavy (up to 8M+ gas before Fireblocks optimizations) | Prototype clusters ran ML-DSA-44 (>21k TPS); native mainnet asset/consensus PQC targets **February 2027** (8–12 KB tx v1 upgrade) |
| **Native BN254 Pairing + Poseidon** | **LIVE** (Protocol 25, CAP-74/75) | BN254 precompiles live (EIP-196/197); Poseidon not a native precompile | No native BN254 pairing + Poseidon host combo comparable to EIP-197 + CAP-75 |
| **Native Muxed Contract Addresses (`2⁶⁴` per vault)** | **LIVE** (CAP-84 `W…` StrKeys, zero per-address rent) | Requires deterministic `CREATE2` clone/forwarder contracts per invoice (deployment gas + sweep txns) | Uses PDAs / ATAs per customer (rent-exempt lamport deposits per account) |
| **Delegated Smart-Account Auth** | **LIVE** (Protocol 27, CAP-71 `delegate_auth`) | Available via ERC-4337 / ERC-7579 / ERC-7702 | Available via Squads / custom PDAs |

*Synthesis:* While individual pieces exist or are scheduled elsewhere, **Stellar Protocol 30 is the only mainnet L1 in December 2026 where Detent runs natively end-to-end with zero proxy contracts, zero per-invoice rent, and sub-second browser proving (`456–622 ms`).**

---

## 5. Competitive & Ecosystem Matrix (RQ2)

| Product / Stack | Ecosystem | Primary Job | Virtual IBAN / Memo-less Routing | Hidden Spending Policies (ZK) | Native Post-Quantum Custody | One-Way Q-Day Circuit Breaker |
|---|---|---|---|---|---|---|
| **Detent (BellVault v2)** | Stellar P30 | Institutional treasury + Q-Day fail-safe | **Yes** (`W…`, `2⁶⁴` per vault, zero DB) | **Yes** (BN254 Groth16 + Poseidon root) | **Yes** (CAP-87 ML-DSA-65) | **Yes** (Local + Global Canary `#16`) |
| **OpenZeppelin Smart Account Kit** | Stellar | Modular passkey (`secp256r1`) smart wallets + relayer | Not built-in (needs custom CAP-84 layer) | No (plaintext policies/context rules) | No native ML-DSA-65 preset yet | No |
| **OpenZeppelin Confidential Tokens** | Stellar | Confidential SEP-41 token balances & amounts (known parties) | N/A (token wrapper, not account) | Different layer (hides *balances/amounts*, not *policy rules*) | No (Grumpkin / UltraHonk classical) | No |
| **Stellar Private Payments (SPP)** | Stellar | Shielded privacy pool breaking linkability | N/A (pool) | No (pool compliance, not corporate allowlist rules) | No (classical ZK) | No |
| **Safe** | Ethereum / EVM | Multi-sig smart-account treasury | Requires `CREATE2` clones | Experimental / custom modules | Custom contract verifier (no native L1 precompile) | No |
| **Squads** | Solana | Multisig & smart-account treasury | PDAs / ATAs (rent per account) | No | Building hybrid ML-DSA-44 / Falcon-512 ahead of Feb 2027 | No |
| **Fireblocks** | Multi-chain (Custodial/MPC) | Enterprise MPC custody + policy engine | Off-chain custodial vault routing | Off-chain policy engine (trusted SaaS) | Active PQC roadmap (API keys, EVM ML-DSA research, hybrid sigs) | Off-chain incident response |

**Strategic Differentiation:**  
- **Orthogonal to Privacy Pools / Confidential Tokens:** Detent avoids the saturated mixer/shielded-pool trap. It hides *who a CFO allows to be paid and up to what cap*, not illicit transaction origins. It can even compose *on top of* SEP-41 Confidential Tokens in the future for both confidential policy AND confidential balance.  
- **On-Chain Self-Custody vs. Fireblocks:** Fireblocks enforces corporate policies off-chain inside trusted MPC/SaaS infrastructure. Detent enforces policy constraints trustlessly inside Soroban `__check_auth` with zero backend database.

---

## 6. Market Fit, Institutional Economics & Q-Day Threat Model (RQ3)

### 6.1 Stellar 2026 Institutional Scale (Primary & Quarterly Sources)
- **Payment Volume Surge:** Stellar Q3 2026 total payment and transfer volume reached **$33.2 billion** (`+71% QoQ`), accelerating to **$18.5 billion in October 2026 alone**. Stablecoin transfers reached **$11.4 billion in Q2** (`+72% QoQ`) and **$25.1 billion in Q3** (`+121% QoQ`)—representing nearly **80%** of total payment volume. *(Level II: Stellar Q2/Q3 2026 reports; Level IV: Blockworks, Altcoin Buzz).*
- **Tokenized Treasuries & RWA Scale:** Total RWA market cap on Stellar surpassed **$4.12 billion by end of Q3 2026** (`>6× YoY`) and crossed **$5 billion** late in the year. Flagship institutional assets include:
  - **SAFO** (Spiko / Amundi euro T-bill overnight swap fund — >`$2.38B` globally, helping Stellar capture ~`42%` of tokenized non-US government debt).
  - **BENJI** (Franklin Templeton `FOBXX` U.S. government money market fund — >`$1.1B` recorded on Stellar).
  - **SWEEP** (State Street Investment Management & Galaxy liquidity sweep integration).
- **The Missing-Memo Reconciliation Tax:** Centralized platforms pooling XLM/stablecoin deposits rely on brittle numeric/text memos; missing or typoed memos strand funds in master accounts requiring manual support appeals and retrieval fees *(Level V: exchange recovery docs)*. **[MATERIAL GAP]:** No public industry-wide audit quantifies the exact dollar volume or ticket percentage of Stellar deposits delayed annually by missing memos; citing this qualitatively rather than inventing a percentage keeps the thesis rigorous.

### 6.2 Regulatory PQC Timeline Pressure (Why Build Q-Day Failover *Today*?)
- **NIST FIPS 204 (ML-DSA):** Finalized standard defining three parameter sets:
  - `ML-DSA-44` (Category 2, ~AES-128): `1,312 B` pk · `2,420 B` sig
  - `ML-DSA-65` (Category 3, ~AES-192): `1,952 B` pk · `3,309 B` sig *(currently wired in Detent)*
  - `ML-DSA-87` (Category 5, ~AES-256): `2,592 B` pk · `4,627 B` sig
- **NIST IR 8547:** Deprecates classical quantum-vulnerable public-key signatures (RSA, ECDSA, **Ed25519**) **after 2030** and **disallows them after 2035**.
- **NSA CNSA 2.0 (CNSSP 15):**
  - **Jan 1, 2027** (days away from Dec 2026!): New National Security System acquisitions must natively support CNSA 2.0.
  - **Dec 31, 2030:** Legacy non-compliant networking/signing systems phased out.
  - **Dec 31, 2033:** Full transition across cloud, browsers, OS, and niche devices.
  - **Critical Compliance Detail:** **CNSA 2.0 mandates `ML-DSA-87` (NOT `ML-DSA-65`)** for general digital signatures. `ML-DSA-65` satisfies general federal/NIST FIPS 204 guidance, while regulated defense/sovereign/tier-1 banking buyers aligned with CNSA 2.0 will ask for `ML-DSA-87` (which CAP-87 already supports!).

### 6.3 Why the Quantum Canary Matters Economic-Game-Theoretically
Most smart accounts face a **dual failure mode** on Q-Day: either they stay on classical keys and get drained via Shor's algorithm, or they force users into slow, manual, panicked address migrations *while* classical keys are already breaking. Detent turns Q-Day detection into an **incentivized, permissionless, one-way circuit breaker**:
- Anyone (white-hat, validator, treasury watcher, even a rational attacker) who cracks the Ed25519 canary key earns a deterministic XLM bounty—and simultaneously locks **both** classical Ed25519/CAP-71 **and** classical BN254 Groth16 lanes with zero human latency.
- Crucially, **inbound `W…` deposit addresses never change**, so external counterparties, banks, and invoice senders suffer zero migration break.

---

## 7. Devil's Advocate & Critical Risk Analysis (RQ4)

Unsparing critique of every assumption and vulnerability in Detent's current Testnet architecture:

### Critical / High-Severity Risks
1. **Trusted Setup Concentration in `circuits/build-circuit.mjs` (Severity: CRITICAL for Mainnet)**  
   Detent currently uses deterministic hackathon beacon constants for Powers of Tau and `snarkjs.zKey.newZKey` (local CSPRNG) for Phase 2. Whoever retains the Phase 2 toxic waste could forge arbitrary BN254 Groth16 proofs satisfying any `policy_root`, draining the vault up to the blind policy lane *prior to Q-Day*.  
   *Mitigation:* Replace with a multi-party trusted setup ceremony (with published transcripts/attestations) or migrate to a transparent/universal PQ-friendly proof system as Soroban host support matures.
2. **Post-Q-Day Confidentiality Collapse (Severity: HIGH)**  
   When the Quantum Canary trips, Detent correctly disables BN254 Groth16 because BN254 pairings are vulnerable to quantum discrete-log attacks. However, that creates a **post-Q-Day privacy gap**: treasury payouts must revert to transparent `MasterMlDsa65` sweeps until a **post-quantum ZK proof system** (e.g., hash-based STARK / lattice-based SNARK) is natively verifiable on Soroban.
3. **Canary Key Custody & False-Positive Bricking (Severity: HIGH)**  
   Because `is_quantum_emergency` is intentionally **irreversible (one-way)**, an accidental leak of the Ed25519 canary private key—*without* any quantum computer—permanently bricks daily Ops Bot automation (`DelegateEd25519`, `DelegateCap71`) and `ZkBlindPolicy` on every vault linked to that canary (especially catastrophic if the **Factory Global Canary** key leaks!).  
   *Mitigation:* Split canary generation across an offline air-gapped HSM or threshold DKG; separate per-vault vs global canary governance; add a clearly documented emergency recovery runbook (`MasterMlDsa65` sweep -> deploy fresh vault only if false positive occurred).
4. **Permissionless Canary Bounty Front-Running (Severity: MEDIUM)**  
   As honestly noted in `README.md`, a mempool observer can copy a valid `trip_quantum_canary` Ed25519 signature and swap the `claimant` address to steal the bounty. Crucially, the security invariant (`is_quantum_emergency = true`) *still succeeds*, so this affects only economic incentive fairness (weakening the white-hat payout guarantee).  
   *Mitigation:* Optional commit-reveal bounty claim window or fixed treasury-designated sentinel reward.

### Operational & Ecosystem Risks
5. **Soroban RPC `getEvents` Window Truncation (Severity: HIGH for Accounting)**  
   Empirically verified on `soroban-testnet.stellar.org`: requesting `15,000` ledgers silently returns `0` events, whereas `<= 10,000` ledgers returns live `to_muxed_id` deposits. At ~5-second ledgers, `9,000` ledgers is only **~12.5 hours** of live history! Any CFO reopening Detent the next morning would see `0` recent deposit events unless backed by a persistent indexer.  
   *Mitigation:* Pair `@bellvault/sdk` with Stellar **Galexie** or **Mercury** (or a lightweight read-only Postgres/ClickHouse indexer syncing `transfer` events continuously).
6. **CAP-84 `W…` Adoption Lag in Wallets & Exchanges (Severity: MEDIUM-HIGH)**  
   While `@stellar/stellar-sdk 17.3+`, Go `v0.8+`, and Java `v6.0+` support `W…` StrKeys, real-world exchanges and legacy wallets often hardcode regex checks allowing only `G…`, `M…`, or `C…` destinations.  
   *Mitigation:* Provide dual-display UX (primary `W…` QR/address + fallback base `C…` with explicit compatibility check), plus ship compatibility probes against Varial and major anchors.
7. **ML-DSA-65 vs. ML-DSA-87 & Signature Resource Fees (Severity: MEDIUM)**  
   `ML-DSA-65` does not satisfy CNSA 2.0's strict `ML-DSA-87` mandate, and `3,309 B` signatures (`4,627 B` for ML-DSA-87) increase transaction size, ledger fee cost, and hardware-wallet signing UX complexity (most consumer hardware wallets in 2026 do not yet support FIPS 204 ML-DSA natively).  
   *Mitigation:* Add parameter-set agility (`MlDsaParamSet::MlDsa65 | MlDsa87`) in `auth.rs` + measure exact Soroban CPU/memory/stroop costs on Mainnet simulations.
8. **Global Blind-Policy Replay / Spend-Limit Tracking (Severity: MEDIUM — Design Nuance)**  
   Notice in `contracts/bellvault/src/zk.rs` that `verify_blind_policy_batch` binds `payloadField` (preventing cross-tx replay of a proof) and enforces the **per-tx cap** against `batch_total`, **but does NOT track a private rolling 24-hour spend accumulator** inside the ZK circuit. A compromised prover key holding the private rule could emit multiple valid sequential payouts right at the per-tx cap.  
   *Mitigation:* Add a public or nullifier-tracked daily budget bucket (or combine `ZkBlindPolicy` with an optional vault-level public daily ceiling) before mainnet use.
9. **LocalStorage Secret Persistence in Browser Demo (Severity: MEDIUM for Real Users)**  
   `apps/web/src/lib/wallet.ts` stores the ephemeral Sandbox's `pqSecretKeyHex`, `canarySecret`, and private `blindPolicyRules` in plaintext `window.localStorage`. Fine for a zero-friction Friendbot Testnet demo; unacceptable for real funds (XSS exfiltration risk).  
   *Mitigation:* Keep Sandbox clearly labeled Testnet-only; for production, store master keys in air-gapped HSM/KMS and private policy trees in encrypted client vaults (WebCrypto + passkey-derived key).

---

## 8. Prioritized Path to Mainnet Production

| Priority | Milestone | Concrete Deliverable | Target |
|---|---|---|---|
| **P0** | **External Audit & Formal ZK Review** | Independent Soroban Rust audit (`contracts/bellvault`, `contracts/factory`) + R1CS constraint audit of `circuits/blind_policy.circom` | Pre-Mainnet Gate |
| **P0** | **Auditable Groth16 MPC Ceremony** | Replace deterministic hackathon beacon / `newZKey` with multi-party Powers of Tau + Phase 2 ceremony (or universal verifier) | Pre-Mainnet Gate |
| **P0** | **Add Daily Spend Cap to ZK Lane** | Enforce an on-chain rolling 24h ceiling (or epoch nullifier counter) on `ZkBlindPolicy` so per-tx proofs cannot be looped repeatedly | Contract v3 |
| **P1** | **Persistent Event Indexer Adapter** | Ship a `Galexie` / `Mercury` adapter alongside `SorobanRpcAdapter` to eliminate the `9,000`-ledger (~12.5h) RPC window limit | Production Ops |
| **P1** | **CAP-87 `ML-DSA-87` Agility + Cost Benchmarks** | Support `ML-DSA-87` for CNSA 2.0 buyers and publish exact Soroban CPU instructions, memory bytes, and XLM fees for all 3 auth lanes | Contract v3 |
| **P1** | **Fix Protocol Attribution in Docs** | Update `CAP-88` references from "Protocol 28" to **"Protocol 30 ('Bell')"** in `README.md` / `AGENTS.md` | Quick Win |
| **P2** | **Compose with OZ Confidential Tokens & Smart Account Kit** | Support SEP-41 confidential balances for payouts *and* optional passkey (`secp256r1`) Tier-1 daily signers via CAP-71 | Ecosystem Fit |
| **P2** | **Hardened Key Management & `W…` Compatibility Matrix** | Air-gapped HSM signing CLI for `MasterMlDsa65/87`, threshold canary custody, and automated Varial / anchor `W…` acceptance report | Institutional Launch |

---

## 9. Acknowledged Limitations & Material Gaps

- **`[MATERIAL GAP]` Live Mainnet Resource Benchmarks:** Exact Soroban CPU instruction counts, memory peaks, and dynamic stroop fees for `ml_dsa_65_verify`, `ml_dsa_87_verify`, and `bn254().pairing_check` were not pulled from Mainnet transaction `meta` XDR in this study.
- **`[MATERIAL GAP]` Empirical Missing-Memo Loss Data:** No peer-reviewed or exchange-published dataset quantifies annual dollar losses or ticket volumes from omitted XLM memos.
- **`[MATERIAL GAP]` Third-Party `W…` Wallet/Exchange Matrix:** No live test was executed against centralized exchanges or all Stellar Wallets Kit providers (only SDK support docs and local `@stellar/stellar-sdk 17.4.0` were verified).
- **`[MATERIAL GAP]` Institutional Pricing / Willingness-to-Pay:** Market fit is inferred from network volume, RWA growth, and regulatory deadlines—not primary customer interviews.

---

## 10. Verified Primary References

### Stellar Protocol Specifications & Official Docs
1. Stellar Development Foundation. *CAP-0071: Authentication Delegation and Address-Bound Soroban Credentials.* GitHub: https://github.com/stellar/stellar-protocol/blob/master/core/cap-0071.md
2. Stellar Development Foundation. *CAP-0084: Muxed Contract Addresses.* GitHub: https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md
3. Stellar Development Foundation. *CAP-0087: Host Functions for ML-DSA Signature Verification.* GitHub: https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md
4. Stellar Development Foundation. *CAP-0088: Millisecond-Resolution Close Times.* GitHub: https://github.com/stellar/stellar-protocol/blob/master/core/cap-0088.md
5. Stellar Development Foundation. *Protocol 25 "X-Ray" Upgrade Guide (BN254 & Poseidon).* https://stellar.org/blog/developers/stellar-x-ray-protocol-25-upgrade-guide
6. Stellar Development Foundation. *Protocol 27 "Zipper" Upgrade Guide (Delegated Auth).* https://stellar.org/blog/foundation-news/stellar-zipper-protocol-27-upgrade-guide
7. Stellar Development Foundation. *Protocol 30 "Bell" Upgrade Guide (CAP-84, CAP-87, CAP-88).* https://stellar.org/blog/developers/bell-protocol-30-upgrade-guide
8. Stellar Development Foundation. *Q2 2026 & Q3 2026 Ecosystem Reports (Payment Volume & RWAs: SAFO, BENJI, SWEEP).* https://stellar.org/blog/foundation-news/q3-2026-the-rail-put-to-work

### Post-Quantum Cryptography & Regulatory Standards
9. National Institute of Standards and Technology (NIST). *FIPS 204: Module-Lattice-Based Digital Signature Standard (ML-DSA).* Parameter sizes via NIST / OpenQuantumSafe: https://openquantumsafe.org/liboqs/algorithms/sig/ml-dsa.html
10. National Institute of Standards and Technology (NIST). *NIST IR 8547: Transition to Post-Quantum Cryptography Standards (2030 deprecation / 2035 disallowance).* https://csrc.nist.gov/pubs/ir/8547/ipd
11. National Security Agency (NSA). *Commercial National Security Algorithm Suite 2.0 (CNSA 2.0) / CNSSP 15.* (ML-DSA-87 mandate; 2027/2030/2033 milestones).

### Ecosystem & Cross-Chain Comparables
12. OpenZeppelin. *Confidential Tokens on Soroban & Smart Accounts Documentation.* https://docs.openzeppelin.com/stellar-contracts/tokens/confidential/confidential
13. Stellar Development Foundation. *Smart Account Kit.* https://github.com/stellar/smart-account-kit
14. Solana Foundation. *Post-Quantum Roadmap (ML-DSA-44, Feb 2027 target).* https://solana.com
15. Ethereum Foundation. *Post-Quantum Execution & Account Abstraction Roadmap (Hegotá H1 2027 target).* https://ethereum.org
16. Fireblocks Research. *Post-Quantum Migration & EVM ML-DSA Verification Optimizations.* https://www.fireblocks.com

### Repository Ground-Truth Artifacts
17. Live Testnet Deployment Registry: [deployments.testnet.json](file:///Users/zorak/Downloads/stellar%20hackathon/packages/sdk/src/deployments.testnet.json)
18. Smart-Contract Core: [auth.rs](file:///Users/zorak/Downloads/stellar%20hackathon/contracts/bellvault/src/auth.rs), [zk.rs](file:///Users/zorak/Downloads/stellar%20hackathon/contracts/bellvault/src/zk.rs), [canary.rs](file:///Users/zorak/Downloads/stellar%20hackathon/contracts/bellvault/src/canary.rs), [policy.rs](file:///Users/zorak/Downloads/stellar%20hackathon/contracts/bellvault/src/policy.rs), [errors.rs](file:///Users/zorak/Downloads/stellar%20hackathon/contracts/bellvault/src/errors.rs)
19. SDK Event Reconciler & Client: [events.ts](file:///Users/zorak/Downloads/stellar%20hackathon/packages/sdk/src/events.ts), [client.ts](file:///Users/zorak/Downloads/stellar%20hackathon/packages/sdk/src/client.ts), [crypto.ts](file:///Users/zorak/Downloads/stellar%20hackathon/packages/sdk/src/crypto.ts)
20. Circom 2 Circuit: [blind_policy.circom](file:///Users/zorak/Downloads/stellar%20hackathon/circuits/blind_policy.circom)

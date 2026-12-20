# AGENTS.md — Detent (BellVault v2 Core) Judge & Automated Verification Runbook

This repository implements **Detent** (powered by **BellVault v2 — "The Full Orbit Trinity"**) on **Stellar Protocol 30 ("Bell") Testnet** — fusing CAP-84 `W…` Virtual IBANs (Protocol 30), BN254 Groth16 + Poseidon Blind Spending Policies (Protocol 25), CAP-87 FIPS 204 ML-DSA-65 + Live Quantum Canary Circuit Breaker (Protocol 30), and CAP-71 Delegated Auth (Protocol 27) — with zero database dependencies and zero required secrets.

## One-Command Local Demo

```bash
pnpm install && pnpm dev
```

Serves the Next.js 15 Treasury Console & 60s 6-Proof Lab at `http://localhost:3000`.

## Full Automated Verification Commands

Run in order from the repository root:

```bash
# 1. Soroban Rust smart contracts (24 tests: 23 bellvault + 1 bellvault-factory)
cargo test --workspace

# 2. Reproducible Protocol 30 WASM builds (bellvault.wasm + bellvault_factory.wasm)
stellar contract build

# 3. @bellvault/sdk Vitest suite (15 tests across 4 files) + TypeScript & Next.js 15 production builds
pnpm test && pnpm build

# 4. Live Stellar Protocol 25/27/30 Testnet end-to-end verification (all 6 on-chain flows)
pnpm verify:testnet

# Optional: rebuild Circom 2 circuit artifacts under apps/web/public/zk/ & circuits/zk_test_vector.json
pnpm build:zk
```

## Live v2 Testnet Contract IDs (`packages/sdk/src/deployments.testnet.json`)

- **BellVaultFactory (v2):** `CCEHSESZRVK3MI4C77ZDCX7TWT7L6ZDJTT3OQMPPR3KLUHOCIKY6MUK3`
- **Pre-Seeded Demo BellVault:** `CAVAV3OAE5C67G365BSSDHP6WBFY6YFCY5D3ABQHVNUVEZOYENDCCXXN`
- **Canary-Tripped Q-Day Proof Vault:** `CC7YJDHJ4T4677RXPC645VUDVPTJCKEMZXZAYLOSEDSHZ77FUEWLH5JT`
- **Native XLM SAC (Testnet):** `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- **BellVault WASM Hash:** `176f27d6919aa164e65c116c306a5bfec8257dbed7ecaa517ae0652de06fb9a4`
- **RPC Endpoint:** `https://soroban-testnet.stellar.org`

## Key Architectural Invariants

1. **`contracts/bellvault/src/zk.rs`:** Verifies Protocol 25 BN254 Groth16 proofs (`pi_a` 64B, `pi_b` 128B, `pi_c` 64B) via `env.crypto().bn254().pairing_check` over the exact public inputs `[policyRoot, recipientField, tokenField, amount, payloadField]`. Encodes addresses via SHA-256(utf8 StrKey) with byte 0 zeroed and payloads with byte 0 zeroed so all field elements stay `< r`, requires homogeneous `(token, recipient)` across the batch, accumulates `batch_total`, rejects self-calls (`SelfCallRequiresMaster #14`), and handles muxed `W…`/`M…` destinations.
2. **`contracts/bellvault/src/canary.rs`:** Implements permissionless `trip_quantum_canary` (`b"BELLVAULT-QDAY-CANARY-V1"` Ed25519 signature check + capped bounty payout + `QuantumCanaryTripped` event). `is_quantum_emergency` returns `true` when either the vault's local canary OR its parent factory's global canary is tripped, causing `auth.rs` to permanently reject `DelegateEd25519`, `DelegateCap71`, and `ZkBlindPolicy` with `QuantumEmergencyPqOnly (#16)` while leaving `MasterMlDsa65` active.
3. **`contracts/bellvault/src/policy.rs`:** Accumulates transfer totals across every `Context::Contract` in `auth_contexts` to prevent single-entry batch-split limit bypasses, rejects any self-call targeting `env.current_contract_address()` from delegates (`SelfCallRequiresMaster #14`), and handles CAP-88 same-second consecutive ledger timestamps safely.
4. **`contracts/bellvault/src/auth.rs`:** Enforces FIPS 204 ML-DSA-65 verification (`1,952`-byte public key, `3,309`-byte signature, domain context `b"bellvault-p30-v1"`) via `env.crypto().ml_dsa_65_verify`, enforces strict `DelegateCredential::Ed25519` vs `DelegateCredential::Cap71` isolation, gates all non-PQ auth modes behind `is_quantum_emergency` (`#16`) and `is_frozen` (`#3`), and extends TTLs on active blind-policy and delegate entries.
5. **`contracts/factory/src/lib.rs`:** Binds `salt` to `ml_dsa_pub_key` via SHA-256 to prevent precomputed-address front-running, stores vault addresses in indexed persistent storage (`VaultByIndex(u32)` with bounded `list_vaults` capped at 50), passes `Some(factory_addr)` to each deployed vault, and exposes a permissionless `trip_global_canary` (`b"BELLVAULT-GLOBAL-QDAY-CANARY-V1"`) flag checked by deployed vaults.
6. No private keys or `.env` secrets are committed anywhere in the repository. Note that the contracts are an unaudited Testnet preview and `circuits/build-circuit.mjs` uses a hackathon Groth16 setup (see `README.md`).

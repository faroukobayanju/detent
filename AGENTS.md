# AGENTS.md — BellVault Judge & Automated Verification Runbook

This repository implements **BellVault** on **Stellar Protocol 30 ("Bell") Testnet** with zero database dependencies and zero required secrets.

## One-Command Local Demo

```bash
pnpm install && pnpm dev
```

Serves the Next.js Treasury Console at `http://localhost:3000`.

## Full Automated Verification Commands

Run in order from the repository root:

```bash
# 1. Soroban Rust smart contracts (17 unit & security tests)
cargo test --workspace

# 2. Reproducible Protocol 30 WASM builds
stellar contract build

# 3. @bellvault/sdk Vitest suite (7 tests) + TypeScript & Next.js production builds
pnpm test && pnpm build

# 4. Live Stellar Protocol 30 Testnet end-to-end verification (7 on-chain assertions)
pnpm verify:testnet
```

## Live Testnet Contract IDs (`packages/sdk/src/deployments.testnet.json`)

- **BellVaultFactory:** `CDXQHE2DARARI36ASKB7WNISNJ3CYPOYYDOG72G4W5OHA7E5W4EPKJ2I`
- **Pre-Seeded Demo BellVault:** `CCY543PGULEQ62QZMQEIVZVLEJKJQCWCN52WJVH4Q2DWM67XPGKTOQKS`
- **Native XLM SAC (Testnet):** `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- **RPC Endpoint:** `https://soroban-testnet.stellar.org`

## Key Architectural Invariants

1. `contracts/bellvault/src/policy.rs` accumulates transfer totals across every `Context::Contract` in `auth_contexts` to prevent single-entry batch-split limit bypasses, rejects any self-call targeting `env.current_contract_address()` from delegates (`SelfCallRequiresMaster #14`), and handles CAP-88 same-second consecutive ledger timestamps safely.
2. `contracts/bellvault/src/auth.rs` enforces FIPS 204 ML-DSA-65 verification (`1,952`-byte public key, `3,309`-byte signature, domain context `b"bellvault-p30-v1"`) via `env.crypto().ml_dsa_65_verify`.
3. `contracts/factory/src/lib.rs` binds `salt` to `ml_dsa_pub_key` via SHA-256 to prevent precomputed-address front-running and stores vault addresses in indexed persistent storage (`VaultByIndex(u32)`) to avoid unbounded instance storage growth.
4. No private keys or `.env` secrets are committed anywhere in the repository.

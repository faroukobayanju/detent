# DoraHacks BUIDL Submission — Detent

Copy each section below directly into the corresponding field on the **Create a new Build** page for **Stellar Hacks: Full Orbit (2026 Year in Review)**.

---

## Upload Logo

Upload: `docs/brand/detent-mark-dark.png`

---

## Name of your Build

```text
Detent
```

---

## Brief description of this Build

```text
Post-quantum Soroban treasury with memo-less W… deposit addresses, private ZK spending policies, and a live Quantum Canary circuit breaker.
```

---

## Tags

```text
Stellar, Soroban, Post-Quantum, Zero-Knowledge, Treasury, Smart Account, Protocol 30
```

---

## Team Info

Fill in your team profile on DoraHacks (solo entrant or team members). All prize payees complete Didit identity verification and tax forms per Official Rules Section 7.

---

## Links

- **Website (`+ Website`):** `https://detent-stellar.vercel.app`
- **GitHub Repo (`+ GitHub Repo`):** *(Action required: `git remote -v` is currently unset in this local clone. Push the repo to a public GitHub, GitLab, or Bitbucket repository and paste that URL here. DoraHacks requires a public repo link.)*
- **Video (`+ Video`):** *(Action required: upload `docs/demo/detent-demo.mp4` — 1920x1080, 2m 50.5s, H.264/AAC with Kokoro voiceover, synced captions, and ambient bed — to YouTube or Loom, then paste the URL here.)*

---

## Contact Info

Private to organizers and DoraHacks support. Enter your reachable email and Telegram handle directly in the form.

---

## Describe your Build (Paste into Markdown Editor)

```markdown
### The problem

Stellar processed $18.5B in monthly payments and passed $5B in tokenized real-world assets in 2026. Companies running treasuries on a public ledger still face three operational failures.

1. **Dropped deposit memos.** Sharing one `G…` address forces every customer, bank, and AI agent to include a text memo. One missing memo breaks reconciliation and strands funds in support queues.
2. **Public spending rules.** Smart-account treasuries store vendor allowlists and per-transaction caps in plaintext contract storage. Anyone can read supplier relationships and payout thresholds on Stellar Expert.
3. **Painful post-quantum migrations.** Moving custody off Ed25519 under a quantum emergency normally means deploying new accounts and forcing every customer to update their deposit address.

### How it works

Detent runs all treasury custody and accounting inside a single Soroban `__check_auth` smart account (BellVault v3, 28.7 KB WASM) deployed on Stellar Protocol 30 "Bell" Testnet. It pairs four protocol upgrades shipped during 2026 with zero backend database and zero required secrets.

- **CAP-84 muxed contract addresses (`W…`, Protocol 30).** One vault derives 2^64 deterministic, zero-memo deposit addresses (`32B contract hash + 8B u64 ID`). Incoming transfers carry `to_muxed_id` in immutable SAC events. `@bellvault/sdk` reconciles every deposit straight from Soroban RPC `getEvents`.
- **BN254 Groth16 and Poseidon blind policies (Protocol 25).** Vendor allowlists and per-tx caps live in a depth-4 Poseidon Merkle tree committed on-chain as one opaque 32-byte `policy_root`. A payout submits a 256-byte Groth16 proof generated in the browser in about 615 ms to 653 ms and checked natively via `env.crypto().bn254().pairing_check` inside `__check_auth`, bounded by a rolling 24-hour `daily_limit`.
- **CAP-71 delegated auth and CAP-88 close times (Protocols 27 and 30).** Ops bots operate under isolated `Ed25519` or `Cap71` delegate policies with batch-split transfer accumulation, same-second-safe rolling 24-hour windows, and self-call blocking (`SelfCallRequiresMaster #14`).
- **CAP-87 ML-DSA-65 / ML-DSA-87 and the Quantum Canary (Protocol 30).** Master governance checks 3,309-byte FIPS 204 ML-DSA-65 signatures (1,952B public key) and supports in-place rotation to 4,627-byte CNSA 2.0 ML-DSA-87 (2,592B public key) with domain context `b"bellvault-p30-v1"`. A permissionless Ed25519 Quantum Canary armed with an XLM bounty sits on both each vault (`b"BELLVAULT-QDAY-CANARY-V1"`) and the factory (`b"BELLVAULT-GLOBAL-QDAY-CANARY-V1"`). If someone proves classical elliptic curves broke, `is_quantum_emergency` flips permanently to `true`. Both Ed25519/CAP-71 delegates and BN254 ZK proofs shut down with `QuantumEmergencyPqOnly (#16)`. The post-quantum master root stays active, and customer `W…` deposit addresses never change.

### Key features

- **Virtual IBANs (`W…`).** Derive any `0 .. 2^64-1` address with a QR code, register labeled pockets on-chain, deposit with zero memo, and reconcile live from Soroban RPC.
- **Delegated policies.** Configure ops bots with per-tx caps, rolling 24-hour limits, recipient allowlists, freeze/unfreeze controls, and revocation.
- **ZK Blind Policy Studio.** Inspect private browser-only vendor rules side-by-side with the opaque 32-byte `policy_root` on-chain, then generate and submit live 256-byte Groth16 proofs in the browser.
- **60-Second Red-Team Lab.** Click Launch Sandbox to spin up a fresh Friendbot-funded vault and run six live Testnet proofs from your browser: zero-memo `W…` deposit, allowed delegated payout, over-cap and rogue-recipient rejections (`#11`, `#9`, `#14`), 3,309B ML-DSA-65 freeze and sweep, BN254 Groth16 blind payout, and a live Quantum Canary lockout (`#16`) followed by a post-quantum survival sweep.
- **Protocol Inspector.** Decode raw 40-byte CAP-84 `W…` StrKeys, read live Quantum Canary status and ML-DSA key bytes, and open each verified contract or transaction on Stellar Expert.

### Tech stack

- **Smart contracts:** Rust, `soroban-sdk 30.0.0`, `stellar-cli 30.0.1` (`contracts/bellvault`, `contracts/factory`).
- **Zero-knowledge circuit:** Circom 2 (`3,084` constraints), `circomlib` Poseidon, `snarkjs` Groth16 over BN254.
- **TypeScript SDK:** `@bellvault/sdk`, `@stellar/stellar-sdk 17.4.0`, `@noble/post-quantum`, Vitest.
- **Web console:** Next.js 15, React 19, Tailwind CSS v4, deployed on Vercel at `https://detent-stellar.vercel.app`.
- **Network:** Stellar Protocol 30 "Bell" Testnet (`https://soroban-testnet.stellar.org`).

### Hackathon requirements

**Live demo:** `https://detent-stellar.vercel.app`

**Run locally (one command):**
```bash
pnpm install && pnpm dev
```
Open `http://localhost:3000`. No `.env` file or API keys are required.

**Automated verification:**
```bash
cargo test --workspace       # 26/26 Soroban contract tests (25 bellvault + 1 factory)
stellar contract build       # Reproducible Protocol 30 WASM builds
pnpm test && pnpm build      # 16/16 @bellvault/sdk Vitest tests + SDK & Next.js 15 builds
pnpm verify:testnet          # Live Testnet end-to-end proofs incl. ZK daily cap & ML-DSA-87 rotation
```

**Live v3 Testnet contract IDs (`packages/sdk/src/deployments.testnet.json`):**
- BellVaultFactory (v3): `CBTUBTOYBXOYRKKZGCMEHWENFDWQTJCD7PAEDB3UUM56ANF766YUV5RC`
- Pre-Seeded Demo Vault (v3): `CDRGYSQPD6KJS5FPZTK34ZQXT57OSV2JCPD4F5IHGPCM3JC3L6HD63QV`
- Canary-Tripped + ML-DSA-87 Proof Vault: `CAYNAXRPPPNH2MLCDSZV3RNBTGJ7IAIR7ANHPP2SU474SGWYOGVVBRTX`
- Native XLM SAC (Testnet): `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- BellVault v3 WASM Hash: `ad11fc5aa7568449672d7f6a2def03cc586e6237c52ba3d5170d4e4aca4112f5`

**Selected verified v3 Testnet transaction hashes:**
- Factory deploy Demo Vault: `487c1922aea669ff26e8232e2d89133e01c25f63818d6ad36500f351b533f858`
- Set blind policy root + 100 XLM daily cap: `a12aa279694d87ef8c29fc6ac153dc8073c4e5f127d14956a6c97a12552cd9f1`
- Zero-memo CAP-84 `W…` deposit (`#1042`, 250 XLM): `5c394119cf1dd228a17c49a0e043484d0150e7e77fc270c165e65aca3a8f594b`
- Second CAP-84 `W…` deposit (`#2088`, 180 XLM): `00ac6ce2d090bb70f733e65f74655de46497e5c91c648ea9ad9796bffb915eb3`
- Allowed delegated payout: `64d5fdacdf99d9a26272be39144309f7cc15b1c65f63168f16667354a21fd286`
- BN254 Groth16 blind policy payout (`653 ms` prove): `c49e13e03f7250b495444387dbaebe40b8a07c09c056bc1e3fa00513c524ee5c`
- ML-DSA-65 freeze (3,309B sig): `7c45590465e04a6ca883b99673673e19c34ce70ff0450d3c0a69662df8bac038`
- ML-DSA-65 sweep while frozen (3,309B sig): `200c867f44f99ee20ff49cd8e313d66b1036c7d9adad7a4773790f1c537eef25`
- Trip live Quantum Canary breaker: `329fd38797e21f5bbdb3f2dbca71f73d9a34766f7041841c6c93e52c86e8b07f`
- Post-canary ML-DSA-65 survival sweep: `9f2479a4e1fe4141f39aad00db876697977c2c7e77a2dc084e50552f9cdd3d81`
- Rotate root `ML-DSA-65 -> ML-DSA-87` (CNSA 2.0): `48a50b42fee279b7e94817e6ec6cba34bf4310a5e0711dfc8a47d92f24bdfc1c`
- CNSA 2.0 ML-DSA-87 sweep (4,627B sig): `2c6ee61e3274d6952316538de7c63a96fdf42267b5e1a4b18b518e503bb8cd21`

**Honest disclosures:**
- Unaudited Testnet preview. Do not deploy to mainnet with real funds without an independent security audit.
- `circuits/build-circuit.mjs` uses a hackathon Groth16 trusted setup. Production deployments require a multi-party ceremony.
- Console screenshots in `docs/screenshots/` were captured on the v2 UI build (`CAVAV…CXXN`); all live SDK calls and `deployments.testnet.json` target the verified v3 contracts above.
- No private keys or `.env` secrets are committed to the repository.
```

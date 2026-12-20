use soroban_sdk::{contracttype, Address, Bytes, BytesN, String, Vec};

pub const ML_DSA_65_PK_LEN: u32 = 1952;
pub const ML_DSA_65_SIG_LEN: u32 = 3309;
pub const ML_DSA_87_PK_LEN: u32 = 2592;
pub const ML_DSA_87_SIG_LEN: u32 = 4627;
pub const ML_DSA_CONTEXT: &[u8] = b"bellvault-p30-v1";
pub const CANARY_DOMAIN_MSG: &[u8] = b"BELLVAULT-QDAY-CANARY-V1";
pub const ROLLING_WINDOW_SECS: u64 = 86_400;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DelegateEd25519Sig {
    pub signer: Address,
    pub public_key: BytesN<32>,
    pub signature: BytesN<64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ZkBlindProof {
    pub pi_a: BytesN<64>,
    pub pi_b: BytesN<128>,
    pub pi_c: BytesN<64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Groth16Vk {
    pub alpha_g1: BytesN<64>,
    pub beta_g2: BytesN<128>,
    pub gamma_g2: BytesN<128>,
    pub delta_g2: BytesN<128>,
    pub ic: Vec<BytesN<64>>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BlindPolicyConfig {
    pub policy_root: BytesN<32>,
    pub vk: Groth16Vk,
    pub enabled: bool,
    /// Optional rolling 24h ceiling in base units across all ZK blind-policy payouts (`0` = no daily cap).
    pub daily_limit: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct QuantumCanaryConfig {
    pub canary_pk: BytesN<32>,
    pub bounty_token: Address,
    pub bounty_amount: i128,
    pub tripped: bool,
    pub tripped_at: u64,
    pub claimant: Option<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum VaultSignature {
    /// Post-quantum FIPS 204 ML-DSA-65 signature (3,309 bytes) verified via CAP-87 host fn.
    MasterMlDsa65(Bytes),
    /// CNSA 2.0 post-quantum FIPS 204 ML-DSA-87 signature (4,627 bytes) verified via CAP-87 host fn.
    MasterMlDsa87(Bytes),
    /// Direct Ed25519 delegated signer proof subject to on-chain spending policy.
    DelegateEd25519(DelegateEd25519Sig),
    /// Protocol 27 CAP-71 native delegated signer proof (`env.custom_account().delegate_auth`).
    DelegateCap71(Address),
    /// Protocol 25 BN254 Groth16 blind policy proof hiding recipient/cap structure on-chain.
    ZkBlindPolicy(ZkBlindProof),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DelegateCredential {
    /// Direct Ed25519 public key (32 bytes) verified via `DelegateEd25519`.
    Ed25519(BytesN<32>),
    /// Protocol 27 CAP-71 delegated signer verified via `env.custom_account().delegate_auth`.
    Cap71,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DelegatePolicy {
    pub signer: Address,
    pub credential: DelegateCredential,
    pub label: String,
    pub token: Address,
    pub per_tx_limit: i128,
    pub daily_limit: i128,
    pub allowed_recipients: Vec<Address>,
    pub expires_at: u64,
    pub revoked: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SpendWindow {
    pub window_start: u64,
    pub window_spent: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PocketConfig {
    pub id: u64,
    pub label: String,
    pub token: Address,
    pub expected_amount: i128,
    pub assigned_delegate: Option<Address>,
    pub created_at: u64,
}

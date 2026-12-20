#![no_std]

pub mod auth;
pub mod canary;
pub mod errors;
pub mod policy;
pub mod storage;
pub mod types;
pub mod zk;

#[cfg(test)]
mod test_vectors;
#[cfg(test)]
mod test_vector_mldsa87;
#[cfg(test)]
mod test;

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contractimpl,
    crypto::Hash,
    Address, Bytes, BytesN, Env, String, Vec,
};

use crate::{
    errors::VaultError,
    types::{
        BlindPolicyConfig, DelegateCredential, DelegatePolicy, Groth16Vk, PocketConfig,
        QuantumCanaryConfig, SpendWindow, VaultSignature, ML_DSA_65_PK_LEN, ML_DSA_87_PK_LEN,
    },
};

#[contract]
pub struct BellVault;

#[contractimpl]
impl BellVault {
    /// Initializes a BellVault with a NIST FIPS 204 ML-DSA-65 (1,952 bytes) or
    /// CNSA 2.0 ML-DSA-87 (2,592 bytes) public key and an optional parent `BellVaultFactory`.
    pub fn __constructor(
        env: Env,
        ml_dsa_pub_key: Bytes,
        factory: Option<Address>,
    ) -> Result<(), VaultError> {
        let pk_len = ml_dsa_pub_key.len();
        if pk_len != ML_DSA_65_PK_LEN && pk_len != ML_DSA_87_PK_LEN {
            return Err(VaultError::InvalidPqKeyLength);
        }
        storage::set_pq_root(&env, &ml_dsa_pub_key);
        storage::set_frozen(&env, false);
        storage::set_quantum_emergency(&env, false);
        if let Some(factory_addr) = factory {
            storage::set_factory(&env, &factory_addr);
        }
        Ok(())
    }

    pub fn version(_env: Env) -> u32 {
        3
    }

    pub fn get_factory(env: Env) -> Option<Address> {
        storage::get_factory(&env)
    }

    pub fn get_pq_root(env: Env) -> Bytes {
        storage::get_pq_root(&env)
    }

    /// Returns the active FIPS 204 ML-DSA parameter set level (`65` or `87`).
    pub fn get_pq_level(env: Env) -> u32 {
        match storage::get_pq_root(&env).len() {
            ML_DSA_87_PK_LEN => 87,
            _ => 65,
        }
    }

    pub fn is_frozen(env: Env) -> bool {
        storage::is_frozen(&env)
    }

    /// Emergency freeze / unfreeze kill-switch. Requires MasterMlDsa65 auth via `__check_auth`.
    pub fn set_frozen(env: Env, frozen: bool) {
        env.current_contract_address().require_auth();
        storage::set_frozen(&env, frozen);
    }

    /// Rotates the post-quantum root key (ML-DSA-65 1,952B or CNSA 2.0 ML-DSA-87 2,592B)
    /// while preserving the vault's `C...` and all `W...` addresses.
    pub fn rotate_pq_root(env: Env, new_ml_dsa_pub_key: Bytes) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        let pk_len = new_ml_dsa_pub_key.len();
        if pk_len != ML_DSA_65_PK_LEN && pk_len != ML_DSA_87_PK_LEN {
            return Err(VaultError::InvalidPqKeyLength);
        }
        storage::set_pq_root(&env, &new_ml_dsa_pub_key);
        Ok(())
    }

    /// Registers or updates an Ed25519 delegated signer policy (per-tx cap, rolling 24h cap, recipient allowlist).
    #[allow(clippy::too_many_arguments)]
    pub fn set_delegate(
        env: Env,
        signer: Address,
        public_key: BytesN<32>,
        label: String,
        token: Address,
        per_tx_limit: i128,
        daily_limit: i128,
        allowed_recipients: Vec<Address>,
        expires_at: u64,
    ) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        if per_tx_limit <= 0 || daily_limit <= 0 || per_tx_limit > daily_limit {
            return Err(VaultError::InvalidAmount);
        }
        let policy = DelegatePolicy {
            signer,
            credential: DelegateCredential::Ed25519(public_key),
            label,
            token,
            per_tx_limit,
            daily_limit,
            allowed_recipients,
            expires_at,
            revoked: false,
        };
        storage::set_delegate(&env, &policy);
        Ok(())
    }

    /// Registers or updates a Protocol 27 CAP-71 delegated signer (smart contract or classic account).
    #[allow(clippy::too_many_arguments)]
    pub fn set_cap71_delegate(
        env: Env,
        signer: Address,
        label: String,
        token: Address,
        per_tx_limit: i128,
        daily_limit: i128,
        allowed_recipients: Vec<Address>,
        expires_at: u64,
    ) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        if per_tx_limit <= 0 || daily_limit <= 0 || per_tx_limit > daily_limit {
            return Err(VaultError::InvalidAmount);
        }
        let policy = DelegatePolicy {
            signer,
            credential: DelegateCredential::Cap71,
            label,
            token,
            per_tx_limit,
            daily_limit,
            allowed_recipients,
            expires_at,
            revoked: false,
        };
        storage::set_delegate(&env, &policy);
        Ok(())
    }

    pub fn revoke_delegate(env: Env, signer: Address) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        let mut policy = storage::get_delegate(&env, &signer).ok_or(VaultError::DelegateNotFound)?;
        policy.revoked = true;
        storage::set_delegate(&env, &policy);
        Ok(())
    }

    pub fn get_delegate(env: Env, signer: Address) -> Option<DelegatePolicy> {
        storage::get_delegate(&env, &signer)
    }

    pub fn list_delegates(env: Env) -> Vec<DelegatePolicy> {
        let addrs = storage::get_delegate_addresses(&env);
        let mut out = Vec::new(&env);
        for addr in addrs.iter() {
            if let Some(policy) = storage::get_delegate(&env, &addr) {
                out.push_back(policy);
            }
        }
        out
    }

    pub fn get_spend_window(env: Env, signer: Address) -> SpendWindow {
        storage::get_spend_window(&env, &signer)
    }

    /// Registers virtual pocket / invoice metadata for a deterministic `W...` muxed ID.
    pub fn register_pocket(
        env: Env,
        id: u64,
        label: String,
        token: Address,
        expected_amount: i128,
        assigned_delegate: Option<Address>,
    ) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        if expected_amount < 0 {
            return Err(VaultError::InvalidAmount);
        }
        let pocket = PocketConfig {
            id,
            label,
            token,
            expected_amount,
            assigned_delegate,
            created_at: env.ledger().timestamp(),
        };
        storage::set_pocket(&env, &pocket);
        Ok(())
    }

    pub fn remove_pocket(env: Env, id: u64) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        if !storage::remove_pocket(&env, id) {
            return Err(VaultError::PocketNotFound);
        }
        Ok(())
    }

    pub fn get_pocket(env: Env, id: u64) -> Option<PocketConfig> {
        storage::get_pocket(&env, id)
    }

    pub fn list_pockets(env: Env) -> Vec<PocketConfig> {
        let ids = storage::get_pocket_ids(&env);
        let mut out = Vec::new(&env);
        for id in ids.iter() {
            if let Some(pocket) = storage::get_pocket(&env, id) {
                out.push_back(pocket);
            }
        }
        out
    }

    /// Configures or updates the BN254 Groth16 blind policy verifier. Requires Master ML-DSA auth.
    /// `daily_limit` caps total rolling 24h ZK blind-policy payouts (`0` = no daily cap).
    pub fn set_blind_policy(
        env: Env,
        policy_root: BytesN<32>,
        vk: Groth16Vk,
        enabled: bool,
        daily_limit: i128,
    ) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        if vk.ic.len() != zk::GROTH16_IC_LEN {
            return Err(VaultError::InvalidZkProof);
        }
        if daily_limit < 0 {
            return Err(VaultError::InvalidAmount);
        }
        let cfg = BlindPolicyConfig {
            policy_root,
            vk,
            enabled,
            daily_limit,
        };
        storage::set_blind_policy(&env, &cfg);
        Ok(())
    }

    pub fn get_blind_policy(env: Env) -> Option<BlindPolicyConfig> {
        storage::get_blind_policy(&env)
    }

    pub fn get_blind_spend_window(env: Env) -> SpendWindow {
        storage::get_blind_spend_window(&env)
    }

    /// Configures the vault's Quantum Canary circuit breaker and optional bounty payout.
    /// Preserves `tripped = true` if already triggered so even master auth cannot un-trip it.
    pub fn configure_quantum_canary(
        env: Env,
        canary_pk: BytesN<32>,
        bounty_token: Address,
        bounty_amount: i128,
    ) -> Result<(), VaultError> {
        env.current_contract_address().require_auth();
        if bounty_amount < 0 {
            return Err(VaultError::InvalidAmount);
        }
        let (tripped, tripped_at, claimant) = match storage::get_quantum_canary(&env) {
            Some(prev) if prev.tripped => (true, prev.tripped_at, prev.claimant),
            _ => (false, 0, None),
        };
        let cfg = QuantumCanaryConfig {
            canary_pk,
            bounty_token,
            bounty_amount,
            tripped,
            tripped_at,
            claimant,
        };
        storage::set_quantum_canary(&env, &cfg);
        Ok(())
    }

    pub fn get_quantum_canary(env: Env) -> Option<QuantumCanaryConfig> {
        storage::get_quantum_canary(&env)
    }

    /// Permissionlessly trips the Quantum Canary with a valid Ed25519 signature over `CANARY_DOMAIN_MSG`.
    pub fn trip_quantum_canary(
        env: Env,
        claimant: Address,
        signature: BytesN<64>,
    ) -> Result<i128, VaultError> {
        canary::trip_quantum_canary(&env, claimant, signature)
    }

    pub fn is_quantum_emergency(env: Env) -> bool {
        canary::is_quantum_emergency(&env)
    }

    /// Upgrades contract WASM. Requires MasterMlDsa65 auth via `__check_auth`.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) {
        env.current_contract_address().require_auth();
        env.deployer()
            .update_current_contract(soroban_sdk::ContractExecutable::Wasm(new_wasm_hash));
    }
}

#[contractimpl]
impl CustomAccountInterface for BellVault {
    type Signature = VaultSignature;
    type Error = VaultError;

    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signatures: Self::Signature,
        auth_contexts: Vec<Context>,
    ) -> Result<(), Self::Error> {
        auth::verify_auth(&env, signature_payload, signatures, auth_contexts)
    }
}

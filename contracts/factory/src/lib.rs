#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, Bytes, BytesN,
    Env, Vec,
};

const TTL_THRESHOLD: u32 = 17_280;
const TTL_EXTEND_TO: u32 = 518_400;
const ML_DSA_65_PK_LEN: u32 = 1952;
const ML_DSA_87_PK_LEN: u32 = 2592;
const MAX_LIST_VAULTS: u32 = 50;
pub const GLOBAL_CANARY_DOMAIN_MSG: &[u8] = b"BELLVAULT-GLOBAL-QDAY-CANARY-V1";

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FactoryError {
    InvalidPqKeyLength = 1,
    CanaryAlreadyTripped = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
enum DataKey {
    Admin,
    VaultWasmHash,
    VaultCount,
    VaultByIndex(u32),
    GlobalCanaryPk,
    QuantumEmergency,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultDeployed {
    pub vault: Address,
    pub salt: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GlobalQuantumCanaryTripped {
    pub tripped_at: u64,
}

#[contract]
pub struct BellVaultFactory;

#[contractimpl]
impl BellVaultFactory {
    pub fn __constructor(
        env: Env,
        admin: Address,
        vault_wasm_hash: BytesN<32>,
        global_canary_pk: BytesN<32>,
    ) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::VaultWasmHash, &vault_wasm_hash);
        env.storage().instance().set(&DataKey::VaultCount, &0u32);
        env.storage()
            .instance()
            .set(&DataKey::GlobalCanaryPk, &global_canary_pk);
        env.storage()
            .instance()
            .set(&DataKey::QuantumEmergency, &false);
        extend_instance(&env);
    }

    pub fn version(_env: Env) -> u32 {
        3
    }

    pub fn global_canary_pk(env: Env) -> BytesN<32> {
        env.storage()
            .instance()
            .get(&DataKey::GlobalCanaryPk)
            .expect("factory uninitialized")
    }

    pub fn is_quantum_emergency(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::QuantumEmergency)
            .unwrap_or(false)
    }

    /// Permissionlessly trips the global Q-Day canary across all vaults deployed by this factory.
    pub fn trip_global_canary(env: Env, signature: BytesN<64>) -> Result<(), FactoryError> {
        if Self::is_quantum_emergency(env.clone()) {
            return Err(FactoryError::CanaryAlreadyTripped);
        }
        let pk = Self::global_canary_pk(env.clone());
        let msg = Bytes::from_slice(&env, GLOBAL_CANARY_DOMAIN_MSG);
        env.crypto().ed25519_verify(&pk, &msg, &signature);

        env.storage()
            .instance()
            .set(&DataKey::QuantumEmergency, &true);
        extend_instance(&env);

        GlobalQuantumCanaryTripped {
            tripped_at: env.ledger().timestamp(),
        }
        .publish(&env);

        Ok(())
    }

    pub fn vault_wasm_hash(env: Env) -> BytesN<32> {
        env.storage()
            .instance()
            .get(&DataKey::VaultWasmHash)
            .expect("factory uninitialized")
    }

    pub fn admin(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .expect("factory uninitialized")
    }

    pub fn vault_count(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::VaultCount)
            .unwrap_or(0)
    }

    pub fn update_wasm_hash(env: Env, new_hash: BytesN<32>) {
        let admin = Self::admin(env.clone());
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::VaultWasmHash, &new_hash);
        extend_instance(&env);
    }

    /// Deterministically deploys and initializes a new quantum-safe BellVault with an ML-DSA-65 root key.
    /// Binds `salt` to `ml_dsa_pub_key` via SHA-256 to prevent front-running precomputed vault addresses,
    /// and stores indexed vault entries in persistent storage to avoid unbounded instance storage growth.
    pub fn deploy_vault(
        env: Env,
        salt: BytesN<32>,
        ml_dsa_pub_key: Bytes,
    ) -> Result<Address, FactoryError> {
        let pk_len = ml_dsa_pub_key.len();
        if pk_len != ML_DSA_65_PK_LEN && pk_len != ML_DSA_87_PK_LEN {
            return Err(FactoryError::InvalidPqKeyLength);
        }
        let wasm_hash = Self::vault_wasm_hash(env.clone());

        let mut salt_preimage = Bytes::from_slice(&env, &salt.to_array());
        salt_preimage.append(&ml_dsa_pub_key);
        let bound_salt: BytesN<32> = env.crypto().sha256(&salt_preimage).into();

        let vault = env
            .deployer()
            .with_current_contract(bound_salt.clone())
            .deploy_contract(
                soroban_sdk::ContractExecutable::Wasm(wasm_hash),
                (ml_dsa_pub_key, Some(env.current_contract_address())),
            );

        let idx = Self::vault_count(env.clone());
        let entry_key = DataKey::VaultByIndex(idx);
        env.storage().persistent().set(&entry_key, &vault);
        env.storage()
            .persistent()
            .extend_ttl(&entry_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .set(&DataKey::VaultCount, &(idx + 1));
        extend_instance(&env);

        VaultDeployed {
            vault: vault.clone(),
            salt: bound_salt,
        }
        .publish(&env);

        Ok(vault)
    }

    /// Returns up to the most recent 50 deployed vaults (bounded read, DoS-safe).
    pub fn list_vaults(env: Env) -> Vec<Address> {
        let count = Self::vault_count(env.clone());
        let start = count.saturating_sub(MAX_LIST_VAULTS);
        let mut out = Vec::new(&env);
        for i in start..count {
            if let Some(addr) = env
                .storage()
                .persistent()
                .get::<DataKey, Address>(&DataKey::VaultByIndex(i))
            {
                out.push_back(addr);
            }
        }
        out
    }
}

fn extend_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

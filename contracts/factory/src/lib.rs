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

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FactoryError {
    InvalidPqKeyLength = 1,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
enum DataKey {
    Admin,
    VaultWasmHash,
    Vaults,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultDeployed {
    pub vault: Address,
    pub salt: BytesN<32>,
}

#[contract]
pub struct BellVaultFactory;

#[contractimpl]
impl BellVaultFactory {
    pub fn __constructor(env: Env, admin: Address, vault_wasm_hash: BytesN<32>) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::VaultWasmHash, &vault_wasm_hash);
        let empty: Vec<Address> = Vec::new(&env);
        env.storage().instance().set(&DataKey::Vaults, &empty);
        extend_instance(&env);
    }

    pub fn version(_env: Env) -> u32 {
        1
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

    pub fn update_wasm_hash(env: Env, new_hash: BytesN<32>) {
        let admin = Self::admin(env.clone());
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::VaultWasmHash, &new_hash);
        extend_instance(&env);
    }

    /// Deterministically deploys and initializes a new quantum-safe BellVault with an ML-DSA-65 root key.
    pub fn deploy_vault(
        env: Env,
        salt: BytesN<32>,
        ml_dsa_pub_key: Bytes,
    ) -> Result<Address, FactoryError> {
        if ml_dsa_pub_key.len() != ML_DSA_65_PK_LEN {
            return Err(FactoryError::InvalidPqKeyLength);
        }
        let wasm_hash = Self::vault_wasm_hash(env.clone());
        let vault = env
            .deployer()
            .with_current_contract(salt.clone())
            .deploy_contract(
                soroban_sdk::ContractExecutable::Wasm(wasm_hash),
                (ml_dsa_pub_key,),
            );

        let mut vaults = Self::list_vaults(env.clone());
        vaults.push_back(vault.clone());
        env.storage().instance().set(&DataKey::Vaults, &vaults);
        extend_instance(&env);

        VaultDeployed {
            vault: vault.clone(),
            salt,
        }
        .publish(&env);

        Ok(vault)
    }

    pub fn list_vaults(env: Env) -> Vec<Address> {
        env.storage()
            .instance()
            .get(&DataKey::Vaults)
            .unwrap_or_else(|| Vec::new(&env))
    }
}

fn extend_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

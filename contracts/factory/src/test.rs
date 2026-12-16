#![cfg(test)]

use soroban_sdk::{testutils::Address as _, Address, Bytes, BytesN, Env};

use crate::{BellVaultFactory, BellVaultFactoryClient, FactoryError};

const BELLVAULT_WASM: &[u8] = include_bytes!("../../../target/wasm32v1-none/release/bellvault.wasm");

#[test]
fn test_factory_deploys_initialized_bellvault_and_lists_it() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let wasm_hash = env.deployer().upload_contract_wasm(BELLVAULT_WASM);
    let factory_id = env.register(BellVaultFactory, (&admin, &wasm_hash));
    let client = BellVaultFactoryClient::new(&env, &factory_id);

    assert_eq!(client.version(), 1);
    assert_eq!(client.vault_wasm_hash(), wasm_hash);
    assert_eq!(client.list_vaults().len(), 0);

    // Reject invalid ML-DSA-65 public key length
    let salt_bad = BytesN::from_array(&env, &[1u8; 32]);
    let bad_pk = Bytes::from_slice(&env, &[0u8; 64]);
    assert_eq!(
        client.try_deploy_vault(&salt_bad, &bad_pk),
        Err(Ok(FactoryError::InvalidPqKeyLength))
    );

    // Deploy real BellVault WASM with 1,952-byte ML-DSA-65 public key
    let salt = BytesN::from_array(&env, &[42u8; 32]);
    let pk = Bytes::from_slice(&env, &[0x5au8; 1952]);
    let vault_addr = client.deploy_vault(&salt, &pk);

    let vaults = client.list_vaults();
    assert_eq!(vaults.len(), 1);
    assert_eq!(vaults.get(0).unwrap(), vault_addr);

    // Update wasm hash requires admin auth and updates stored hash
    let new_hash = BytesN::from_array(&env, &[9u8; 32]);
    client.update_wasm_hash(&new_hash);
    assert_eq!(client.vault_wasm_hash(), new_hash);
}

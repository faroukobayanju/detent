#![cfg(test)]

use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{testutils::Address as _, Address, Bytes, BytesN, Env, Symbol, Vec};

use crate::{BellVaultFactory, BellVaultFactoryClient, FactoryError, GLOBAL_CANARY_DOMAIN_MSG};

const BELLVAULT_WASM: &[u8] = include_bytes!("../../../target/wasm32v1-none/release/bellvault.wasm");

#[test]
fn test_factory_deploys_initialized_bellvault_and_lists_it() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let wasm_hash = env.deployer().upload_contract_wasm(BELLVAULT_WASM);
    let canary_sk = SigningKey::from_bytes(&[0x33u8; 32]);
    let canary_pk = BytesN::from_array(&env, &canary_sk.verifying_key().to_bytes());
    let factory_id = env.register(BellVaultFactory, (&admin, &wasm_hash, &canary_pk));
    let client = BellVaultFactoryClient::new(&env, &factory_id);

    assert_eq!(client.version(), 3);
    assert_eq!(client.vault_wasm_hash(), wasm_hash);
    assert_eq!(client.global_canary_pk(), canary_pk);
    assert!(!client.is_quantum_emergency());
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

    // Confirm deployed vault wired to this factory and not yet in Q-Day emergency
    let vault_em_before: bool = env.invoke_contract(
        &vault_addr,
        &Symbol::new(&env, "is_quantum_emergency"),
        Vec::new(&env),
    );
    assert!(!vault_em_before);

    // Trip global canary with real Ed25519 signature over domain message
    let sig = BytesN::from_array(&env, &canary_sk.sign(GLOBAL_CANARY_DOMAIN_MSG).to_bytes());
    client.trip_global_canary(&sig);
    assert!(client.is_quantum_emergency());

    // Deployed vault automatically observes global Q-Day lockdown
    let vault_em_after: bool = env.invoke_contract(
        &vault_addr,
        &Symbol::new(&env, "is_quantum_emergency"),
        Vec::new(&env),
    );
    assert!(vault_em_after);

    // Double-trip returns CanaryAlreadyTripped
    assert_eq!(
        client.try_trip_global_canary(&sig),
        Err(Ok(FactoryError::CanaryAlreadyTripped))
    );

    // Deploy real BellVault WASM with 2,592-byte CNSA 2.0 ML-DSA-87 public key
    let salt87 = BytesN::from_array(&env, &[87u8; 32]);
    let pk87 = Bytes::from_slice(&env, &[0x87u8; 2592]);
    let vault87 = client.deploy_vault(&salt87, &pk87);
    let level87: u32 = env.invoke_contract(
        &vault87,
        &Symbol::new(&env, "get_pq_level"),
        Vec::new(&env),
    );
    assert_eq!(level87, 87);

    // Update wasm hash requires admin auth and updates stored hash
    let new_hash = BytesN::from_array(&env, &[9u8; 32]);
    client.update_wasm_hash(&new_hash);
    assert_eq!(client.vault_wasm_hash(), new_hash);
}

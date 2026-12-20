#![cfg(test)]

extern crate std;

use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    auth::{Context, ContractContext},
    contract, contractimpl, contracttype,
    crypto::Hash,
    testutils::{Address as _, Ledger, MuxedAddress as _},
    vec, Address, Bytes, BytesN, Env, IntoVal, MuxedAddress, String, Symbol, Val, Vec,
};

use crate::{
    errors::VaultError,
    test_vectors::{
        NOBLE_PK2_HEX, NOBLE_PK_HEX, NOBLE_SIG_HEX, PAYLOAD_32, ZK_AMOUNT, ZK_PAYLOAD_32_HEX,
        ZK_PAYLOAD_FIELD_HEX, ZK_POLICY_ROOT_HEX, ZK_PROOF_PI_A_HEX, ZK_PROOF_PI_B_HEX,
        ZK_PROOF_PI_C_HEX, ZK_RECIPIENT_FIELD_HEX, ZK_RECIPIENT_STRKEY, ZK_TOKEN_FIELD_HEX,
        ZK_TOKEN_STRKEY, ZK_VK_ALPHA_G1_HEX, ZK_VK_BETA_G2_HEX, ZK_VK_DELTA_G2_HEX,
        ZK_VK_GAMMA_G2_HEX, ZK_VK_IC_HEX,
    },
    types::{DelegateEd25519Sig, Groth16Vk, VaultSignature, ZkBlindProof, CANARY_DOMAIN_MSG},
    zk, BellVault, BellVaultClient,
};

fn pk_bytes(env: &Env, hex_str: &str) -> Bytes {
    let raw = hex::decode(hex_str).expect("valid pk hex");
    Bytes::from_slice(env, &raw)
}

fn sig_bytes(env: &Env, hex_str: &str) -> Bytes {
    let raw = hex::decode(hex_str).expect("valid sig hex");
    Bytes::from_slice(env, &raw)
}

fn setup_vault(env: &Env) -> (Address, BellVaultClient<'_>) {
    env.ledger().with_mut(|li| {
        li.timestamp = 1_765_800_000;
        li.sequence_number = 100;
    });
    let pk = pk_bytes(env, NOBLE_PK_HEX);
    let vault_id = env.register(BellVault, (pk, Option::<Address>::None));
    let client = BellVaultClient::new(env, &vault_id);
    (vault_id, client)
}

fn bytesn_from_hex<const N: usize>(env: &Env, hex_str: &str) -> BytesN<N> {
    let raw = hex::decode(hex_str).expect("valid hex");
    let arr: [u8; N] = raw.try_into().expect("exact length");
    BytesN::from_array(env, &arr)
}

fn real_zk_vk(env: &Env) -> (BytesN<32>, Groth16Vk) {
    let mut ic = Vec::new(env);
    for pt_hex in ZK_VK_IC_HEX {
        ic.push_back(bytesn_from_hex::<64>(env, pt_hex));
    }
    let vk = Groth16Vk {
        alpha_g1: bytesn_from_hex::<64>(env, ZK_VK_ALPHA_G1_HEX),
        beta_g2: bytesn_from_hex::<128>(env, ZK_VK_BETA_G2_HEX),
        gamma_g2: bytesn_from_hex::<128>(env, ZK_VK_GAMMA_G2_HEX),
        delta_g2: bytesn_from_hex::<128>(env, ZK_VK_DELTA_G2_HEX),
        ic,
    };
    let root = bytesn_from_hex::<32>(env, ZK_POLICY_ROOT_HEX);
    (root, vk)
}

fn real_zk_proof(env: &Env) -> ZkBlindProof {
    ZkBlindProof {
        pi_a: bytesn_from_hex::<64>(env, ZK_PROOF_PI_A_HEX),
        pi_b: bytesn_from_hex::<128>(env, ZK_PROOF_PI_B_HEX),
        pi_c: bytesn_from_hex::<64>(env, ZK_PROOF_PI_C_HEX),
    }
}

fn make_transfer_context(
    env: &Env,
    token: &Address,
    from: &Address,
    to: &Address,
    amount: i128,
) -> Context {
    let args: Vec<Val> = vec![
        env,
        from.into_val(env),
        to.into_val(env),
        amount.into_val(env),
    ];
    Context::Contract(ContractContext {
        contract: token.clone(),
        fn_name: Symbol::new(env, "transfer"),
        args,
    })
}

fn make_muxed_transfer_context(
    env: &Env,
    token: &Address,
    from: &Address,
    to: &MuxedAddress,
    amount: i128,
) -> Context {
    let args: Vec<Val> = vec![
        env,
        from.into_val(env),
        to.into_val(env),
        amount.into_val(env),
    ];
    Context::Contract(ContractContext {
        contract: token.clone(),
        fn_name: Symbol::new(env, "transfer"),
        args,
    })
}

fn sign_delegate_ed25519(
    env: &Env,
    signing_key: &SigningKey,
    signer: &Address,
    payload: &[u8; 32],
) -> Val {
    let sig = signing_key.sign(payload);
    let pk_arr: [u8; 32] = signing_key.verifying_key().to_bytes();
    let sig_arr: [u8; 64] = sig.to_bytes();
    let vs = VaultSignature::DelegateEd25519(DelegateEd25519Sig {
        signer: signer.clone(),
        public_key: BytesN::from_array(env, &pk_arr),
        signature: BytesN::from_array(env, &sig_arr),
    });
    vs.into_val(env)
}

#[test]
#[should_panic]
fn test_constructor_rejects_invalid_ml_dsa_key_len() {
    let env = Env::default();
    let short_pk = Bytes::from_slice(&env, &[0u8; 64]);
    let _ = env.register(BellVault, (short_pk, Option::<Address>::None));
}

#[test]
fn test_master_ml_dsa_65_verifies_real_fips204_signature_and_authorizes_transfer_and_admin() {
    let env = Env::default();
    let (vault_id, client) = setup_vault(&env);
    assert_eq!(client.version(), 3);
    assert_eq!(client.get_pq_level(), 65);
    assert!(!client.is_frozen());
    assert_eq!(client.get_pq_root().len(), 1952);

    let token = Address::generate(&env);
    let recipient = Address::generate(&env);
    let transfer_ctx = make_transfer_context(&env, &token, &vault_id, &recipient, 50_000_0000);
    let admin_ctx = Context::Contract(ContractContext {
        contract: vault_id.clone(),
        fn_name: Symbol::new(&env, "set_frozen"),
        args: vec![&env, true.into_val(&env)],
    });

    let sig_val: Val = VaultSignature::MasterMlDsa65(sig_bytes(&env, NOBLE_SIG_HEX)).into_val(&env);
    let payload = BytesN::from_array(&env, &PAYLOAD_32);

    let res_transfer = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &payload,
        sig_val,
        &vec![&env, transfer_ctx],
    );
    assert!(res_transfer.is_ok());

    let res_admin = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &payload,
        sig_val,
        &vec![&env, admin_ctx],
    );
    assert!(res_admin.is_ok());
}

#[test]
fn test_master_ml_dsa_65_rejects_corrupted_signature() {
    let env = Env::default();
    let (vault_id, _) = setup_vault(&env);

    let mut bad_raw = hex::decode(NOBLE_SIG_HEX).expect("valid sig hex");
    bad_raw[17] ^= 0xff;
    let bad_sig = Bytes::from_slice(&env, &bad_raw);
    let sig_val: Val = VaultSignature::MasterMlDsa65(bad_sig).into_val(&env);
    let payload = BytesN::from_array(&env, &PAYLOAD_32);

    let token = Address::generate(&env);
    let recipient = Address::generate(&env);
    let ctx = make_transfer_context(&env, &token, &vault_id, &recipient, 100);

    let res = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &payload,
        sig_val,
        &vec![&env, ctx],
    );
    // Host ml_dsa_65_verify traps with Err(Err(InvokeError::Abort))
    assert!(matches!(res, Err(Err(_))));
}

#[test]
fn test_master_ml_dsa_65_rejects_wrong_signature_length() {
    let env = Env::default();
    let (vault_id, _) = setup_vault(&env);

    let short_sig = Bytes::from_slice(&env, &[0u8; 64]);
    let sig_val: Val = VaultSignature::MasterMlDsa65(short_sig).into_val(&env);
    let payload = BytesN::from_array(&env, &PAYLOAD_32);

    let token = Address::generate(&env);
    let recipient = Address::generate(&env);
    let ctx = make_transfer_context(&env, &token, &vault_id, &recipient, 100);

    let res = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &payload,
        sig_val,
        &vec![&env, ctx],
    );
    assert_eq!(res, Err(Ok(VaultError::InvalidPqSignatureLength)));
}

#[test]
fn test_delegate_ed25519_allowed_transfer_succeeds_and_tracks_rolling_24h_spend() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let token = Address::generate(&env);
    let signer = Address::generate(&env);
    let vendor = Address::generate(&env);
    let sk = SigningKey::from_bytes(&[7u8; 32]);
    let pk = BytesN::from_array(&env, &sk.verifying_key().to_bytes());

    client.set_delegate(
        &signer,
        &pk,
        &String::from_str(&env, "Ops Payout Bot"),
        &token,
        &100_0000000,
        &250_0000000,
        &vec![&env, vendor.clone()],
        &0,
    );

    let payload = [0x99u8; 32];
    let sig_val = sign_delegate_ed25519(&env, &sk, &signer, &payload);
    let ctx = make_transfer_context(&env, &token, &vault_id, &vendor, 80_0000000);

    let res = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &payload),
        sig_val,
        &vec![&env, ctx],
    );
    assert!(res.is_ok());

    let win = client.get_spend_window(&signer);
    assert_eq!(win.window_spent, 80_0000000);
    assert_eq!(win.window_start, 1_765_800_000);

    // Also accepts MuxedAddress (W... / M...) destination whose base address is allowlisted
    let muxed_vendor = MuxedAddress::new(vendor.clone(), 402);
    let muxed_ctx = make_muxed_transfer_context(&env, &token, &vault_id, &muxed_vendor, 50_0000000);
    let res2 = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &payload),
        sig_val,
        &vec![&env, muxed_ctx],
    );
    assert!(res2.is_ok());
    assert_eq!(client.get_spend_window(&signer).window_spent, 130_0000000);
}

#[test]
fn test_delegate_blocked_when_per_tx_limit_exceeded() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let token = Address::generate(&env);
    let signer = Address::generate(&env);
    let vendor = Address::generate(&env);
    let sk = SigningKey::from_bytes(&[8u8; 32]);
    let pk = BytesN::from_array(&env, &sk.verifying_key().to_bytes());

    client.set_delegate(
        &signer,
        &pk,
        &String::from_str(&env, "Ops"),
        &token,
        &100_0000000,
        &300_0000000,
        &vec![&env],
        &0,
    );

    let payload = [0x12u8; 32];
    let sig_val = sign_delegate_ed25519(&env, &sk, &signer, &payload);
    let ctx = make_transfer_context(&env, &token, &vault_id, &vendor, 101_0000000);

    let res = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &payload),
        sig_val,
        &vec![&env, ctx],
    );
    assert_eq!(res, Err(Ok(VaultError::PerTxLimitExceeded)));
}

#[test]
fn test_delegate_blocked_on_batch_split_bypass() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let token = Address::generate(&env);
    let signer = Address::generate(&env);
    let vendor = Address::generate(&env);
    let sk = SigningKey::from_bytes(&[9u8; 32]);
    let pk = BytesN::from_array(&env, &sk.verifying_key().to_bytes());

    client.set_delegate(
        &signer,
        &pk,
        &String::from_str(&env, "Ops"),
        &token,
        &100_0000000,
        &500_0000000,
        &vec![&env],
        &0,
    );

    // Two transfers of 60 each in a single auth invocation -> sum 120 > per_tx_limit 100
    let payload = [0x13u8; 32];
    let sig_val = sign_delegate_ed25519(&env, &sk, &signer, &payload);
    let ctx1 = make_transfer_context(&env, &token, &vault_id, &vendor, 60_0000000);
    let ctx2 = make_transfer_context(&env, &token, &vault_id, &vendor, 60_0000000);

    let res = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &payload),
        sig_val,
        &vec![&env, ctx1, ctx2],
    );
    assert_eq!(res, Err(Ok(VaultError::PerTxLimitExceeded)));
}

#[test]
fn test_delegate_blocked_on_unauthorized_recipient_or_token() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let token = Address::generate(&env);
    let other_token = Address::generate(&env);
    let signer = Address::generate(&env);
    let vendor = Address::generate(&env);
    let attacker = Address::generate(&env);
    let sk = SigningKey::from_bytes(&[10u8; 32]);
    let pk = BytesN::from_array(&env, &sk.verifying_key().to_bytes());

    client.set_delegate(
        &signer,
        &pk,
        &String::from_str(&env, "Ops"),
        &token,
        &100_0000000,
        &300_0000000,
        &vec![&env, vendor.clone()],
        &0,
    );

    let payload = [0x14u8; 32];
    let sig_val = sign_delegate_ed25519(&env, &sk, &signer, &payload);

    let bad_recipient = make_transfer_context(&env, &token, &vault_id, &attacker, 10_0000000);
    let res1 = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &payload),
        sig_val,
        &vec![&env, bad_recipient],
    );
    assert_eq!(res1, Err(Ok(VaultError::RecipientNotAllowed)));

    let bad_token = make_transfer_context(&env, &other_token, &vault_id, &vendor, 10_0000000);
    let res2 = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &payload),
        sig_val,
        &vec![&env, bad_token],
    );
    assert_eq!(res2, Err(Ok(VaultError::TokenNotAllowed)));
}

#[test]
fn test_delegate_blocked_from_vault_admin_self_call() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let token = Address::generate(&env);
    let signer = Address::generate(&env);
    let sk = SigningKey::from_bytes(&[11u8; 32]);
    let pk = BytesN::from_array(&env, &sk.verifying_key().to_bytes());

    client.set_delegate(
        &signer,
        &pk,
        &String::from_str(&env, "Ops"),
        &token,
        &100_0000000,
        &300_0000000,
        &vec![&env],
        &0,
    );

    let payload = [0x15u8; 32];
    let sig_val = sign_delegate_ed25519(&env, &sk, &signer, &payload);
    let self_call = Context::Contract(ContractContext {
        contract: vault_id.clone(),
        fn_name: Symbol::new(&env, "set_frozen"),
        args: vec![&env, false.into_val(&env)],
    });

    let res = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &payload),
        sig_val,
        &vec![&env, self_call],
    );
    assert_eq!(res, Err(Ok(VaultError::SelfCallRequiresMaster)));
}

#[test]
fn test_delegate_blocked_when_vault_frozen_while_master_can_unfreeze_and_sweep() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let token = Address::generate(&env);
    let signer = Address::generate(&env);
    let vendor = Address::generate(&env);
    let sk = SigningKey::from_bytes(&[12u8; 32]);
    let pk = BytesN::from_array(&env, &sk.verifying_key().to_bytes());

    client.set_delegate(
        &signer,
        &pk,
        &String::from_str(&env, "Ops"),
        &token,
        &100_0000000,
        &300_0000000,
        &vec![&env],
        &0,
    );
    client.set_frozen(&true);
    assert!(client.is_frozen());

    let payload = [0x16u8; 32];
    let del_sig = sign_delegate_ed25519(&env, &sk, &signer, &payload);
    let ctx = make_transfer_context(&env, &token, &vault_id, &vendor, 10_0000000);

    let res_del = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &payload),
        del_sig,
        &vec![&env, ctx.clone()],
    );
    assert_eq!(res_del, Err(Ok(VaultError::VaultFrozen)));

    // Master ML-DSA-65 can still sweep while frozen!
    let master_sig: Val = VaultSignature::MasterMlDsa65(sig_bytes(&env, NOBLE_SIG_HEX)).into_val(&env);
    let res_master = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &PAYLOAD_32),
        master_sig,
        &vec![&env, ctx],
    );
    assert!(res_master.is_ok());
}

#[test]
fn test_cap88_same_second_consecutive_ledger_accumulates_and_resets_after_86400s() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let token = Address::generate(&env);
    let signer = Address::generate(&env);
    let vendor = Address::generate(&env);
    let sk = SigningKey::from_bytes(&[13u8; 32]);
    let pk = BytesN::from_array(&env, &sk.verifying_key().to_bytes());

    client.set_delegate(
        &signer,
        &pk,
        &String::from_str(&env, "Ops"),
        &token,
        &100_0000000,
        &150_0000000,
        &vec![&env],
        &0,
    );

    let payload = [0x17u8; 32];
    let sig_val = sign_delegate_ed25519(&env, &sk, &signer, &payload);
    let ctx = make_transfer_context(&env, &token, &vault_id, &vendor, 80_0000000);

    // Ledger 100 at timestamp T
    assert!(env
        .try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &BytesN::from_array(&env, &payload),
            sig_val,
            &vec![&env, ctx.clone()],
        )
        .is_ok());

    // CAP-88: Ledger 101 closes in the EXACT SAME whole second T -> must accumulate (80+80=160 > 150)
    env.ledger().with_mut(|li| {
        li.sequence_number = 101;
    });
    let res_same_sec = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &payload),
        sig_val,
        &vec![&env, ctx.clone()],
    );
    assert_eq!(res_same_sec, Err(Ok(VaultError::DailyLimitExceeded)));

    // Advance by exactly 86,400 seconds -> rolling window resets cleanly
    env.ledger().with_mut(|li| {
        li.sequence_number = 20_000;
        li.timestamp += 86_400;
    });
    assert!(env
        .try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &BytesN::from_array(&env, &payload),
            sig_val,
            &vec![&env, ctx],
        )
        .is_ok());
    assert_eq!(client.get_spend_window(&signer).window_spent, 80_0000000);
}

#[test]
fn test_delegate_blocked_on_zero_or_negative_amount() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let token = Address::generate(&env);
    let signer = Address::generate(&env);
    let vendor = Address::generate(&env);
    let sk = SigningKey::from_bytes(&[14u8; 32]);
    let pk = BytesN::from_array(&env, &sk.verifying_key().to_bytes());

    client.set_delegate(
        &signer,
        &pk,
        &String::from_str(&env, "Ops"),
        &token,
        &100_0000000,
        &300_0000000,
        &vec![&env],
        &0,
    );

    let payload = [0x18u8; 32];
    let sig_val = sign_delegate_ed25519(&env, &sk, &signer, &payload);

    let zero_ctx = make_transfer_context(&env, &token, &vault_id, &vendor, 0);
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &BytesN::from_array(&env, &payload),
            sig_val,
            &vec![&env, zero_ctx],
        ),
        Err(Ok(VaultError::InvalidAmount))
    );

    let neg_ctx = make_transfer_context(&env, &token, &vault_id, &vendor, -5);
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &BytesN::from_array(&env, &payload),
            sig_val,
            &vec![&env, neg_ctx],
        ),
        Err(Ok(VaultError::InvalidAmount))
    );
}

#[test]
fn test_delegate_revoked_and_expired_rejected() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let token = Address::generate(&env);
    let signer1 = Address::generate(&env);
    let signer2 = Address::generate(&env);
    let vendor = Address::generate(&env);
    let sk1 = SigningKey::from_bytes(&[15u8; 32]);
    let sk2 = SigningKey::from_bytes(&[16u8; 32]);

    client.set_delegate(
        &signer1,
        &BytesN::from_array(&env, &sk1.verifying_key().to_bytes()),
        &String::from_str(&env, "Revokable"),
        &token,
        &100,
        &300,
        &vec![&env],
        &0,
    );
    client.revoke_delegate(&signer1);

    let payload = [0x19u8; 32];
    let ctx = make_transfer_context(&env, &token, &vault_id, &vendor, 10);
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &BytesN::from_array(&env, &payload),
            sign_delegate_ed25519(&env, &sk1, &signer1, &payload),
            &vec![&env, ctx.clone()],
        ),
        Err(Ok(VaultError::DelegateRevoked))
    );

    client.set_delegate(
        &signer2,
        &BytesN::from_array(&env, &sk2.verifying_key().to_bytes()),
        &String::from_str(&env, "Expiring"),
        &token,
        &100,
        &300,
        &vec![&env],
        &1_765_800_100,
    );
    env.ledger().with_mut(|li| {
        li.timestamp = 1_765_800_200;
    });
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &BytesN::from_array(&env, &payload),
            sign_delegate_ed25519(&env, &sk2, &signer2, &payload),
            &vec![&env, ctx],
        ),
        Err(Ok(VaultError::DelegateExpired))
    );
}

#[test]
fn test_pocket_registry_crud_and_pq_key_rotation() {
    let env = Env::default();
    env.mock_all_auths();
    let (_vault_id, client) = setup_vault(&env);

    let token = Address::generate(&env);
    let delegate = Address::generate(&env);

    client.register_pocket(
        &1042,
        &String::from_str(&env, "Acme Corp Q4 Retainer"),
        &token,
        &5_000_0000000,
        &Some(delegate.clone()),
    );
    let p = client.get_pocket(&1042).expect("pocket exists");
    assert_eq!(p.id, 1042);
    assert_eq!(p.expected_amount, 5_000_0000000);
    assert_eq!(client.list_pockets().len(), 1);

    client.remove_pocket(&1042);
    assert!(client.get_pocket(&1042).is_none());
    assert_eq!(client.list_pockets().len(), 0);

    // Rotate post-quantum ML-DSA-65 root key while preserving vault contract ID
    let new_pk = pk_bytes(&env, NOBLE_PK2_HEX);
    client.rotate_pq_root(&new_pk);
    assert_eq!(client.get_pq_root(), new_pk);
}

#[test]
fn test_sac_muxed_w_address_deposit_credits_vault_balance() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let issuer = Address::generate(&env);
    let payer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let sac_admin = soroban_sdk::token::StellarAssetClient::new(&env, &sac.address());
    let sac_token = soroban_sdk::token::TokenClient::new(&env, &sac.address());

    sac_admin.mint(&payer, &1_000_0000000);
    // CAP-84: transfer directly to a W... MuxedAddress backed by the single BellVault contract
    let virtual_iban = MuxedAddress::new(vault_id.clone(), 402_001);
    sac_token.transfer(&payer, &virtual_iban, &250_0000000);

    assert_eq!(sac_token.balance(&vault_id), 250_0000000);
    assert_eq!(sac_token.balance(&payer), 750_0000000);

    // Reject invalid delegate limits (per_tx > daily)
    let signer = Address::generate(&env);
    let pk = BytesN::from_array(&env, &[1u8; 32]);
    let bad = client.try_set_delegate(
        &signer,
        &pk,
        &String::from_str(&env, "Bad"),
        &sac.address(),
        &500,
        &100,
        &vec![&env],
        &0,
    );
    assert_eq!(bad, Err(Ok(VaultError::InvalidAmount)));
}

#[test]
fn test_cap71_delegate_rejects_ed25519_cross_mode_bypass() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let token = Address::generate(&env);
    let cap71_signer = Address::generate(&env);
    let vendor = Address::generate(&env);

    client.set_cap71_delegate(
        &cap71_signer,
        &String::from_str(&env, "CAP-71 Smart Sub-Account"),
        &token,
        &100_0000000,
        &300_0000000,
        &vec![&env, vendor.clone()],
        &0,
    );

    // Attempting to authenticate a CAP-71 delegate via DelegateEd25519 must fail with InvalidDelegateKey
    let attacker_sk = SigningKey::from_bytes(&[77u8; 32]);
    let payload = [0x21u8; 32];
    let bad_ed25519 = sign_delegate_ed25519(&env, &attacker_sk, &cap71_signer, &payload);
    let ctx = make_transfer_context(&env, &token, &vault_id, &vendor, 10_0000000);

    let res = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &payload),
        bad_ed25519,
        &vec![&env, ctx],
    );
    assert_eq!(res, Err(Ok(VaultError::InvalidDelegateKey)));

    // Calling DelegateCap71 without an attached CAP-71 delegated signer traps inside host get_delegated_signers
    let cap71_sig: Val = VaultSignature::DelegateCap71(cap71_signer.clone()).into_val(&env);
    let ctx2 = make_transfer_context(&env, &token, &vault_id, &vendor, 10_0000000);
    let res2 = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &payload),
        cap71_sig,
        &vec![&env, ctx2],
    );
    assert!(res2.is_err());
}

#[contracttype]
#[derive(Clone)]
enum MockFactoryKey {
    Emergency,
}

#[contract]
struct MockFactory;

#[contractimpl]
impl MockFactory {
    pub fn set_quantum_emergency(env: Env, value: bool) {
        env.storage()
            .instance()
            .set(&MockFactoryKey::Emergency, &value);
    }

    pub fn is_quantum_emergency(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&MockFactoryKey::Emergency)
            .unwrap_or(false)
    }
}

#[test]
fn test_zk_blind_policy_verifies_real_snarkjs_groth16_proof_in_check_auth() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let recipient = Address::from_str(&env, ZK_RECIPIENT_STRKEY);
    let token = Address::from_str(&env, ZK_TOKEN_STRKEY);
    let payload_bytes = bytesn_from_hex::<32>(&env, ZK_PAYLOAD_32_HEX);
    #[allow(deprecated)]
    let payload_hash = <Hash<32> as soroban_sdk::TryFromValForCheckAuthPayload<Env, Val>>::try_from_val_for_check_auth_payload(
        &env,
        &payload_bytes.to_val(),
    )
    .expect("construct Hash<32> for test");

    // Exact bit-for-bit cross-platform field encoding checks against circuits/zk_test_vector.json
    assert_eq!(
        zk::address_to_bn254_fr(&env, &recipient).to_bytes(),
        bytesn_from_hex::<32>(&env, ZK_RECIPIENT_FIELD_HEX)
    );
    assert_eq!(
        zk::address_to_bn254_fr(&env, &token).to_bytes(),
        bytesn_from_hex::<32>(&env, ZK_TOKEN_FIELD_HEX)
    );
    assert_eq!(
        zk::payload_to_bn254_fr(&env, &payload_hash).to_bytes(),
        bytesn_from_hex::<32>(&env, ZK_PAYLOAD_FIELD_HEX)
    );

    let (root, vk) = real_zk_vk(&env);
    client.set_blind_policy(&root, &vk, &true, &0);
    let stored = client.get_blind_policy().expect("blind policy stored");
    assert!(stored.enabled);
    assert_eq!(stored.policy_root, root);

    let proof = real_zk_proof(&env);
    let sig_val: Val = VaultSignature::ZkBlindPolicy(proof).into_val(&env);
    let ctx = make_transfer_context(&env, &token, &vault_id, &recipient, ZK_AMOUNT);

    let res = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &payload_bytes,
        sig_val,
        &vec![&env, ctx],
    );
    assert!(res.is_ok(), "real snarkjs Groth16 proof must verify: {:?}", res);

    // MuxedAddress wrapping the same base recipient must also verify
    let muxed = MuxedAddress::new(recipient, 402_007);
    let muxed_ctx = make_muxed_transfer_context(&env, &token, &vault_id, &muxed, ZK_AMOUNT);
    let res_muxed = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &payload_bytes,
        sig_val,
        &vec![&env, muxed_ctx],
    );
    assert!(res_muxed.is_ok());
}

#[test]
fn test_zk_blind_policy_rejects_tampered_amount_recipient_or_payload() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let (root, vk) = real_zk_vk(&env);
    client.set_blind_policy(&root, &vk, &true, &0);

    let recipient = Address::from_str(&env, ZK_RECIPIENT_STRKEY);
    let token = Address::from_str(&env, ZK_TOKEN_STRKEY);
    let other_recipient = Address::generate(&env);
    let payload_bytes = bytesn_from_hex::<32>(&env, ZK_PAYLOAD_32_HEX);
    let bad_payload = BytesN::from_array(&env, &[0x43u8; 32]);
    let sig_val: Val = VaultSignature::ZkBlindPolicy(real_zk_proof(&env)).into_val(&env);

    // Tampered amount
    let ctx_bad_amt = make_transfer_context(&env, &token, &vault_id, &recipient, ZK_AMOUNT + 1);
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &payload_bytes,
            sig_val,
            &vec![&env, ctx_bad_amt],
        ),
        Err(Ok(VaultError::InvalidZkProof))
    );

    // Tampered recipient
    let ctx_bad_rcpt = make_transfer_context(&env, &token, &vault_id, &other_recipient, ZK_AMOUNT);
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &payload_bytes,
            sig_val,
            &vec![&env, ctx_bad_rcpt],
        ),
        Err(Ok(VaultError::InvalidZkProof))
    );

    // Tampered payload
    let ctx_ok = make_transfer_context(&env, &token, &vault_id, &recipient, ZK_AMOUNT);
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &bad_payload,
            sig_val,
            &vec![&env, ctx_ok],
        ),
        Err(Ok(VaultError::InvalidZkProof))
    );
}

#[test]
fn test_zk_blind_policy_rejects_vault_admin_self_call() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let (root, vk) = real_zk_vk(&env);
    client.set_blind_policy(&root, &vk, &true, &0);

    let payload_bytes = bytesn_from_hex::<32>(&env, ZK_PAYLOAD_32_HEX);
    let sig_val: Val = VaultSignature::ZkBlindPolicy(real_zk_proof(&env)).into_val(&env);
    let self_call = Context::Contract(ContractContext {
        contract: vault_id.clone(),
        fn_name: Symbol::new(&env, "set_frozen"),
        args: vec![&env, false.into_val(&env)],
    });

    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &payload_bytes,
            sig_val,
            &vec![&env, self_call],
        ),
        Err(Ok(VaultError::SelfCallRequiresMaster))
    );
}

#[test]
fn test_zk_blind_policy_rejects_multi_recipient_batch() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let (root, vk) = real_zk_vk(&env);
    client.set_blind_policy(&root, &vk, &true, &0);

    let recipient = Address::from_str(&env, ZK_RECIPIENT_STRKEY);
    let other_recipient = Address::generate(&env);
    let token = Address::from_str(&env, ZK_TOKEN_STRKEY);
    let payload_bytes = bytesn_from_hex::<32>(&env, ZK_PAYLOAD_32_HEX);
    let sig_val: Val = VaultSignature::ZkBlindPolicy(real_zk_proof(&env)).into_val(&env);

    let ctx1 = make_transfer_context(&env, &token, &vault_id, &recipient, ZK_AMOUNT / 2);
    let ctx2 = make_transfer_context(&env, &token, &vault_id, &other_recipient, ZK_AMOUNT / 2);

    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &payload_bytes,
            sig_val,
            &vec![&env, ctx1, ctx2],
        ),
        Err(Ok(VaultError::UnauthorizedContext))
    );
}

#[test]
fn test_quantum_canary_trip_pays_bounty_kills_ed25519_and_zk_while_mldsa65_survives() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let sac_admin = soroban_sdk::token::StellarAssetClient::new(&env, &sac.address());
    let sac_token = soroban_sdk::token::TokenClient::new(&env, &sac.address());
    sac_admin.mint(&vault_id, &100_0000000);

    let canary_sk = SigningKey::from_bytes(&[0xaa; 32]);
    let canary_pk = BytesN::from_array(&env, &canary_sk.verifying_key().to_bytes());
    let canary_sig = BytesN::from_array(&env, &canary_sk.sign(CANARY_DOMAIN_MSG).to_bytes());
    let claimant = Address::generate(&env);

    client.configure_quantum_canary(&canary_pk, &sac.address(), &25_0000000);
    assert!(!client.is_quantum_emergency());

    // Configure classical delegate + ZK blind policy before Q-Day
    let del_sk = SigningKey::from_bytes(&[0xbb; 32]);
    let del_pk = BytesN::from_array(&env, &del_sk.verifying_key().to_bytes());
    let del_addr = Address::generate(&env);
    let vendor = Address::generate(&env);
    client.set_delegate(
        &del_addr,
        &del_pk,
        &String::from_str(&env, "Ops"),
        &sac.address(),
        &10_0000000,
        &50_0000000,
        &vec![&env, vendor.clone()],
        &0,
    );
    let (root, vk) = real_zk_vk(&env);
    client.set_blind_policy(&root, &vk, &true, &0);

    // Permissionless canary trip pays full bounty and locks down vault
    let paid = client.trip_quantum_canary(&claimant, &canary_sig);
    assert_eq!(paid, 25_0000000);
    assert_eq!(sac_token.balance(&claimant), 25_0000000);
    assert_eq!(sac_token.balance(&vault_id), 75_0000000);
    assert!(client.is_quantum_emergency());
    let cfg = client.get_quantum_canary().expect("canary config");
    assert!(cfg.tripped);
    assert_eq!(cfg.claimant, Some(claimant.clone()));

    // Double-trip rejected
    assert_eq!(
        client.try_trip_quantum_canary(&claimant, &canary_sig),
        Err(Ok(VaultError::CanaryAlreadyTripped))
    );

    // Reconfiguring canary cannot un-trip
    client.configure_quantum_canary(&canary_pk, &sac.address(), &10);
    assert!(client.get_quantum_canary().unwrap().tripped);

    // Classical Ed25519 delegate killed FIRST
    let payload = [0x55u8; 32];
    let del_sig = sign_delegate_ed25519(&env, &del_sk, &del_addr, &payload);
    let del_ctx = make_transfer_context(&env, &sac.address(), &vault_id, &vendor, 1_0000000);
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &BytesN::from_array(&env, &payload),
            del_sig,
            &vec![&env, del_ctx],
        ),
        Err(Ok(VaultError::QuantumEmergencyPqOnly))
    );

    // ZK blind policy killed FIRST
    let zk_payload = bytesn_from_hex::<32>(&env, ZK_PAYLOAD_32_HEX);
    let zk_token = Address::from_str(&env, ZK_TOKEN_STRKEY);
    let zk_rcpt = Address::from_str(&env, ZK_RECIPIENT_STRKEY);
    let zk_sig: Val = VaultSignature::ZkBlindPolicy(real_zk_proof(&env)).into_val(&env);
    let zk_ctx = make_transfer_context(&env, &zk_token, &vault_id, &zk_rcpt, ZK_AMOUNT);
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &zk_payload,
            zk_sig,
            &vec![&env, zk_ctx],
        ),
        Err(Ok(VaultError::QuantumEmergencyPqOnly))
    );

    // Master ML-DSA-65 SURVIVES Q-Day lockdown!
    let master_sig: Val =
        VaultSignature::MasterMlDsa65(sig_bytes(&env, NOBLE_SIG_HEX)).into_val(&env);
    let sweep_ctx = make_transfer_context(&env, &sac.address(), &vault_id, &vendor, 75_0000000);
    let res_master = env.try_invoke_contract_check_auth::<VaultError>(
        &vault_id,
        &BytesN::from_array(&env, &PAYLOAD_32),
        master_sig,
        &vec![&env, sweep_ctx],
    );
    assert!(res_master.is_ok());
}

#[test]
fn test_quantum_canary_still_locks_down_when_vault_balance_below_bounty() {
    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);

    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let sac_admin = soroban_sdk::token::StellarAssetClient::new(&env, &sac.address());
    let sac_token = soroban_sdk::token::TokenClient::new(&env, &sac.address());
    sac_admin.mint(&vault_id, &3);

    let canary_sk = SigningKey::from_bytes(&[0xcc; 32]);
    let canary_pk = BytesN::from_array(&env, &canary_sk.verifying_key().to_bytes());
    let canary_sig = BytesN::from_array(&env, &canary_sk.sign(CANARY_DOMAIN_MSG).to_bytes());
    let claimant = Address::generate(&env);

    client.configure_quantum_canary(&canary_pk, &sac.address(), &10);
    let paid = client.trip_quantum_canary(&claimant, &canary_sig);
    assert_eq!(paid, 3);
    assert_eq!(sac_token.balance(&claimant), 3);
    assert_eq!(sac_token.balance(&vault_id), 0);
    assert!(client.is_quantum_emergency());
}

#[test]
fn test_factory_global_quantum_canary_locks_down_deployed_vaults() {
    let env = Env::default();
    env.mock_all_auths();

    let factory_id = env.register(MockFactory, ());
    let factory_client = MockFactoryClient::new(&env, &factory_id);
    let pk = pk_bytes(&env, NOBLE_PK_HEX);
    let vault_id = env.register(BellVault, (pk, Some(factory_id.clone())));
    let vault_client = BellVaultClient::new(&env, &vault_id);

    assert_eq!(vault_client.get_factory(), Some(factory_id));
    assert!(!vault_client.is_quantum_emergency());

    // Set up an Ed25519 delegate
    let token = Address::generate(&env);
    let del_sk = SigningKey::from_bytes(&[0xdd; 32]);
    let del_pk = BytesN::from_array(&env, &del_sk.verifying_key().to_bytes());
    let del_addr = Address::generate(&env);
    let vendor = Address::generate(&env);
    vault_client.set_delegate(
        &del_addr,
        &del_pk,
        &String::from_str(&env, "Ops"),
        &token,
        &100,
        &500,
        &vec![&env, vendor.clone()],
        &0,
    );

    // Flip factory global canary
    factory_client.set_quantum_emergency(&true);
    assert!(vault_client.is_quantum_emergency());

    let payload = [0x66u8; 32];
    let del_sig = sign_delegate_ed25519(&env, &del_sk, &del_addr, &payload);
    let ctx = make_transfer_context(&env, &token, &vault_id, &vendor, 10);
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &BytesN::from_array(&env, &payload),
            del_sig,
            &vec![&env, ctx.clone()],
        ),
        Err(Ok(VaultError::QuantumEmergencyPqOnly))
    );

    // Master ML-DSA-65 still survives global factory Q-Day!
    let master_sig: Val =
        VaultSignature::MasterMlDsa65(sig_bytes(&env, NOBLE_SIG_HEX)).into_val(&env);
    assert!(env
        .try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &BytesN::from_array(&env, &PAYLOAD_32),
            master_sig,
            &vec![&env, ctx],
        )
        .is_ok());
}

#[test]
fn test_master_ml_dsa_87_cnsa_2_verify_and_rotation() {
    use crate::test_vector_mldsa87::{ML_DSA_87_PAYLOAD_32, ML_DSA_87_PK_HEX, ML_DSA_87_SIG_HEX};

    let env = Env::default();
    env.mock_all_auths();
    let (vault_id, client) = setup_vault(&env);
    assert_eq!(client.get_pq_level(), 65);

    let token = Address::generate(&env);
    let recipient = Address::generate(&env);
    let ctx = make_transfer_context(&env, &token, &vault_id, &recipient, 1_0000000);

    // Rotate live vault root from ML-DSA-65 (1,952B) -> CNSA 2.0 ML-DSA-87 (2,592B)
    let pk87 = pk_bytes(&env, ML_DSA_87_PK_HEX);
    assert_eq!(pk87.len(), 2592);
    client.rotate_pq_root(&pk87);
    assert_eq!(client.get_pq_level(), 87);
    assert_eq!(client.get_pq_root(), pk87);

    // Old ML-DSA-65 signature is rejected with InvalidPqKeyLength
    let old_sig: Val = VaultSignature::MasterMlDsa65(sig_bytes(&env, NOBLE_SIG_HEX)).into_val(&env);
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &BytesN::from_array(&env, &PAYLOAD_32),
            old_sig,
            &vec![&env, ctx.clone()],
        ),
        Err(Ok(VaultError::InvalidPqKeyLength))
    );

    // Wrong ML-DSA-87 signature length rejected
    let short_sig: Val =
        VaultSignature::MasterMlDsa87(Bytes::from_slice(&env, &[0u8; 3309])).into_val(&env);
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &BytesN::from_array(&env, &ML_DSA_87_PAYLOAD_32),
            short_sig,
            &vec![&env, ctx.clone()],
        ),
        Err(Ok(VaultError::InvalidPqSignatureLength))
    );

    // Real FIPS 204 ML-DSA-87 signature (4,627 bytes) passes native CAP-87 verification!
    let valid_sig87: Val =
        VaultSignature::MasterMlDsa87(sig_bytes(&env, ML_DSA_87_SIG_HEX)).into_val(&env);
    assert!(env
        .try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &BytesN::from_array(&env, &ML_DSA_87_PAYLOAD_32),
            valid_sig87,
            &vec![&env, ctx],
        )
        .is_ok());
}

#[test]
fn test_zk_blind_policy_enforces_rolling_24h_daily_limit_and_resets() {
    use soroban_sdk::testutils::Ledger as _;

    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_766_000_000);
    let (vault_id, client) = setup_vault(&env);

    // Set daily_limit = ZK_AMOUNT (allows 1 full payout per 24h, blocks a 2nd!)
    let (root, vk) = real_zk_vk(&env);
    client.set_blind_policy(&root, &vk, &true, &ZK_AMOUNT);

    let recipient = Address::from_str(&env, ZK_RECIPIENT_STRKEY);
    let token = Address::from_str(&env, ZK_TOKEN_STRKEY);
    let payload_bytes = bytesn_from_hex::<32>(&env, ZK_PAYLOAD_32_HEX);
    let ctx = make_transfer_context(&env, &token, &vault_id, &recipient, ZK_AMOUNT);
    let sig_val: Val = VaultSignature::ZkBlindPolicy(real_zk_proof(&env)).into_val(&env);

    // First payout succeeds and records spend window
    assert!(env
        .try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &payload_bytes,
            sig_val,
            &vec![&env, ctx.clone()],
        )
        .is_ok());
    assert_eq!(client.get_blind_spend_window().window_spent, ZK_AMOUNT);

    // Second payout inside the same 24h window hits DailyLimitExceeded (#12)
    assert_eq!(
        env.try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &payload_bytes,
            sig_val,
            &vec![&env, ctx.clone()],
        ),
        Err(Ok(VaultError::DailyLimitExceeded))
    );

    // Advance 86,400 seconds -> rolling 24h window resets and payout succeeds again!
    env.ledger().set_timestamp(1_766_000_000 + 86_400);
    assert!(env
        .try_invoke_contract_check_auth::<VaultError>(
            &vault_id,
            &payload_bytes,
            sig_val,
            &vec![&env, ctx],
        )
        .is_ok());
}

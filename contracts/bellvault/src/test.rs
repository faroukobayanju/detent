#![cfg(test)]

extern crate std;

use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    auth::{Context, ContractContext},
    testutils::{Address as _, Ledger, MuxedAddress as _},
    vec, Address, Bytes, BytesN, Env, IntoVal, MuxedAddress, String, Symbol, Val, Vec,
};

use crate::{
    errors::VaultError,
    test_vectors::{NOBLE_PK2_HEX, NOBLE_PK_HEX, NOBLE_SIG_HEX, PAYLOAD_32},
    types::{DelegateEd25519Sig, VaultSignature},
    BellVault, BellVaultClient,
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
    let vault_id = env.register(BellVault, (pk,));
    let client = BellVaultClient::new(env, &vault_id);
    (vault_id, client)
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
    let _ = env.register(BellVault, (short_pk,));
}

#[test]
fn test_master_ml_dsa_65_verifies_real_fips204_signature_and_authorizes_transfer_and_admin() {
    let env = Env::default();
    let (vault_id, client) = setup_vault(&env);
    assert_eq!(client.version(), 1);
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

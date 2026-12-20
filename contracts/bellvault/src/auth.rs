use soroban_sdk::{auth::Context, crypto::Hash, Address, Bytes, BytesN, Env, Vec};

use crate::{
    canary,
    errors::VaultError,
    policy::evaluate_delegate_batch,
    storage,
    types::{
        SpendWindow, VaultSignature, ML_DSA_65_PK_LEN, ML_DSA_65_SIG_LEN, ML_DSA_87_PK_LEN,
        ML_DSA_87_SIG_LEN, ML_DSA_CONTEXT, ROLLING_WINDOW_SECS,
    },
    zk,
};

pub fn verify_auth(
    env: &Env,
    signature_payload: Hash<32>,
    signature: VaultSignature,
    auth_contexts: Vec<Context>,
) -> Result<(), VaultError> {
    let payload_bytes = Bytes::from_slice(env, &signature_payload.to_array());

    match signature {
        VaultSignature::MasterMlDsa65(sig_bytes) => {
            if sig_bytes.len() != ML_DSA_65_SIG_LEN {
                return Err(VaultError::InvalidPqSignatureLength);
            }
            let pk_bytes = storage::get_pq_root(env);
            if pk_bytes.len() != ML_DSA_65_PK_LEN {
                return Err(VaultError::InvalidPqKeyLength);
            }
            let pk: BytesN<1952> = pk_bytes
                .try_into()
                .map_err(|_| VaultError::InvalidPqKeyLength)?;
            let sig_arr: BytesN<3309> = sig_bytes
                .try_into()
                .map_err(|_| VaultError::InvalidPqSignatureLength)?;
            let ctx = Bytes::from_slice(env, ML_DSA_CONTEXT);
            // Panics (traps host) on invalid signature; succeeds with () on valid FIPS 204 proof.
            env.crypto()
                .ml_dsa_65_verify(&pk, &payload_bytes, &sig_arr, &ctx);
            storage::extend_instance(env);
            Ok(())
        }
        VaultSignature::MasterMlDsa87(sig_bytes) => {
            if sig_bytes.len() != ML_DSA_87_SIG_LEN {
                return Err(VaultError::InvalidPqSignatureLength);
            }
            let pk_bytes = storage::get_pq_root(env);
            if pk_bytes.len() != ML_DSA_87_PK_LEN {
                return Err(VaultError::InvalidPqKeyLength);
            }
            let pk: BytesN<2592> = pk_bytes
                .try_into()
                .map_err(|_| VaultError::InvalidPqKeyLength)?;
            let sig_arr: BytesN<4627> = sig_bytes
                .try_into()
                .map_err(|_| VaultError::InvalidPqSignatureLength)?;
            let ctx = Bytes::from_slice(env, ML_DSA_CONTEXT);
            // Panics (traps host) on invalid signature; succeeds with () on valid CNSA 2.0 FIPS 204 proof.
            env.crypto()
                .ml_dsa_87_verify(&pk, &payload_bytes, &sig_arr, &ctx);
            storage::extend_instance(env);
            Ok(())
        }
        VaultSignature::DelegateEd25519(sig_data) => {
            if canary::is_quantum_emergency(env) {
                return Err(VaultError::QuantumEmergencyPqOnly);
            }
            if storage::is_frozen(env) {
                return Err(VaultError::VaultFrozen);
            }
            let policy = storage::get_delegate(env, &sig_data.signer)
                .ok_or(VaultError::DelegateNotFound)?;
            let expected_pk = match &policy.credential {
                crate::types::DelegateCredential::Ed25519(pk) => pk,
                crate::types::DelegateCredential::Cap71 => {
                    return Err(VaultError::InvalidDelegateKey)
                }
            };
            if &sig_data.public_key != expected_pk {
                return Err(VaultError::InvalidDelegateKey);
            }
            env.crypto()
                .ed25519_verify(&sig_data.public_key, &payload_bytes, &sig_data.signature);

            apply_delegate_policy(env, &sig_data.signer, &policy, &auth_contexts)
        }
        VaultSignature::DelegateCap71(signer) => {
            if canary::is_quantum_emergency(env) {
                return Err(VaultError::QuantumEmergencyPqOnly);
            }
            if storage::is_frozen(env) {
                return Err(VaultError::VaultFrozen);
            }
            let policy =
                storage::get_delegate(env, &signer).ok_or(VaultError::DelegateNotFound)?;
            if !matches!(policy.credential, crate::types::DelegateCredential::Cap71) {
                return Err(VaultError::InvalidDelegateKey);
            }
            let delegated_signers = env.custom_account().get_delegated_signers();
            if !delegated_signers.contains(&signer) {
                return Err(VaultError::UnauthorizedContext);
            }
            // Protocol 27 CAP-71 host delegation: verifies signer's nested signature over payload.
            env.custom_account().delegate_auth(&signer);

            apply_delegate_policy(env, &signer, &policy, &auth_contexts)
        }
        VaultSignature::ZkBlindPolicy(proof) => {
            if canary::is_quantum_emergency(env) {
                return Err(VaultError::QuantumEmergencyPqOnly);
            }
            if storage::is_frozen(env) {
                return Err(VaultError::VaultFrozen);
            }
            let config =
                storage::get_blind_policy(env).ok_or(VaultError::BlindPolicyNotConfigured)?;
            let vault_addr = env.current_contract_address();
            let batch_total = zk::verify_blind_policy_batch(
                env,
                &config,
                &signature_payload,
                &proof,
                &vault_addr,
                &auth_contexts,
            )?;
            if config.daily_limit > 0 {
                let window = storage::get_blind_spend_window(env);
                let now = env.ledger().timestamp();
                let (window_start, current_spent) = if window.window_start == 0
                    || now >= window.window_start.saturating_add(ROLLING_WINDOW_SECS)
                {
                    (now, 0i128)
                } else {
                    (window.window_start, window.window_spent)
                };
                let new_spent = current_spent
                    .checked_add(batch_total)
                    .ok_or(VaultError::DailyLimitExceeded)?;
                if new_spent > config.daily_limit {
                    return Err(VaultError::DailyLimitExceeded);
                }
                storage::set_blind_spend_window(
                    env,
                    &SpendWindow {
                        window_start,
                        window_spent: new_spent,
                    },
                );
            }
            storage::extend_blind_policy_ttl(env);
            storage::extend_instance(env);
            Ok(())
        }
    }
}

fn apply_delegate_policy(
    env: &Env,
    signer: &Address,
    policy: &crate::types::DelegatePolicy,
    auth_contexts: &Vec<Context>,
) -> Result<(), VaultError> {
    let window = storage::get_spend_window(env, signer);
    let now = env.ledger().timestamp();
    let vault_addr = env.current_contract_address();
    let next_window = evaluate_delegate_batch(env, policy, window, now, &vault_addr, auth_contexts)?;
    storage::set_spend_window(env, signer, &next_window);
    storage::extend_delegate_ttl(env, signer);
    Ok(())
}

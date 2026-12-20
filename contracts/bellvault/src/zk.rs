use soroban_sdk::{
    auth::Context,
    crypto::{
        bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine},
        Hash,
    },
    vec, Address, BytesN, Env, MuxedAddress, Symbol, TryFromVal, Vec, U256,
};

use crate::{
    errors::VaultError,
    types::{BlindPolicyConfig, ZkBlindProof},
};

pub const GROTH16_PUBLIC_INPUTS: u32 = 5;
pub const GROTH16_IC_LEN: u32 = GROTH16_PUBLIC_INPUTS + 1;

/// Cross-platform deterministic Address-to-BN254 scalar field hash:
/// SHA-256(utf8(StrKey)) with the top byte zeroed so the 248-bit value is always `< r`.
pub fn address_to_bn254_fr(env: &Env, addr: &Address) -> Bn254Fr {
    let bytes = addr.to_string().to_bytes();
    let mut arr = env.crypto().sha256(&bytes).to_array();
    arr[0] = 0;
    Bn254Fr::from_bytes(BytesN::from_array(env, &arr))
}

/// Cross-platform deterministic Payload-to-BN254 scalar field encoding:
/// 32-byte signature payload with the top byte zeroed so the 248-bit value is always `< r`.
pub fn payload_to_bn254_fr(env: &Env, payload: &Hash<32>) -> Bn254Fr {
    let mut arr = payload.to_array();
    arr[0] = 0;
    Bn254Fr::from_bytes(BytesN::from_array(env, &arr))
}

/// Verifies a Protocol 25 BN254 Groth16 blind policy proof against the exact batch of
/// `Context::Contract` token transfers authorized by this `__check_auth` invocation.
/// Returns the verified `batch_total` so `auth.rs` can enforce an optional rolling 24h cap.
pub fn verify_blind_policy_batch(
    env: &Env,
    config: &BlindPolicyConfig,
    payload: &Hash<32>,
    proof: &ZkBlindProof,
    vault_addr: &Address,
    contexts: &Vec<Context>,
) -> Result<i128, VaultError> {
    if !config.enabled {
        return Err(VaultError::BlindPolicyNotConfigured);
    }
    if contexts.is_empty() {
        return Err(VaultError::UnauthorizedContext);
    }
    if config.vk.ic.len() != GROTH16_IC_LEN {
        return Err(VaultError::InvalidZkProof);
    }

    let transfer_sym = Symbol::new(env, "transfer");
    let mut batch_token: Option<Address> = None;
    let mut batch_recipient: Option<Address> = None;
    let mut batch_total: i128 = 0;

    for context in contexts.iter() {
        let contract_ctx = match context {
            Context::Contract(ctx) => ctx,
            _ => return Err(VaultError::UnauthorizedContext),
        };

        if contract_ctx.contract == *vault_addr {
            return Err(VaultError::SelfCallRequiresMaster);
        }
        if contract_ctx.fn_name != transfer_sym || contract_ctx.args.len() != 3 {
            return Err(VaultError::UnauthorizedContext);
        }

        let from_val = contract_ctx
            .args
            .get(0)
            .ok_or(VaultError::UnauthorizedContext)?;
        let from_addr =
            Address::try_from_val(env, &from_val).map_err(|_| VaultError::UnauthorizedContext)?;
        if from_addr != *vault_addr {
            return Err(VaultError::UnauthorizedContext);
        }

        let to_val = contract_ctx
            .args
            .get(1)
            .ok_or(VaultError::UnauthorizedContext)?;
        let to_base = MuxedAddress::try_from_val(env, &to_val)
            .map(|m| m.address())
            .or_else(|_| Address::try_from_val(env, &to_val))
            .map_err(|_| VaultError::UnauthorizedContext)?;

        match (&batch_token, &batch_recipient) {
            (None, None) => {
                batch_token = Some(contract_ctx.contract.clone());
                batch_recipient = Some(to_base);
            }
            (Some(tok), Some(rcpt)) if *tok == contract_ctx.contract && *rcpt == to_base => {}
            _ => return Err(VaultError::UnauthorizedContext),
        }

        let amount_val = contract_ctx
            .args
            .get(2)
            .ok_or(VaultError::UnauthorizedContext)?;
        let amount = i128::try_from_val(env, &amount_val).map_err(|_| VaultError::InvalidAmount)?;
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        batch_total = batch_total
            .checked_add(amount)
            .ok_or(VaultError::InvalidZkProof)?;
        if batch_total > u64::MAX as i128 {
            return Err(VaultError::InvalidZkProof);
        }
    }

    let token = batch_token.ok_or(VaultError::UnauthorizedContext)?;
    let recipient = batch_recipient.ok_or(VaultError::UnauthorizedContext)?;

    // Exact circuit public input order:
    // [policyRoot, recipientField, tokenField, amount, payloadField]
    let pub_inputs: Vec<Bn254Fr> = vec![
        env,
        Bn254Fr::from_bytes(config.policy_root.clone()),
        address_to_bn254_fr(env, &recipient),
        address_to_bn254_fr(env, &token),
        Bn254Fr::from_u256(U256::from_u128(env, batch_total as u128)),
        payload_to_bn254_fr(env, payload),
    ];

    let bn254 = env.crypto().bn254();
    let ic0 = Bn254G1Affine::from_bytes(config.vk.ic.get(0).ok_or(VaultError::InvalidZkProof)?);
    let mut ic_points = Vec::new(env);
    for i in 1..GROTH16_IC_LEN {
        ic_points.push_back(Bn254G1Affine::from_bytes(
            config.vk.ic.get(i).ok_or(VaultError::InvalidZkProof)?,
        ));
    }

    let vk_x = bn254.g1_add(&ic0, &bn254.g1_msm(ic_points, pub_inputs));

    let neg_pi_a = -Bn254G1Affine::from_bytes(proof.pi_a.clone());
    let pi_b = Bn254G2Affine::from_bytes(proof.pi_b.clone());
    let alpha_g1 = Bn254G1Affine::from_bytes(config.vk.alpha_g1.clone());
    let beta_g2 = Bn254G2Affine::from_bytes(config.vk.beta_g2.clone());
    let gamma_g2 = Bn254G2Affine::from_bytes(config.vk.gamma_g2.clone());
    let pi_c = Bn254G1Affine::from_bytes(proof.pi_c.clone());
    let delta_g2 = Bn254G2Affine::from_bytes(config.vk.delta_g2.clone());

    let vp1 = vec![env, neg_pi_a, alpha_g1, vk_x, pi_c];
    let vp2 = vec![env, pi_b, beta_g2, gamma_g2, delta_g2];

    if !bn254.pairing_check(vp1, vp2) {
        return Err(VaultError::InvalidZkProof);
    }

    Ok(batch_total)
}

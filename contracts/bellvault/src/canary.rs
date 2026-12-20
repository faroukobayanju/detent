use soroban_sdk::{contractevent, token::TokenClient, Address, Bytes, BytesN, Env, Symbol, Vec};

use crate::{errors::VaultError, storage, types::CANARY_DOMAIN_MSG};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct QuantumCanaryTripped {
    pub claimant: Address,
    pub bounty_paid: i128,
    pub tripped_at: u64,
}

/// Returns `true` if either this vault's local Quantum Canary has been tripped OR its
/// parent `BellVaultFactory` reports a global Q-Day emergency.
pub fn is_quantum_emergency(env: &Env) -> bool {
    if storage::is_quantum_emergency(env) {
        return true;
    }
    if let Some(factory_addr) = storage::get_factory(env) {
        let res = env.try_invoke_contract::<bool, soroban_sdk::Error>(
            &factory_addr,
            &Symbol::new(env, "is_quantum_emergency"),
            Vec::new(env),
        );
        if matches!(res, Ok(Ok(true))) {
            return true;
        }
    }
    false
}

/// Permissionless Q-Day circuit breaker.
/// Anyone presenting a valid Ed25519 signature by the configured `canary_pk` over
/// `CANARY_DOMAIN_MSG` permanently kills classical auth (Ed25519, CAP-71, BN254 Groth16)
/// while leaving FIPS 204 ML-DSA-65 recovery intact, and claims up to `bounty_amount`.
pub fn trip_quantum_canary(
    env: &Env,
    claimant: Address,
    signature: BytesN<64>,
) -> Result<i128, VaultError> {
    let mut cfg = storage::get_quantum_canary(env).ok_or(VaultError::CanaryNotConfigured)?;
    if cfg.tripped {
        return Err(VaultError::CanaryAlreadyTripped);
    }

    let msg = Bytes::from_slice(env, CANARY_DOMAIN_MSG);
    // Traps host on invalid signature; succeeds only when canary_pk actually signed the message.
    env.crypto().ed25519_verify(&cfg.canary_pk, &msg, &signature);

    let tripped_at = env.ledger().timestamp();
    cfg.tripped = true;
    cfg.tripped_at = tripped_at;
    cfg.claimant = Some(claimant.clone());
    storage::set_quantum_canary(env, &cfg);
    storage::set_quantum_emergency(env, true);

    let mut payout: i128 = 0;
    if cfg.bounty_amount > 0 {
        let token_client = TokenClient::new(env, &cfg.bounty_token);
        let vault_addr = env.current_contract_address();
        let balance = token_client.balance(&vault_addr);
        payout = core::cmp::min(balance, cfg.bounty_amount).max(0);
        if payout > 0 {
            token_client.transfer(&vault_addr, &claimant, &payout);
        }
    }

    QuantumCanaryTripped {
        claimant,
        bounty_paid: payout,
        tripped_at,
    }
    .publish(env);

    Ok(payout)
}

use soroban_sdk::{auth::Context, Address, Env, MuxedAddress, Symbol, TryFromVal, Vec};

use crate::{
    errors::VaultError,
    types::{DelegatePolicy, SpendWindow, ROLLING_WINDOW_SECS},
};

/// Pure deep policy evaluator for delegated signers.
/// Enforces revocation, expiry, self-call escalation blocking, token allowlist,
/// recipient allowlist (supporting both plain `Address` and CAP-84 `MuxedAddress`),
/// positive amounts, batch-accumulated per-tx limits, and CAP-88 safe rolling 24h limits.
pub fn evaluate_delegate_batch(
    env: &Env,
    policy: &DelegatePolicy,
    window: SpendWindow,
    now: u64,
    vault_addr: &Address,
    contexts: &Vec<Context>,
) -> Result<SpendWindow, VaultError> {
    if policy.revoked {
        return Err(VaultError::DelegateRevoked);
    }
    if policy.expires_at > 0 && now > policy.expires_at {
        return Err(VaultError::DelegateExpired);
    }
    if contexts.is_empty() {
        return Err(VaultError::UnauthorizedContext);
    }

    let transfer_sym = Symbol::new(env, "transfer");
    let mut batch_total: i128 = 0;

    for context in contexts.iter() {
        let contract_ctx = match context {
            Context::Contract(ctx) => ctx,
            _ => return Err(VaultError::UnauthorizedContext),
        };

        // Block any attempt by a delegate to invoke admin methods on the vault itself.
        if contract_ctx.contract == *vault_addr {
            return Err(VaultError::SelfCallRequiresMaster);
        }

        if contract_ctx.contract != policy.token {
            return Err(VaultError::TokenNotAllowed);
        }

        if contract_ctx.fn_name != transfer_sym {
            return Err(VaultError::UnauthorizedContext);
        }

        if contract_ctx.args.len() != 3 {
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
        // MuxedAddress::try_from_val accepts plain G/C Address AND M/W MuxedAddress.
        let to_base = MuxedAddress::try_from_val(env, &to_val)
            .map(|m| m.address())
            .or_else(|_| Address::try_from_val(env, &to_val))
            .map_err(|_| VaultError::UnauthorizedContext)?;

        if !policy.allowed_recipients.is_empty() && !policy.allowed_recipients.contains(&to_base) {
            return Err(VaultError::RecipientNotAllowed);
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
            .ok_or(VaultError::PerTxLimitExceeded)?;
    }

    if batch_total > policy.per_tx_limit {
        return Err(VaultError::PerTxLimitExceeded);
    }

    // CAP-88 safe rolling 24-hour window: consecutive ledgers can share the same whole-second timestamp.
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

    if new_spent > policy.daily_limit {
        return Err(VaultError::DailyLimitExceeded);
    }

    Ok(SpendWindow {
        window_start,
        window_spent: new_spent,
    })
}

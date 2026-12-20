use soroban_sdk::{contracttype, Address, Bytes, Env, Vec};

use crate::types::{
    BlindPolicyConfig, DelegatePolicy, PocketConfig, QuantumCanaryConfig, SpendWindow,
};

// ~1 day threshold, ~30 days extension (safe under Soroban Testnet & testenv max TTL)
const TTL_THRESHOLD: u32 = 17_280;
const TTL_EXTEND_TO: u32 = 518_400;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    PqRoot,
    Frozen,
    Delegate(Address),
    DelegateList,
    Spend(Address),
    Pocket(u64),
    PocketList,
    Factory,
    BlindPolicy,
    BlindSpend,
    QuantumCanary,
    QuantumEmergency,
}

pub fn extend_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn extend_persistent(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn set_pq_root(env: &Env, pk: &Bytes) {
    env.storage().instance().set(&DataKey::PqRoot, pk);
    extend_instance(env);
}

pub fn get_pq_root(env: &Env) -> Bytes {
    env.storage()
        .instance()
        .get(&DataKey::PqRoot)
        .expect("vault uninitialized: missing PQ root")
}

pub fn set_frozen(env: &Env, frozen: bool) {
    env.storage().instance().set(&DataKey::Frozen, &frozen);
    extend_instance(env);
}

pub fn is_frozen(env: &Env) -> bool {
    env.storage()
        .instance()
        .get(&DataKey::Frozen)
        .unwrap_or(false)
}

pub fn set_delegate(env: &Env, policy: &DelegatePolicy) {
    let key = DataKey::Delegate(policy.signer.clone());
    env.storage().persistent().set(&key, policy);
    extend_persistent(env, &key);

    let mut list = get_delegate_addresses(env);
    if !list.contains(&policy.signer) {
        list.push_back(policy.signer.clone());
        env.storage().instance().set(&DataKey::DelegateList, &list);
    }
    extend_instance(env);
}

pub fn get_delegate(env: &Env, signer: &Address) -> Option<DelegatePolicy> {
    let key = DataKey::Delegate(signer.clone());
    env.storage().persistent().get(&key)
}

pub fn extend_delegate_ttl(env: &Env, signer: &Address) {
    let key = DataKey::Delegate(signer.clone());
    if env.storage().persistent().has(&key) {
        extend_persistent(env, &key);
    }
}

pub fn get_delegate_addresses(env: &Env) -> Vec<Address> {
    env.storage()
        .instance()
        .get(&DataKey::DelegateList)
        .unwrap_or_else(|| Vec::new(env))
}

pub fn get_spend_window(env: &Env, signer: &Address) -> SpendWindow {
    let key = DataKey::Spend(signer.clone());
    env.storage()
        .persistent()
        .get(&key)
        .unwrap_or(SpendWindow {
            window_start: 0,
            window_spent: 0,
        })
}

pub fn set_spend_window(env: &Env, signer: &Address, window: &SpendWindow) {
    let key = DataKey::Spend(signer.clone());
    env.storage().persistent().set(&key, window);
    extend_persistent(env, &key);
    extend_instance(env);
}

pub fn set_pocket(env: &Env, pocket: &PocketConfig) {
    let key = DataKey::Pocket(pocket.id);
    env.storage().persistent().set(&key, pocket);
    extend_persistent(env, &key);

    let mut list = get_pocket_ids(env);
    if !list.contains(pocket.id) {
        list.push_back(pocket.id);
        env.storage().instance().set(&DataKey::PocketList, &list);
    }
    extend_instance(env);
}

pub fn get_pocket(env: &Env, id: u64) -> Option<PocketConfig> {
    env.storage().persistent().get(&DataKey::Pocket(id))
}

pub fn remove_pocket(env: &Env, id: u64) -> bool {
    let key = DataKey::Pocket(id);
    if !env.storage().persistent().has(&key) {
        return false;
    }
    env.storage().persistent().remove(&key);

    let old_list = get_pocket_ids(env);
    let mut new_list = Vec::new(env);
    for existing in old_list.iter() {
        if existing != id {
            new_list.push_back(existing);
        }
    }
    env.storage()
        .instance()
        .set(&DataKey::PocketList, &new_list);
    extend_instance(env);
    true
}

pub fn get_pocket_ids(env: &Env) -> Vec<u64> {
    env.storage()
        .instance()
        .get(&DataKey::PocketList)
        .unwrap_or_else(|| Vec::new(env))
}

pub fn set_factory(env: &Env, factory: &Address) {
    env.storage().instance().set(&DataKey::Factory, factory);
    extend_instance(env);
}

pub fn get_factory(env: &Env) -> Option<Address> {
    env.storage().instance().get(&DataKey::Factory)
}

pub fn set_blind_policy(env: &Env, config: &BlindPolicyConfig) {
    let key = DataKey::BlindPolicy;
    env.storage().persistent().set(&key, config);
    extend_persistent(env, &key);
    extend_instance(env);
}

pub fn get_blind_policy(env: &Env) -> Option<BlindPolicyConfig> {
    env.storage().persistent().get(&DataKey::BlindPolicy)
}

pub fn extend_blind_policy_ttl(env: &Env) {
    let key = DataKey::BlindPolicy;
    if env.storage().persistent().has(&key) {
        extend_persistent(env, &key);
    }
}

pub fn get_blind_spend_window(env: &Env) -> SpendWindow {
    env.storage()
        .persistent()
        .get(&DataKey::BlindSpend)
        .unwrap_or(SpendWindow {
            window_start: 0,
            window_spent: 0,
        })
}

pub fn set_blind_spend_window(env: &Env, window: &SpendWindow) {
    let key = DataKey::BlindSpend;
    env.storage().persistent().set(&key, window);
    extend_persistent(env, &key);
    extend_instance(env);
}

pub fn set_quantum_canary(env: &Env, config: &QuantumCanaryConfig) {
    let key = DataKey::QuantumCanary;
    env.storage().persistent().set(&key, config);
    extend_persistent(env, &key);
    extend_instance(env);
}

pub fn get_quantum_canary(env: &Env) -> Option<QuantumCanaryConfig> {
    env.storage().persistent().get(&DataKey::QuantumCanary)
}

pub fn set_quantum_emergency(env: &Env, emergency: bool) {
    env.storage()
        .instance()
        .set(&DataKey::QuantumEmergency, &emergency);
    extend_instance(env);
}

pub fn is_quantum_emergency(env: &Env) -> bool {
    env.storage()
        .instance()
        .get(&DataKey::QuantumEmergency)
        .unwrap_or(false)
}

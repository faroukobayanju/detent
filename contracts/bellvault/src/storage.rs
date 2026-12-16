use soroban_sdk::{contracttype, Address, BytesN, Env, Vec};

use crate::types::{DelegatePolicy, PocketConfig, SpendWindow};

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

pub fn set_pq_root(env: &Env, pk: &BytesN<1952>) {
    env.storage().instance().set(&DataKey::PqRoot, pk);
    extend_instance(env);
}

pub fn get_pq_root(env: &Env) -> BytesN<1952> {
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

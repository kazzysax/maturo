use crate::{Card, Config, Error};
use soroban_sdk::{contracttype, panic_with_error, Address, BytesN, Env};

const LEDGERS_PER_DAY: u32 = 17_280;
/// The network charges rent for what it keeps. New entries are paid for 120 days, and a
/// step on a card tops that up once less than 30 are left. An entry that runs out is
/// archived, not lost: the next step brings it back.
const TTL_EXTEND_TO: u32 = 120 * LEDGERS_PER_DAY;
const TTL_THRESHOLD: u32 = 30 * LEDGERS_PER_DAY;

#[contracttype]
enum Key {
    Config,
    Count,
    /// What all open cards can come to together.
    Open,
    Card(u64),
    /// One invoice file can back only one live card per payer.
    Invoice(Address, BytesN<32>),
}

pub fn init(env: &Env, config: &Config) {
    env.storage().instance().set(&Key::Config, config);
    env.storage().instance().set(&Key::Count, &0u64);
}

pub fn config(env: &Env) -> Config {
    env.storage().instance().get(&Key::Config).unwrap()
}

pub fn count(env: &Env) -> u64 {
    env.storage().instance().get(&Key::Count).unwrap_or(0)
}

pub fn open(env: &Env) -> i128 {
    env.storage().instance().get(&Key::Open).unwrap_or(0)
}

pub fn set_open(env: &Env, total: i128) {
    env.storage().instance().set(&Key::Open, &total);
}

pub fn next_id(env: &Env) -> u64 {
    let id = count(env) + 1;
    env.storage().instance().set(&Key::Count, &id);
    id
}

pub fn load(env: &Env, id: u64) -> Card {
    env.storage()
        .persistent()
        .get(&Key::Card(id))
        .unwrap_or_else(|| panic_with_error!(env, Error::NoSuchCard))
}

pub fn save(env: &Env, card: &Card) {
    let key = Key::Card(card.id);
    let store = env.storage().persistent();
    store.set(&key, card);
    store.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    // Only this contract's own entry. Rent for the code is far dearer, so it must never land
    // on whoever happens to press a button on the wrong day.
    env.deployer().extend_ttl_for_contract_instance(
        env.current_contract_address(),
        TTL_THRESHOLD,
        TTL_EXTEND_TO,
    );
}

pub fn invoice_in_use(env: &Env, payer: &Address, invoice: &BytesN<32>) -> bool {
    env.storage()
        .persistent()
        .has(&Key::Invoice(payer.clone(), invoice.clone()))
}

pub fn use_invoice(env: &Env, payer: &Address, invoice: &BytesN<32>, id: u64) {
    let key = Key::Invoice(payer.clone(), invoice.clone());
    let store = env.storage().persistent();
    store.set(&key, &id);
    store.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn free_invoice(env: &Env, payer: &Address, invoice: &BytesN<32>) {
    env.storage()
        .persistent()
        .remove(&Key::Invoice(payer.clone(), invoice.clone()));
}

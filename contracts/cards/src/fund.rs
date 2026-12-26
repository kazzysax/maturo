//! The only place that talks to the fund. A real fund needs its own version of this
//! file, and its company has to approve this contract's address as a holder.

use crate::Config;
use soroban_sdk::{contractclient, contracttype, Address, Env};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Order {
    pub holder: Address,
    pub shares: i128,
    pub dollars: i128,
    pub ready_at: u64,
    pub paid: bool,
}

#[contractclient(name = "FundClient")]
#[allow(dead_code)]
pub trait FundInterface {
    fn price(env: Env) -> i128;
    fn transfer(env: Env, from: Address, to: Address, amount: i128);
    fn redeem(env: Env, holder: Address, shares: i128) -> u64;
    fn settle(env: Env, order: u64) -> i128;
    fn order(env: Env, order: u64) -> Order;
}

fn client<'a>(env: &Env, config: &Config) -> FundClient<'a> {
    FundClient::new(env, &config.fund)
}

pub fn price(env: &Env, config: &Config) -> i128 {
    client(env, config).price()
}

/// Moves tokens from `from` into this contract.
pub fn pull(env: &Env, config: &Config, from: &Address, shares: i128) {
    client(env, config).transfer(from, &env.current_contract_address(), &shares);
}

/// Sends tokens out. False if the fund refuses, for example for a frozen holder.
pub fn try_push(env: &Env, config: &Config, to: &Address, shares: i128) -> bool {
    client(env, config)
        .try_transfer(&env.current_contract_address(), to, &shares)
        .is_ok_and(|inner| inner.is_ok())
}

pub fn try_redeem(env: &Env, config: &Config, shares: i128) -> Option<u64> {
    client(env, config)
        .try_redeem(&env.current_contract_address(), &shares)
        .ok()?
        .ok()
}

/// The dollars for an order once the fund has paid it, or None if it has not yet.
pub fn try_collect(env: &Env, config: &Config, order: u64) -> Option<i128> {
    let fund = client(env, config);
    let item = fund.order(&order);
    if item.paid {
        // Someone else already pressed "settle" at the fund. The cash is here.
        return Some(item.dollars);
    }
    fund.try_settle(&order).ok()?.ok()
}

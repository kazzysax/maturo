//! The only place that talks to the exchange: an Aquarius pool on Stellar.
//!
//! The pool is trusted with nothing. It is allowed to take one exact amount of tokens,
//! and the sale is undone if fewer dollars arrive than were asked for.

use crate::Config;
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contractclient, symbol_short, vec, Address, Env, IntoVal, Vec,
};

#[contractclient(name = "PoolClient")]
#[allow(dead_code)]
pub trait PoolInterface {
    fn get_tokens(env: Env) -> Vec<Address>;
    fn estimate_swap_strict_receive(env: Env, in_idx: u32, out_idx: u32, out_amount: u128) -> u128;
    fn swap(
        env: Env,
        user: Address,
        in_idx: u32,
        out_idx: u32,
        in_amount: u128,
        out_min: u128,
    ) -> u128;
}

/// Where the token and the dollar stand in the pool's list, or None if one is missing.
pub fn places(env: &Env, pool: &Address, token: &Address, dollar: &Address) -> Option<(u32, u32)> {
    let tokens = PoolClient::new(env, pool).get_tokens();
    Some((
        tokens.first_index_of(token)?,
        tokens.first_index_of(dollar)?,
    ))
}

/// How many tokens it takes to get `dollars` right now. None when the pool cannot say.
pub fn quote(env: &Env, config: &Config, dollars: i128) -> Option<i128> {
    let needed = PoolClient::new(env, &config.pool)
        .try_estimate_swap_strict_receive(
            &config.token_place,
            &config.dollar_place,
            &(dollars as u128),
        )
        .ok()?
        .ok()?;
    i128::try_from(needed).ok().filter(|tokens| *tokens > 0)
}

/// Sells exactly `tokens` for at least `dollars`. False if the pool refuses.
pub fn try_sell(env: &Env, config: &Config, tokens: i128, dollars: i128) -> bool {
    let me = env.current_contract_address();
    // Allows the pool to move this many tokens to itself, once, and nothing else.
    env.authorize_as_current_contract(vec![
        env,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: config.token.clone(),
                fn_name: symbol_short!("transfer"),
                args: (me.clone(), config.pool.clone(), tokens).into_val(env),
            },
            sub_invocations: Vec::new(env),
        }),
    ]);
    PoolClient::new(env, &config.pool)
        .try_swap(
            &me,
            &config.token_place,
            &config.dollar_place,
            &(tokens as u128),
            &(dollars as u128),
        )
        .is_ok_and(|inner| inner.is_ok())
}

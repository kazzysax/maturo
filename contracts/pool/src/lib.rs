#![no_std]
//! A stand-in for an Aquarius constant-product pool. TESTS AND TESTNET ONLY.
//! It has the same names, arguments and arithmetic for the calls the live card makes.
//! Whatever this contract holds is its reserves, so anyone can add to them.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token::TokenClient,
    Address, Env, Vec,
};

const FEE_BPS: u128 = 30;
const BPS: u128 = 10_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum PoolError {
    Paused = 206,
    OutMinNotMet = 2006,
    TooMuch = 2019,
}

#[contracttype]
enum Key {
    Tokens,
    Paused,
}

#[contract]
pub struct Pool;

#[contractimpl]
impl Pool {
    pub fn __constructor(env: Env, tokens: Vec<Address>) {
        env.storage().instance().set(&Key::Tokens, &tokens);
    }

    pub fn get_tokens(env: Env) -> Vec<Address> {
        env.storage().instance().get(&Key::Tokens).unwrap()
    }

    pub fn get_reserves(env: Env) -> Vec<u128> {
        let mut out = Vec::new(&env);
        for token in Self::get_tokens(env.clone()) {
            let held = TokenClient::new(&env, &token).balance(&env.current_contract_address());
            out.push_back(held as u128);
        }
        out
    }

    pub fn estimate_swap(env: Env, in_idx: u32, out_idx: u32, in_amount: u128) -> u128 {
        let held = Self::get_reserves(env);
        let (into, out) = (held.get_unchecked(in_idx), held.get_unchecked(out_idx));
        let gross = out * in_amount / (into + in_amount);
        gross - (gross * FEE_BPS).div_ceil(BPS)
    }

    pub fn estimate_swap_strict_receive(
        env: Env,
        in_idx: u32,
        out_idx: u32,
        out_amount: u128,
    ) -> u128 {
        let held = Self::get_reserves(env.clone());
        let (into, out) = (held.get_unchecked(in_idx), held.get_unchecked(out_idx));
        let gross = (out_amount * BPS).div_ceil(BPS - FEE_BPS) + 1;
        if gross >= out {
            panic_with_error!(&env, PoolError::TooMuch);
        }
        (into * gross).div_ceil(out - gross) + 1
    }

    pub fn swap(
        env: Env,
        user: Address,
        in_idx: u32,
        out_idx: u32,
        in_amount: u128,
        out_min: u128,
    ) -> u128 {
        user.require_auth();
        if env.storage().instance().has(&Key::Paused) {
            panic_with_error!(&env, PoolError::Paused);
        }
        let out = Self::estimate_swap(env.clone(), in_idx, out_idx, in_amount);
        if out < out_min {
            panic_with_error!(&env, PoolError::OutMinNotMet);
        }
        let tokens = Self::get_tokens(env.clone());
        let me = env.current_contract_address();
        let token = |i: u32| TokenClient::new(&env, &tokens.get_unchecked(i));
        token(in_idx).transfer(&user, &me, &(in_amount as i128));
        token(out_idx).transfer(&me, &user, &(out as i128));
        out
    }

    /// Hands out 2,000 of each test asset, so anyone can try a card on a test network.
    pub fn faucet(env: Env, to: Address) {
        for token in Self::get_tokens(env.clone()) {
            TokenClient::new(&env, &token).transfer(
                &env.current_contract_address(),
                &to,
                &(2_000 * 10_000_000),
            );
        }
    }

    /// Lets a test see what happens when the exchange stops selling.
    pub fn pause(env: Env, on: bool) {
        if on {
            env.storage().instance().set(&Key::Paused, &true);
        } else {
            env.storage().instance().remove(&Key::Paused);
        }
    }
}

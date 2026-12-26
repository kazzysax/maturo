#![no_std]
//! A stand-in for a tokenized money-market fund. TESTNET ONLY: it has no assets.
//!
//! It copies the four things about real funds that this app has to live with:
//! only approved wallets may hold the token, the price rises a little every day,
//! cashing out takes time, and the fund's company can freeze a holder.
//!
//! Two shortcuts exist so that anyone can try the demo without a server: `join`
//! approves a wallet at once, and `faucet` hands out test dollars. No real fund
//! has either.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::StellarAssetClient, token::TokenClient, Address, Env, String,
};

/// The price is dollars per token with nine decimals: 1_000_000_000 is $1.
pub const PRICE_ONE: i128 = 1_000_000_000;
/// The faucet hands out this much per call: 1,000 test dollars.
pub const FAUCET_AMOUNT: i128 = 1_000 * 10_000_000;
const DECIMALS: u32 = 7;
const DAYS_PER_YEAR: i128 = 365;
const LEDGERS_PER_DAY: u32 = 17_280;
const TTL_EXTEND_TO: u32 = 120 * LEDGERS_PER_DAY;
const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - LEDGERS_PER_DAY;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum FundError {
    NotApproved = 1,
    Frozen = 2,
    LowBalance = 3,
    BadAmount = 4,
    NoSuchOrder = 5,
    NotReady = 6,
    AlreadyPaid = 7,
    PayoutsPaused = 8,
    BadConfig = 9,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FundConfig {
    pub admin: Address,
    pub dollar: Address,
    /// How long one fund day lasts. 86,400 in real life, a few seconds in the demo.
    pub day_secs: u64,
    /// Yearly interest in basis points: 375 is 3.75%.
    pub rate_bps: i128,
    /// Fund days between asking for cash and getting it.
    pub payout_days: u64,
}

/// A request to turn tokens into dollars. The amount is fixed when it is made.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Order {
    pub holder: Address,
    pub shares: i128,
    pub dollars: i128,
    pub ready_at: u64,
    pub paid: bool,
}

#[contracttype]
#[derive(Clone)]
struct PriceMark {
    price: i128,
    at: u64,
}

#[contracttype]
enum Key {
    Config,
    Mark,
    NextOrder,
    Paused,
    Approved(Address),
    Frozen(Address),
    Balance(Address),
    Order(u64),
}

#[contractevent]
pub struct Transfer {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Redeemed {
    #[topic]
    pub holder: Address,
    pub order: u64,
    pub shares: i128,
    pub dollars: i128,
}

#[contractevent]
pub struct Settled {
    #[topic]
    pub holder: Address,
    pub order: u64,
    pub dollars: i128,
}

#[contract]
pub struct Fund;

#[contractimpl]
impl Fund {
    pub fn __constructor(
        env: Env,
        admin: Address,
        dollar: Address,
        day_secs: u64,
        rate_bps: i128,
        payout_days: u64,
    ) {
        if day_secs == 0 || !(0..=10_000).contains(&rate_bps) {
            panic_with_error!(&env, FundError::BadConfig);
        }
        let store = env.storage().instance();
        store.set(
            &Key::Config,
            &FundConfig {
                admin,
                dollar,
                day_secs,
                rate_bps,
                payout_days,
            },
        );
        store.set(
            &Key::Mark,
            &PriceMark {
                price: PRICE_ONE,
                at: env.ledger().timestamp(),
            },
        );
        store.set(&Key::NextOrder, &1u64);
        store.set(&Key::Paused, &false);
    }

    // ---- The token ----

    pub fn name(env: Env) -> String {
        String::from_str(&env, "Stand-in Money Fund (testnet)")
    }

    pub fn symbol(env: Env) -> String {
        String::from_str(&env, "tFUND")
    }

    pub fn decimals(_env: Env) -> u32 {
        DECIMALS
    }

    pub fn balance(env: Env, id: Address) -> i128 {
        balance_of(&env, &id)
    }

    /// Moves tokens. Both sides must be approved, and neither may be frozen.
    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        check_amount(&env, amount);
        check_holder(&env, &from);
        check_holder(&env, &to);
        take(&env, &from, amount);
        give(&env, &to, amount);
        Transfer { from, to, amount }.publish(&env);
    }

    // ---- Buying and cashing out ----

    /// Today's price: it grows in a straight line from the last mark.
    pub fn price(env: Env) -> i128 {
        price_now(&env)
    }

    /// Buys tokens with dollars at today's price. Returns the tokens bought.
    pub fn buy(env: Env, holder: Address, dollars: i128) -> i128 {
        holder.require_auth();
        check_amount(&env, dollars);
        check_holder(&env, &holder);
        let shares = dollars * PRICE_ONE / price_now(&env);
        check_amount(&env, shares);
        TokenClient::new(&env, &config(&env).dollar).transfer(
            &holder,
            env.current_contract_address(),
            &dollars,
        );
        give(&env, &holder, shares);
        shares
    }

    /// Asks for cash. The dollars are fixed at today's price and paid after the delay.
    pub fn redeem(env: Env, holder: Address, shares: i128) -> u64 {
        holder.require_auth();
        check_amount(&env, shares);
        check_holder(&env, &holder);
        take(&env, &holder, shares);
        let cfg = config(&env);
        let id: u64 = env.storage().instance().get(&Key::NextOrder).unwrap();
        env.storage().instance().set(&Key::NextOrder, &(id + 1));
        let order = Order {
            holder: holder.clone(),
            shares,
            dollars: shares * price_now(&env) / PRICE_ONE,
            ready_at: env.ledger().timestamp() + cfg.payout_days * cfg.day_secs,
            paid: false,
        };
        save(&env, &Key::Order(id), &order);
        Redeemed {
            holder,
            order: id,
            shares,
            dollars: order.dollars,
        }
        .publish(&env);
        id
    }

    /// Pays an order that is ready. Anyone may call; the cash only goes to its holder.
    pub fn settle(env: Env, order: u64) -> i128 {
        let mut item = load_order(&env, order);
        if item.paid {
            panic_with_error!(&env, FundError::AlreadyPaid);
        }
        if env.ledger().timestamp() < item.ready_at {
            panic_with_error!(&env, FundError::NotReady);
        }
        if Self::paused(env.clone()) {
            panic_with_error!(&env, FundError::PayoutsPaused);
        }
        item.paid = true;
        save(&env, &Key::Order(order), &item);
        // The stand-in is the test dollar's minter, so its interest is made up on the spot.
        StellarAssetClient::new(&env, &config(&env).dollar).mint(&item.holder, &item.dollars);
        Settled {
            holder: item.holder,
            order,
            dollars: item.dollars,
        }
        .publish(&env);
        item.dollars
    }

    pub fn order(env: Env, order: u64) -> Order {
        load_order(&env, order)
    }

    pub fn paused(env: Env) -> bool {
        env.storage().instance().get(&Key::Paused).unwrap_or(false)
    }

    pub fn is_approved(env: Env, holder: Address) -> bool {
        approved(&env, &holder) && !frozen(&env, &holder)
    }

    pub fn config(env: Env) -> FundConfig {
        config(&env)
    }

    // ---- Demo shortcuts. No real fund has these ----

    /// Approves the caller at once. A real fund checks who you are first.
    pub fn join(env: Env, holder: Address) {
        holder.require_auth();
        save(&env, &Key::Approved(holder), &true);
        bump(&env);
    }

    /// Hands out 1,000 test dollars.
    pub fn faucet(env: Env, to: Address) {
        to.require_auth();
        StellarAssetClient::new(&env, &config(&env).dollar).mint(&to, &FAUCET_AMOUNT);
    }

    // ---- What the fund's company can do ----

    pub fn approve_holder(env: Env, holder: Address, yes: bool) {
        admin_only(&env);
        save(&env, &Key::Approved(holder), &yes);
    }

    pub fn freeze(env: Env, holder: Address, yes: bool) {
        admin_only(&env);
        save(&env, &Key::Frozen(holder), &yes);
    }

    /// Sets the price, so the demo can show a dip.
    pub fn mark_price(env: Env, price: i128) {
        admin_only(&env);
        check_amount(&env, price);
        let at = env.ledger().timestamp();
        env.storage()
            .instance()
            .set(&Key::Mark, &PriceMark { price, at });
    }

    /// Stops payouts, so the demo can show a fund that pays late.
    pub fn pause_payouts(env: Env, yes: bool) {
        admin_only(&env);
        env.storage().instance().set(&Key::Paused, &yes);
    }
}

fn config(env: &Env) -> FundConfig {
    env.storage().instance().get(&Key::Config).unwrap()
}

fn admin_only(env: &Env) {
    config(env).admin.require_auth();
}

fn price_now(env: &Env) -> i128 {
    let cfg = config(env);
    let mark: PriceMark = env.storage().instance().get(&Key::Mark).unwrap();
    let elapsed = (env.ledger().timestamp() - mark.at) as i128;
    let year = cfg.day_secs as i128 * DAYS_PER_YEAR;
    mark.price + mark.price * cfg.rate_bps * elapsed / (10_000 * year)
}

fn check_amount(env: &Env, amount: i128) {
    if amount <= 0 {
        panic_with_error!(env, FundError::BadAmount);
    }
}

fn check_holder(env: &Env, who: &Address) {
    if !approved(env, who) {
        panic_with_error!(env, FundError::NotApproved);
    }
    if frozen(env, who) {
        panic_with_error!(env, FundError::Frozen);
    }
}

fn approved(env: &Env, who: &Address) -> bool {
    let key = Key::Approved(who.clone());
    env.storage().persistent().get(&key).unwrap_or(false)
}

fn frozen(env: &Env, who: &Address) -> bool {
    let key = Key::Frozen(who.clone());
    env.storage().persistent().get(&key).unwrap_or(false)
}

fn balance_of(env: &Env, who: &Address) -> i128 {
    let key = Key::Balance(who.clone());
    env.storage().persistent().get(&key).unwrap_or(0)
}

fn take(env: &Env, who: &Address, amount: i128) {
    let have = balance_of(env, who);
    if have < amount {
        panic_with_error!(env, FundError::LowBalance);
    }
    save(env, &Key::Balance(who.clone()), &(have - amount));
}

fn give(env: &Env, who: &Address, amount: i128) {
    let have = balance_of(env, who);
    save(env, &Key::Balance(who.clone()), &(have + amount));
}

fn load_order(env: &Env, id: u64) -> Order {
    env.storage()
        .persistent()
        .get(&Key::Order(id))
        .unwrap_or_else(|| panic_with_error!(env, FundError::NoSuchOrder))
}

fn save<V>(env: &Env, key: &Key, value: &V)
where
    V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>,
{
    env.storage().persistent().set(key, value);
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn bump(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

#[cfg(test)]
mod test;

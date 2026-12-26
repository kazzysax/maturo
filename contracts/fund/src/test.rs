use super::*;
use soroban_sdk::{testutils::Address as _, testutils::Ledger, token::TokenClient, Env};

const DAY: u64 = 86_400;
const DOLLAR: i128 = 10_000_000;

struct Setup {
    env: Env,
    fund: FundClient<'static>,
    dollar: TokenClient<'static>,
    ada: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000_000);
    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let admin = Address::generate(&env);
    let id = env.register(Fund, (admin, sac.address(), DAY, 375i128, 1u64));
    StellarAssetClient::new(&env, &sac.address()).set_admin(&id);
    let fund = FundClient::new(&env, &id);
    let ada = Address::generate(&env);
    fund.join(&ada);
    fund.faucet(&ada);
    let dollar = TokenClient::new(&env, &sac.address());
    Setup {
        env,
        fund,
        dollar,
        ada,
    }
}

fn wait(env: &Env, days: u64) {
    env.ledger().with_mut(|l| l.timestamp += days * DAY);
}

#[test]
fn the_price_grows_at_the_yearly_rate() {
    let s = setup();
    assert_eq!(s.fund.price(), PRICE_ONE);
    wait(&s.env, 365);
    assert_eq!(s.fund.price(), 1_037_500_000);
}

#[test]
fn cashing_out_fixes_the_amount_and_takes_a_day() {
    let s = setup();
    let shares = s.fund.buy(&s.ada, &(500 * DOLLAR));
    assert_eq!(shares, 500 * DOLLAR);
    wait(&s.env, 30);
    let order = s.fund.redeem(&s.ada, &shares);
    let expected = shares * s.fund.price() / PRICE_ONE;
    assert!(expected > 501 * DOLLAR);
    assert_eq!(
        s.fund.try_settle(&order),
        Err(Ok(FundError::NotReady.into()))
    );
    wait(&s.env, 1);
    assert_eq!(s.fund.settle(&order), expected);
    assert_eq!(s.dollar.balance(&s.ada), 500 * DOLLAR + expected);
    assert_eq!(
        s.fund.try_settle(&order),
        Err(Ok(FundError::AlreadyPaid.into()))
    );
}

#[test]
fn strangers_cannot_hold_the_token() {
    let s = setup();
    s.fund.buy(&s.ada, &DOLLAR);
    let stranger = Address::generate(&s.env);
    assert_eq!(
        s.fund.try_transfer(&s.ada, &stranger, &1),
        Err(Ok(FundError::NotApproved.into()))
    );
    s.fund.approve_holder(&stranger, &true);
    s.fund.transfer(&s.ada, &stranger, &1);
    assert_eq!(s.fund.balance(&stranger), 1);
}

#[test]
fn a_frozen_holder_can_neither_move_nor_cash_out() {
    let s = setup();
    s.fund.buy(&s.ada, &DOLLAR);
    s.fund.freeze(&s.ada, &true);
    assert_eq!(
        s.fund.try_redeem(&s.ada, &1),
        Err(Ok(FundError::Frozen.into()))
    );
    s.fund.freeze(&s.ada, &false);
    assert!(s.fund.try_redeem(&s.ada, &1).is_ok());
}

#[test]
fn only_the_funds_company_can_change_the_price() {
    let s = setup();
    s.env.set_auths(&[]);
    assert!(s.fund.try_mark_price(&1).is_err());
    assert!(s.fund.try_pause_payouts(&true).is_err());
    assert!(s.fund.try_freeze(&s.ada, &true).is_err());
    assert!(s.fund.try_approve_holder(&s.ada, &true).is_err());
}

#[test]
fn nobody_spends_more_than_they_hold() {
    let s = setup();
    s.fund.buy(&s.ada, &DOLLAR);
    assert_eq!(
        s.fund.try_redeem(&s.ada, &(DOLLAR + 1)),
        Err(Ok(FundError::LowBalance.into()))
    );
    assert_eq!(
        s.fund.try_redeem(&s.ada, &-1),
        Err(Ok(FundError::BadAmount.into()))
    );
}

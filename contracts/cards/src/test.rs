extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, EnvTestConfig, Ledger},
    token::StellarAssetClient,
    BytesN, Env,
};
use stand_in_fund::{Fund, FundClient, FAUCET_AMOUNT, PRICE_ONE as ONE};

const DAY: u64 = 86_400;
const DOLLAR: i128 = 10_000_000;
const AMOUNT: i128 = 500 * DOLLAR;
const LOCKED: i128 = 510 * DOLLAR;
const REFEREE_DAYS: u64 = 14;

struct Setup {
    env: Env,
    cards: CardsClient<'static>,
    fund: FundClient<'static>,
    dollar: TokenClient<'static>,
    ada: Address,
    supplier: Address,
    buyer: Address,
    referee: Address,
}

fn setup() -> Setup {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    env.mock_all_auths();
    env.ledger().set_timestamp(1_800_000_000);
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let admin = Address::generate(&env);
    let fund_id = env.register(Fund, (admin, sac.address(), DAY, 375i128, 1u64));
    StellarAssetClient::new(&env, &sac.address()).set_admin(&fund_id);
    let cards_id = env.register(Cards, (fund_id.clone(), sac.address(), DAY, REFEREE_DAYS));
    let fund = FundClient::new(&env, &fund_id);
    fund.approve_holder(&cards_id, &true);
    let [ada, supplier, buyer, referee] = core::array::from_fn(|_| Address::generate(&env));
    fund.join(&ada);
    fund.faucet(&ada);
    fund.faucet(&buyer);
    fund.buy(&ada, &(600 * DOLLAR));
    Setup {
        cards: CardsClient::new(&env, &cards_id),
        dollar: TokenClient::new(&env, &sac.address()),
        fund,
        ada,
        supplier,
        buyer,
        referee,
        env,
    }
}

impl Setup {
    fn terms(&self, days: u64) -> Terms {
        Terms {
            supplier: self.supplier.clone(),
            referee: self.referee.clone(),
            amount: AMOUNT,
            due: self.env.ledger().timestamp() + days * DAY,
            invoice: BytesN::from_array(&self.env, &[7; 32]),
            extension: Extension {
                times: 1,
                days: 15,
                fee: 0,
            },
        }
    }

    fn issued(&self) -> u64 {
        self.cards.create(&self.ada, &self.terms(30), &LOCKED)
    }

    fn signed(&self) -> u64 {
        let id = self.issued();
        self.cards.sign(&id);
        id
    }

    fn with_goods(&self) -> u64 {
        let id = self.signed();
        self.cards.confirm_goods(&id);
        id
    }

    /// The end date passed unpaid, so the supplier holds the key.
    fn unpaid(&self) -> u64 {
        let id = self.with_goods();
        self.wait(30);
        id
    }

    fn wait(&self, days: u64) {
        self.env.ledger().with_mut(|l| l.timestamp += days * DAY);
    }

    fn state(&self, id: u64) -> State {
        self.cards.card(&id).state
    }

    /// The contract must never hold money that no card accounts for, or miss any.
    fn check_books(&self) {
        let me = &self.cards.address;
        let (mut shares, mut cash) = (0, 0);
        for id in 1..=self.cards.count() {
            let card = self.cards.card(&id);
            shares += card.shares;
            cash += card.cash;
            assert!(card.shares >= 0 && card.cash >= 0 && card.owed >= 0);
        }
        assert_eq!(self.fund.balance(me), shares);
        assert!(self.dollar.balance(me) >= cash);
    }
}

macro_rules! refused {
    ($call:expr, $error:expr) => {
        assert_eq!($call.err().unwrap().unwrap(), $error.into())
    };
}

// ---- The normal story: goods now, savings kept, paid by the date ----

#[test]
fn paying_the_card_unlocks_every_token_with_its_interest() {
    let s = setup();
    let id = s.with_goods();
    assert_eq!(s.fund.balance(&s.ada), 600 * DOLLAR - LOCKED);
    s.wait(20);
    s.fund.faucet(&s.ada);
    s.cards.pay(&id, &s.ada, &AMOUNT);
    assert_eq!(s.state(id), State::Paid);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
    assert_eq!(
        s.fund.balance(&s.ada),
        600 * DOLLAR,
        "not one token was sold"
    );
    assert!(
        s.fund.price() > ONE,
        "and they earned while they were locked"
    );
    s.check_books();
}

#[test]
fn the_payer_can_pay_in_parts() {
    let s = setup();
    let id = s.signed();
    s.cards.pay(&id, &s.ada, &(200 * DOLLAR));
    assert_eq!(s.state(id), State::Signed);
    assert_eq!(s.cards.card(&id).owed, 300 * DOLLAR);
    assert_eq!(s.fund.balance(&s.ada), 90 * DOLLAR, "still locked");
    refused!(
        s.cards.try_pay(&id, &s.ada, &(301 * DOLLAR)),
        Error::BadAmount
    );
    s.fund.faucet(&s.ada);
    s.cards.pay(&id, &s.ada, &(300 * DOLLAR));
    assert_eq!(s.state(id), State::Paid);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
}

#[test]
fn anyone_can_pay_for_the_payer() {
    let s = setup();
    let id = s.signed();
    s.cards.pay(&id, &s.buyer, &AMOUNT);
    assert_eq!(s.fund.balance(&s.ada), 600 * DOLLAR);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
}

// ---- The date passes unpaid ----

#[test]
fn nothing_is_sold_before_the_date_whatever_the_price_does() {
    let s = setup();
    let id = s.with_goods();
    s.fund.mark_price(&(ONE * 70 / 100));
    s.wait(29);
    assert_eq!(s.cards.advance(&id), State::Signed);
    let card = s.cards.card(&id);
    assert_eq!((card.shares, card.order), (LOCKED, None));
}

#[test]
fn an_unpaid_card_is_paid_from_the_guarantee() {
    let s = setup();
    let id = s.with_goods();
    s.wait(30);
    s.cards.cash_out(&id);
    assert!(s.cards.card(&id).order.is_some(), "asked for on the date");
    assert_eq!(s.dollar.balance(&s.supplier), 0, "the fund takes a day");
    s.wait(1);
    assert_eq!(s.cards.advance(&id), State::Paid);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);

    let left = s.fund.balance(&s.ada) - (600 * DOLLAR - LOCKED);
    let worth = left * s.fund.price() / ONE;
    // Only enough was sold: $10 of cushion and about $1.57 of interest came back.
    assert!(
        worth > 115 * DOLLAR / 10 && worth < 117 * DOLLAR / 10,
        "{worth}"
    );
    s.check_books();
}

#[test]
fn what_was_already_paid_is_never_taken_from_the_guarantee() {
    let s = setup();
    let id = s.signed();
    s.cards.pay(&id, &s.ada, &(400 * DOLLAR));
    s.wait(30);
    s.cards.cash_out(&id);
    s.wait(1);
    assert_eq!(s.cards.advance(&id), State::Paid);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
    let left = s.fund.balance(&s.ada) - 90 * DOLLAR;
    assert!(left > 410 * DOLLAR, "only $100 of tokens was sold");
    s.check_books();
}

#[test]
fn paying_late_still_works_and_the_funds_cash_goes_to_the_payer() {
    let s = setup();
    let id = s.signed();
    s.wait(30);
    s.cards.cash_out(&id);
    s.fund.faucet(&s.ada);
    s.cards.pay(&id, &s.ada, &AMOUNT);
    assert_eq!(s.state(id), State::Paid);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
    s.wait(1);
    let before = s.dollar.balance(&s.ada);
    s.cards.advance(&id);
    assert!(s.dollar.balance(&s.ada) >= before + AMOUNT);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT, "paid once");
    s.cards.claim_back(&id);
    s.check_books();
}

#[test]
fn only_the_holder_turns_the_key_and_anyone_can_carry_the_cash() {
    let s = setup();
    let id = s.unpaid();
    assert_eq!(s.cards.advance(&id), State::Signed);
    assert_eq!(s.cards.card(&id).order, None, "nobody else can start it");
    s.cards.cash_out(&id);
    assert_eq!(s.env.auths()[0].0, s.supplier);
    refused!(s.cards.try_cash_out(&id), Error::WrongState);
    s.wait(1);
    s.env.set_auths(&[]);
    assert_eq!(s.cards.advance(&id), State::Paid);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
}

#[test]
fn the_key_does_nothing_before_the_end_date() {
    let s = setup();
    let id = s.with_goods();
    s.wait(29);
    refused!(s.cards.try_cash_out(&id), Error::BeforeEndDate);
    refused!(s.cards.try_offer(&id, &AMOUNT), Error::BeforeEndDate);
    s.wait(1);
    s.cards.cash_out(&id);
}

#[test]
fn an_unused_key_leaves_the_payer_free_to_pay() {
    let s = setup();
    let id = s.unpaid();
    s.wait(60);
    s.cards.advance(&id);
    assert_eq!(s.cards.card(&id).shares, LOCKED, "still earning");
    s.fund.faucet(&s.ada);
    s.cards.pay(&id, &s.ada, &AMOUNT);
    assert_eq!(s.fund.balance(&s.ada), 600 * DOLLAR);
}

#[test]
fn silence_never_blocks_a_payment() {
    let s = setup();
    let id = s.signed();
    s.wait(30);
    s.cards.cash_out(&id);
    s.wait(1);
    assert!(!s.cards.card(&id).goods_ok);
    assert_eq!(s.cards.advance(&id), State::Paid);
}

// ---- A little more time ----

#[test]
fn a_new_date_needs_the_owners_yes() {
    let s = setup();
    let id = s.with_goods();
    let old = s.cards.card(&id).due;
    let new = old + 15 * DAY;
    refused!(s.cards.try_accept_date(&id, &new), Error::DateChanged);
    refused!(s.cards.try_ask_date(&id, &old), Error::DueTooSoon);
    s.cards.ask_date(&id, &new);
    assert_eq!(s.cards.card(&id).due, old, "asking changes nothing");
    refused!(
        s.cards.try_accept_date(&id, &(new + DAY)),
        Error::DateChanged
    );
    s.cards.accept_date(&id, &new);
    s.wait(31);
    refused!(s.cards.try_cash_out(&id), Error::BeforeEndDate);
    s.fund.faucet(&s.ada);
    s.cards.pay(&id, &s.ada, &AMOUNT);
    assert_eq!(s.fund.balance(&s.ada), 600 * DOLLAR);
}

#[test]
fn a_date_cannot_move_once_the_key_is_used() {
    let s = setup();
    let id = s.signed();
    let later = s.cards.card(&id).due + 15 * DAY;
    s.cards.ask_date(&id, &later);
    s.wait(30);
    s.cards.cash_out(&id);
    refused!(s.cards.try_accept_date(&id, &later), Error::WrongState);
}

#[test]
fn more_time_never_goes_past_what_the_card_says() {
    let s = setup();
    let id = s.signed();
    let due = s.cards.card(&id).due;
    refused!(
        s.cards.try_ask_date(&id, &(due + 15 * DAY + 1)),
        Error::NotOnCard
    );
    s.cards.ask_date(&id, &(due + 15 * DAY));
    s.cards.accept_date(&id, &(due + 15 * DAY));
    refused!(
        s.cards.try_ask_date(&id, &(due + 16 * DAY)),
        Error::NotOnCard
    );
}

#[test]
fn instead_of_cashing_out_the_supplier_can_still_give_more_time() {
    let s = setup();
    let id = s.unpaid();
    s.cards.offer(&id, &(490 * DOLLAR));
    let later = s.cards.card(&id).due + 15 * DAY;
    s.cards.ask_date(&id, &later);
    s.cards.accept_date(&id, &later);
    refused!(s.cards.try_cash_out(&id), Error::BeforeEndDate);
    refused!(
        s.cards.try_buy(&id, &s.buyer, &(490 * DOLLAR)),
        Error::BeforeEndDate
    );
    s.wait(15);
    refused!(
        s.cards.try_buy(&id, &s.buyer, &(490 * DOLLAR)),
        Error::PriceChanged
    );
    s.cards.cash_out(&id);
}

#[test]
fn a_charge_for_more_time_is_covered_from_the_start() {
    let s = setup();
    let mut terms = s.terms(30);
    terms.extension.fee = 10 * DOLLAR;
    refused!(
        s.cards.try_create(&s.ada, &terms, &LOCKED),
        Error::NotEnoughLocked
    );
    let id = s.cards.create(&s.ada, &terms, &(521 * DOLLAR));
    s.cards.sign(&id);
    let later = terms.due + 10 * DAY;
    s.cards.ask_date(&id, &later);
    assert_eq!(s.cards.card(&id).owed, AMOUNT, "nothing for only asking");
    s.cards.accept_date(&id, &later);
    assert_eq!(s.cards.card(&id).owed, 510 * DOLLAR);
    s.wait(40);
    s.cards.cash_out(&id);
    s.wait(1);
    assert_eq!(s.cards.advance(&id), State::Paid);
    assert_eq!(s.dollar.balance(&s.supplier), 510 * DOLLAR);
    s.check_books();
}

// ---- Who can take the money out ----

#[test]
fn without_paying_the_payer_gets_it_back_only_before_the_signature() {
    let s = setup();
    let id = s.issued();
    s.cards.withdraw(&id);
    assert_eq!(s.fund.balance(&s.ada), 600 * DOLLAR);
    assert_eq!(s.state(id), State::Cancelled);

    let id = s.signed();
    refused!(s.cards.try_withdraw(&id), Error::WrongState);
    s.check_books();
}

#[test]
fn every_step_needs_the_right_signature() {
    let s = setup();
    let id = s.signed();
    let issued = {
        let mut terms = s.terms(30);
        terms.invoice = BytesN::from_array(&s.env, &[8; 32]);
        s.fund.faucet(&s.ada);
        s.fund.buy(&s.ada, &(900 * DOLLAR));
        s.cards.create(&s.ada, &terms, &LOCKED)
    };
    s.env.set_auths(&[]);
    assert!(s.cards.try_withdraw(&issued).is_err());
    assert!(s.cards.try_sign(&issued).is_err());
    assert!(s.cards.try_confirm_goods(&id).is_err());
    assert!(s.cards.try_dispute(&id).is_err());
    assert!(s.cards.try_offer(&id, &AMOUNT).is_err());
    assert!(s.cards.try_cash_out(&id).is_err());
    assert!(s.cards.try_agree(&id, &s.ada, &0).is_err());
    assert!(s.cards.try_buy(&id, &s.buyer, &AMOUNT).is_err());
    assert!(s.cards.try_top_up(&id, &s.ada, &1).is_err());
    assert!(s.cards.try_pay(&id, &s.ada, &1).is_err());
    assert!(s.cards.try_ask_date(&id, &u64::MAX).is_err());
    assert!(s.cards.try_accept_date(&id, &u64::MAX).is_err());
    assert!(s.cards.try_create(&s.ada, &s.terms(30), &LOCKED).is_err());
}

// ---- Cards that make no sense are refused ----

#[test]
fn bad_cards_are_refused() {
    let s = setup();
    let make = |terms: &Terms, shares: i128| s.cards.try_create(&s.ada, terms, &shares);

    refused!(make(&s.terms(30), 509 * DOLLAR), Error::NotEnoughLocked);
    refused!(make(&s.terms(30), 0), Error::BadAmount);
    refused!(make(&s.terms(1), LOCKED), Error::DueTooSoon);

    let mut terms = s.terms(30);
    terms.amount = -1;
    refused!(make(&terms, LOCKED), Error::BadAmount);

    let mut terms = s.terms(30);
    terms.supplier = s.ada.clone();
    refused!(make(&terms, LOCKED), Error::SamePerson);

    let mut terms = s.terms(30);
    terms.referee = s.supplier.clone();
    refused!(make(&terms, LOCKED), Error::SamePerson);

    refused!(s.cards.try_card(&99), Error::NoSuchCard);
}

#[test]
fn one_invoice_backs_one_live_card() {
    let s = setup();
    s.fund.faucet(&s.ada);
    s.fund.buy(&s.ada, &(900 * DOLLAR));
    let id = s.issued();
    refused!(
        s.cards.try_create(&s.ada, &s.terms(30), &LOCKED),
        Error::InvoiceInUse
    );
    s.cards.withdraw(&id);
    s.issued();
}

#[test]
fn a_card_cannot_be_signed_too_late() {
    let s = setup();
    let id = s.issued();
    s.wait(30);
    refused!(s.cards.try_sign(&id), Error::TooLate);
    s.cards.withdraw(&id);
}

// ---- Selling the card ----

#[test]
fn a_buyer_takes_the_card_and_its_key() {
    let s = setup();
    let id = s.unpaid();
    let price = 495 * DOLLAR;
    s.cards.offer(&id, &price);
    s.cards.buy(&id, &s.buyer, &price);
    assert_eq!(s.dollar.balance(&s.supplier), price, "paid at once");
    assert_eq!(s.dollar.balance(&s.buyer), FAUCET_AMOUNT - price);

    s.cards.cash_out(&id);
    assert_eq!(s.env.auths()[0].0, s.buyer);
    s.wait(1);
    s.cards.advance(&id);
    assert_eq!(s.dollar.balance(&s.buyer), FAUCET_AMOUNT + 5 * DOLLAR);
    assert_eq!(s.dollar.balance(&s.supplier), price, "paid once");
    s.check_books();
}

#[test]
fn a_buyer_pays_only_the_price_they_saw() {
    let s = setup();
    let id = s.unpaid();
    s.cards.offer(&id, &(495 * DOLLAR));
    s.cards.offer(&id, &(499 * DOLLAR));
    refused!(
        s.cards.try_buy(&id, &s.buyer, &(495 * DOLLAR)),
        Error::PriceChanged
    );
    s.cards.cancel_offer(&id);
    refused!(
        s.cards.try_buy(&id, &s.buyer, &(499 * DOLLAR)),
        Error::PriceChanged
    );
    refused!(s.cards.try_offer(&id, &(AMOUNT + 1)), Error::BadAmount);
}

#[test]
fn a_used_key_cannot_be_sold() {
    let s = setup();
    let id = s.unpaid();
    s.cards.offer(&id, &(495 * DOLLAR));
    s.cards.cash_out(&id);
    refused!(
        s.cards.try_buy(&id, &s.buyer, &(495 * DOLLAR)),
        Error::WrongState
    );
}

#[test]
fn nobody_buys_their_own_card() {
    let s = setup();
    let id = s.unpaid();
    s.cards.offer(&id, &DOLLAR);
    refused!(
        s.cards.try_buy(&id, &s.supplier, &DOLLAR),
        Error::SamePerson
    );
    refused!(s.cards.try_buy(&id, &s.ada, &DOLLAR), Error::SamePerson);
}

#[test]
fn a_sold_card_can_never_be_argued_about() {
    let s = setup();
    let id = s.signed();
    s.wait(30);
    s.cards.offer(&id, &(495 * DOLLAR));
    s.cards.buy(&id, &s.buyer, &(495 * DOLLAR));
    let later = s.cards.card(&id).due + 10 * DAY;
    s.cards.ask_date(&id, &later);
    s.cards.accept_date(&id, &later);
    // Before the end date again, but the payer and the supplier have no way back in.
    refused!(s.cards.try_dispute(&id), Error::GoodsConfirmed);
    refused!(s.cards.try_agree(&id, &s.supplier, &0), Error::WrongState);
    refused!(s.cards.try_withdraw(&id), Error::WrongState);
}

// ---- Disputes ----

#[test]
fn a_dispute_stops_the_payment_even_after_the_due_date() {
    let s = setup();
    let id = s.signed();
    s.wait(20);
    s.cards.dispute(&id);
    s.wait(12);
    s.cards.advance(&id);
    s.wait(1);
    assert_eq!(s.cards.advance(&id), State::Disputed);
    assert_eq!(s.dollar.balance(&s.supplier), 0);
    refused!(s.cards.try_offer(&id, &DOLLAR), Error::WrongState);
}

#[test]
fn the_referee_can_split_the_money() {
    let s = setup();
    let id = s.signed();
    s.cards.dispute(&id);
    refused!(s.cards.try_decide(&id, &(AMOUNT + 1)), Error::BadAmount);
    s.cards.decide(&id, &(300 * DOLLAR));
    assert_eq!(s.state(id), State::Settling);
    s.wait(1);
    assert_eq!(s.cards.advance(&id), State::Split);
    assert_eq!(s.dollar.balance(&s.supplier), 300 * DOLLAR);
    let back = s.fund.balance(&s.ada) - (600 * DOLLAR - LOCKED);
    assert!(back > 209 * DOLLAR && back < 211 * DOLLAR);
    s.check_books();
}

#[test]
fn a_split_counts_only_what_is_still_owed() {
    let s = setup();
    let id = s.signed();
    s.cards.pay(&id, &s.ada, &(200 * DOLLAR));
    s.cards.dispute(&id);
    refused!(s.cards.try_decide(&id, &(301 * DOLLAR)), Error::BadAmount);
    refused!(s.cards.try_pay(&id, &s.ada, &DOLLAR), Error::WrongState);
    s.cards.decide(&id, &(100 * DOLLAR));
    s.wait(1);
    assert_eq!(s.cards.advance(&id), State::Split);
    assert_eq!(s.dollar.balance(&s.supplier), 300 * DOLLAR);
    s.check_books();
}

#[test]
fn a_payment_takes_an_old_price_off_the_table() {
    let s = setup();
    let id = s.unpaid();
    s.cards.offer(&id, &(495 * DOLLAR));
    s.cards.pay(&id, &s.ada, &(300 * DOLLAR));
    refused!(
        s.cards.try_buy(&id, &s.buyer, &(495 * DOLLAR)),
        Error::PriceChanged
    );
    refused!(s.cards.try_offer(&id, &(201 * DOLLAR)), Error::BadAmount);
}

#[test]
fn a_silent_referee_sends_the_money_back_to_the_payer() {
    let s = setup();
    let id = s.signed();
    s.cards.dispute(&id);
    s.wait(REFEREE_DAYS - 1);
    assert_eq!(s.cards.advance(&id), State::Disputed);
    s.wait(1);
    assert_eq!(s.cards.advance(&id), State::Cancelled);
    assert_eq!(s.fund.balance(&s.ada), 600 * DOLLAR);
    s.check_books();
}

#[test]
fn a_referee_has_no_say_without_a_dispute() {
    let s = setup();
    let id = s.signed();
    refused!(s.cards.try_decide(&id, &0), Error::WrongState);
}

#[test]
fn no_dispute_once_the_goods_are_confirmed_or_the_card_is_due() {
    let s = setup();
    let id = s.with_goods();
    refused!(s.cards.try_dispute(&id), Error::GoodsConfirmed);

    let s = setup();
    let id = s.signed();
    s.wait(30);
    refused!(s.cards.try_dispute(&id), Error::TooLate);
    refused!(s.cards.try_agree(&id, &s.ada, &0), Error::WrongState);
}

#[test]
fn both_sides_can_cancel_or_split_by_naming_the_same_amount() {
    let s = setup();
    let id = s.signed();
    s.cards.agree(&id, &s.supplier, &(100 * DOLLAR));
    s.cards.agree(&id, &s.ada, &0);
    assert_eq!(
        s.state(id),
        State::Signed,
        "different amounts change nothing"
    );
    s.cards.agree(&id, &s.ada, &0);
    assert_eq!(s.state(id), State::Signed, "nobody agrees with themselves");
    s.cards.agree(&id, &s.supplier, &0);
    assert_eq!(s.state(id), State::Cancelled);
    assert_eq!(s.fund.balance(&s.ada), 600 * DOLLAR);
    refused!(s.cards.try_agree(&id, &s.buyer, &0), Error::NotYours);
}

// ---- When the fund misbehaves ----

#[test]
fn a_small_dip_is_covered_by_the_cushion() {
    let s = setup();
    let id = s.signed();
    s.wait(30);
    s.fund.mark_price(&(ONE * 985 / 1000));
    s.cards.cash_out(&id);
    s.wait(1);
    assert_eq!(s.cards.advance(&id), State::Paid);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
}

#[test]
fn a_big_dip_pays_what_is_there_and_the_rest_stays_owed() {
    let s = setup();
    let id = s.signed();
    s.wait(30);
    s.fund.mark_price(&(ONE * 90 / 100));
    s.cards.cash_out(&id);
    s.wait(1);
    assert_eq!(s.cards.advance(&id), State::Short);
    assert_eq!(s.dollar.balance(&s.supplier), 459 * DOLLAR);
    assert_eq!(s.cards.card(&id).owed, 41 * DOLLAR);
    s.cards.pay(&id, &s.ada, &(41 * DOLLAR));
    assert_eq!(s.state(id), State::Paid);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
    s.check_books();
}

#[test]
fn a_top_up_restores_the_guarantee_after_a_dip() {
    let s = setup();
    let id = s.signed();
    s.fund.mark_price(&(ONE * 90 / 100));
    assert!(s.cards.worth(&id) < AMOUNT);
    s.cards.top_up(&id, &s.ada, &(50 * DOLLAR));
    assert!(s.cards.worth(&id) >= AMOUNT);
    s.wait(30);
    s.cards.cash_out(&id);
    s.wait(1);
    assert_eq!(s.cards.advance(&id), State::Paid);
}

#[test]
fn a_late_fund_delays_the_payment_and_nothing_else() {
    let s = setup();
    let id = s.signed();
    s.wait(30);
    s.cards.cash_out(&id);
    s.fund.pause_payouts(&true);
    s.wait(10);
    assert_eq!(s.cards.advance(&id), State::Signed);
    refused!(s.cards.try_withdraw(&id), Error::WrongState);
    s.fund.pause_payouts(&false);
    assert_eq!(s.cards.advance(&id), State::Paid);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
}

#[test]
fn a_freeze_makes_the_card_wait_and_then_it_is_paid() {
    let s = setup();
    let id = s.signed();
    s.fund.freeze(&s.cards.address, &true);
    s.wait(30);
    refused!(s.cards.try_cash_out(&id), Error::FundRefused);
    s.fund.freeze(&s.cards.address, &false);
    s.cards.cash_out(&id);
    s.wait(1);
    assert_eq!(s.cards.advance(&id), State::Paid);
}

#[test]
fn a_frozen_payer_cannot_block_the_supplier() {
    let s = setup();
    let id = s.signed();
    s.fund.freeze(&s.ada, &true);
    s.wait(30);
    s.cards.cash_out(&id);
    s.wait(1);
    assert_eq!(s.cards.advance(&id), State::Paid);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
    let waiting = s.cards.card(&id).shares;
    assert!(waiting > 0, "the change waits on the card");
    s.check_books();

    s.fund.freeze(&s.ada, &false);
    let before = s.fund.balance(&s.ada);
    s.cards.claim_back(&id);
    assert_eq!(s.fund.balance(&s.ada), before + waiting);
    s.cards.claim_back(&id);
    assert_eq!(s.fund.balance(&s.ada), before + waiting, "only once");
}

#[test]
fn it_does_not_matter_who_settles_at_the_fund() {
    let s = setup();
    let id = s.signed();
    s.wait(30);
    s.cards.cash_out(&id);
    s.wait(1);
    s.fund.settle(&s.cards.card(&id).order.unwrap());
    assert_eq!(s.cards.advance(&id), State::Paid);
    s.check_books();
}

// ---- Nothing is lost, whatever order people press things in ----

/// A small repeatable random number generator, so a failure can be replayed.
struct Dice(u64);

impl Dice {
    fn roll(&mut self, sides: u64) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0 % sides
    }
}

#[test]
fn random_play_never_breaks_the_books() {
    let groups = [1..=20u64, 21..=40, 41..=60, 61..=80];
    let tallies = std::thread::scope(|threads| {
        let running =
            groups.map(|seeds| threads.spawn(|| seeds.map(play).collect::<std::vec::Vec<_>>()));
        running.map(|group| group.join().unwrap()).concat()
    });
    // The play is only worth something if it reaches every way a card can end.
    let reached = |i: usize| tallies.iter().map(|t| t[i]).sum::<u32>();
    for ending in [State::Paid, State::Short, State::Split, State::Cancelled] {
        assert!(reached(ending as usize) > 0, "never reached {ending:?}");
    }
    assert!(reached(SOLD) > 0 && reached(EXTENDED) > 0);
}

const SOLD: usize = 8;
const EXTENDED: usize = 9;

/// Presses random buttons for a while, checking the books after each one. Returns how
/// many cards ended in each state, were sold, and were extended.
fn play(seed: u64) -> [u32; 10] {
    let mut tally = [0u32; 10];
    let s = setup();
    for _ in 0..5 {
        s.fund.faucet(&s.ada);
    }
    s.fund.buy(&s.ada, &(5_000 * DOLLAR));
    let mut dice = Dice(seed * 7_919);
    for step in 0..60u32 {
        // Mostly the newest cards, so that each one gets enough presses to end.
        let id = s.cards.count().saturating_sub(dice.roll(3)).max(1);
        let part = dice.roll(26) as i128 * 20 * DOLLAR;
        match dice.roll(26) {
            0 | 1 => {
                let mut terms = s.terms(4 + dice.roll(20));
                terms.invoice = BytesN::from_array(&s.env, &[step as u8; 32]);
                terms.extension.times = dice.roll(3) as u32;
                terms.extension.fee = dice.roll(3) as i128 * 10 * DOLLAR;
                let _ = s.cards.try_create(&s.ada, &terms, &(600 * DOLLAR));
            }
            2..=5 => drop(s.cards.try_sign(&id)),
            6 => drop(s.cards.try_withdraw(&id)),
            7 | 8 => drop(s.cards.try_confirm_goods(&id)),
            9 | 10 => {
                let _ = s.cards.try_offer(&id, &part);
                if dice.roll(2) == 0 && s.cards.try_buy(&id, &s.buyer, &part).is_ok() {
                    tally[SOLD] += 1;
                }
            }
            11 | 12 => drop(s.cards.try_dispute(&id)),
            13 => drop(s.cards.try_agree(&id, &s.ada, &part)),
            14 => drop(s.cards.try_agree(&id, &s.supplier, &part)),
            15 | 16 => drop(s.cards.try_decide(&id, &part)),
            17 => s
                .fund
                .mark_price(&(ONE * (80 + dice.roll(30) as i128) / 100)),
            18 => s.fund.freeze(&s.ada, &(dice.roll(2) == 0)),
            19 => drop(s.cards.try_claim_back(&id)),
            20 | 21 => drop(s.cards.try_pay(&id, &s.ada, &part)),
            22 => {
                let later = s.env.ledger().timestamp() + dice.roll(20) * DAY;
                let _ = s.cards.try_ask_date(&id, &later);
                if s.cards.try_accept_date(&id, &later).is_ok() {
                    tally[EXTENDED] += 1;
                }
            }
            23 | 24 => drop(s.cards.try_cash_out(&id)),
            _ => s.fund.pause_payouts(&(dice.roll(3) == 0)),
        }
        s.wait(dice.roll(6));
        for id in 1..=s.cards.count() {
            s.cards.advance(&id);
        }
        s.check_books();
    }
    let mut recorded = 0;
    for id in 1..=s.cards.count() {
        let card = s.cards.card(&id);
        tally[card.state as usize] += 1;
        recorded += card.paid;
    }
    // Every dollar the supplier or the buyer got was recorded on a card.
    let received = s.dollar.balance(&s.supplier) + s.dollar.balance(&s.buyer) - FAUCET_AMOUNT;
    assert_eq!(recorded, received);
    tally
}

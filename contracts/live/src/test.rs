extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, EnvTestConfig, IssuerFlags, Ledger},
    token::StellarAssetClient,
    vec, BytesN, Env,
};
use stand_in_pool::{Pool, PoolClient};

const DAY: u64 = 86_400;
const DOLLAR: i128 = 10_000_000;
const TOKEN: i128 = 10_000_000;
const AMOUNT: i128 = 500 * DOLLAR;
/// The exchange pays about $1.08 a token, and cards sign for no less than $1.05.
const FLOOR: i128 = 1_050_000_000;
const START: i128 = 2_000 * TOKEN;
const CASH: i128 = 5_000 * DOLLAR;
const REFEREE_DAYS: u64 = 14;
const WAIT_DAYS: u64 = 3;

struct Setup {
    env: Env,
    cards: LiveCardsClient<'static>,
    pool: PoolClient<'static>,
    token: TokenClient<'static>,
    dollar: TokenClient<'static>,
    ada: Address,
    supplier: Address,
    buyer: Address,
    referee: Address,
}

fn asset(env: &Env) -> Address {
    let made = env.register_stellar_asset_contract_v2(Address::generate(env));
    made.issuer().set_flag(IssuerFlags::RevocableFlag);
    made.address()
}

fn setup() -> Setup {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    env.mock_all_auths();
    env.ledger().set_timestamp(1_800_000_000);
    let (token, dollar) = (asset(&env), asset(&env));
    // The pool lists the dollar first, so nothing may assume an order.
    let pool = env.register(Pool, (vec![&env, dollar.clone(), token.clone()],));
    let cards = env.register(
        LiveCards,
        LiveCardsArgs::__constructor(
            &token,
            &dollar,
            &pool,
            &DAY,
            &REFEREE_DAYS,
            &WAIT_DAYS,
            &(1_000 * DOLLAR),
            &(5_000 * DOLLAR),
        ),
    );
    let [ada, supplier, buyer, referee] = core::array::from_fn(|_| Address::generate(&env));
    let mint = |asset: &Address, to: &Address, amount: i128| {
        StellarAssetClient::new(&env, asset).mint(to, &amount);
    };
    mint(&token, &pool, 1_000_000 * TOKEN);
    mint(&dollar, &pool, 1_080_000 * DOLLAR);
    mint(&token, &ada, START);
    mint(&dollar, &ada, CASH);
    mint(&dollar, &buyer, CASH);
    Setup {
        cards: LiveCardsClient::new(&env, &cards),
        pool: PoolClient::new(&env, &pool),
        token: TokenClient::new(&env, &token),
        dollar: TokenClient::new(&env, &dollar),
        ada,
        supplier,
        buyer,
        referee,
        env,
    }
}

/// $500 at $1.05 a token, rounded up.
fn locked() -> i128 {
    tokens_for(AMOUNT, FLOOR)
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
            floor: FLOOR,
        }
    }

    fn issued(&self) -> u64 {
        self.cards.create(&self.ada, &self.terms(30), &locked())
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

    /// Someone sells so many tokens that the exchange's price falls below the card's.
    fn crash(&self) {
        let whale = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.token.address).mint(&whale, &(400_000 * TOKEN));
        self.pool
            .swap(&whale, &1, &0, &(400_000 * TOKEN as u128), &0);
    }

    /// Someone buys so many tokens that the exchange's price is far too high.
    fn pump(&self) {
        let whale = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.dollar.address)
            .mint(&whale, &(9_000_000 * DOLLAR));
        self.pool
            .swap(&whale, &0, &1, &(9_000_000 * DOLLAR as u128), &0);
    }

    fn freeze(&self, asset: &TokenClient, who: &Address, on: bool) {
        StellarAssetClient::new(&self.env, &asset.address).set_authorized(who, &!on);
    }

    /// The contract must hold exactly what its cards account for, and never more risk
    /// than its limit.
    fn check_books(&self) {
        let me = &self.cards.address;
        let (mut shares, mut held, mut open) = (0, 0, 0);
        for id in 1..=self.cards.count() {
            let card = self.cards.card(&id);
            assert!(card.shares >= 0 && card.held >= 0 && card.owed >= 0);
            assert!(card.amount <= card.most);
            shares += card.shares;
            held += card.held;
            if !is_closed(&card) {
                assert!(card.shares >= tokens_for(card.owed, card.floor));
                open += card.most;
            }
        }
        assert_eq!(self.token.balance(me), shares);
        assert_eq!(self.dollar.balance(me), held);
        assert_eq!(self.cards.open_total(), open);
        assert!(open <= self.cards.config().max_open);
    }
}

macro_rules! refused {
    ($call:expr, $error:expr) => {
        assert_eq!($call.err().unwrap().unwrap(), $error.into())
    };
}

// ---- The normal story: goods now, savings kept, paid by the date ----

#[test]
fn paying_the_card_unlocks_every_token() {
    let s = setup();
    let id = s.with_goods();
    assert_eq!(s.token.balance(&s.ada), START - locked());
    s.wait(20);
    s.cards.pay(&id, &s.ada, &AMOUNT);
    assert_eq!(s.state(id), State::Paid);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
    assert_eq!(s.token.balance(&s.ada), START, "not one token was sold");
    s.check_books();
}

#[test]
fn the_payer_can_pay_in_parts_and_anyone_can_help() {
    let s = setup();
    let id = s.signed();
    s.cards.pay(&id, &s.ada, &(200 * DOLLAR));
    assert_eq!(s.state(id), State::Signed);
    refused!(
        s.cards.try_pay(&id, &s.ada, &(301 * DOLLAR)),
        Error::BadAmount
    );
    s.cards.pay(&id, &s.buyer, &(300 * DOLLAR));
    assert_eq!(s.state(id), State::Paid);
    assert_eq!(s.token.balance(&s.ada), START);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
    s.check_books();
}

// ---- The date passes unpaid ----

#[test]
fn an_unpaid_card_is_paid_from_the_exchange_in_one_step() {
    let s = setup();
    let id = s.unpaid();
    s.cards.cash_out(&id);
    assert_eq!(s.env.auths()[0].0, s.supplier);
    assert_eq!(s.state(id), State::Paid);
    let got = s.dollar.balance(&s.supplier);
    assert!(
        (AMOUNT..AMOUNT + 10).contains(&got),
        "exact to a hair: {got}"
    );
    // $500 at about $1.08, plus the exchange's 0.3%.
    let sold = START - s.token.balance(&s.ada);
    assert!(
        sold > 464 * TOKEN && sold < 465 * TOKEN,
        "only enough was sold: {sold}"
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
    assert_eq!(s.state(id), State::Paid);
    let sold = START - s.token.balance(&s.ada);
    assert!(sold < 93 * TOKEN, "only $100 of tokens was sold: {sold}");
    s.check_books();
}

#[test]
fn the_key_does_nothing_before_the_end_date() {
    let s = setup();
    let id = s.with_goods();
    s.crash();
    s.wait(29);
    refused!(s.cards.try_cash_out(&id), Error::BeforeEndDate);
    refused!(s.cards.try_take_tokens(&id), Error::BeforeEndDate);
    refused!(s.cards.try_offer(&id, &AMOUNT), Error::BeforeEndDate);
    assert_eq!(s.cards.advance(&id), State::Signed);
    assert_eq!(s.cards.card(&id).shares, locked());
}

#[test]
fn an_unused_key_leaves_the_payer_free_to_pay() {
    let s = setup();
    let id = s.unpaid();
    s.wait(60);
    assert_eq!(
        s.cards.advance(&id),
        State::Signed,
        "nobody else can use it"
    );
    s.cards.pay(&id, &s.ada, &AMOUNT);
    assert_eq!(s.token.balance(&s.ada), START);
}

// ---- When the exchange is tricked, thin or closed ----

#[test]
fn nothing_is_sold_below_the_price_both_sides_signed() {
    let s = setup();
    let id = s.unpaid();
    s.crash();
    refused!(s.cards.try_cash_out(&id), Error::CannotSell);
    assert_eq!(s.cards.card(&id).shares, locked(), "nothing moved");
    s.cards.pay(&id, &s.ada, &AMOUNT);
    assert_eq!(s.token.balance(&s.ada), START);
    s.check_books();
}

#[test]
fn after_a_wait_the_holder_takes_the_tokens_at_the_signed_price() {
    let s = setup();
    let id = s.signed();
    s.cards.pay(&id, &s.ada, &(200 * DOLLAR));
    s.wait(30);
    s.crash();
    s.wait(WAIT_DAYS - 1);
    refused!(s.cards.try_take_tokens(&id), Error::BeforeEndDate);
    s.wait(1);
    s.cards.take_tokens(&id);
    let taken = tokens_for(300 * DOLLAR, FLOOR);
    assert_eq!(s.state(id), State::Paid);
    assert_eq!(s.token.balance(&s.supplier), taken);
    assert_eq!(s.token.balance(&s.ada), START - taken);
    assert_eq!(s.dollar.balance(&s.supplier), 200 * DOLLAR);
    s.check_books();
}

#[test]
fn tokens_cannot_be_taken_while_they_still_sell() {
    let s = setup();
    let id = s.unpaid();
    s.wait(WAIT_DAYS);
    refused!(s.cards.try_take_tokens(&id), Error::CanStillSell);
    assert_eq!(s.cards.card(&id).shares, locked(), "nothing was sold");
    s.cards.cash_out(&id);
    s.check_books();
}

#[test]
fn a_closed_exchange_cannot_trap_the_money() {
    let s = setup();
    let id = s.unpaid();
    s.pool.pause(&true);
    refused!(s.cards.try_cash_out(&id), Error::CannotSell);
    s.wait(WAIT_DAYS);
    s.cards.take_tokens(&id);
    assert_eq!(s.token.balance(&s.supplier), locked());
    s.check_books();
}

#[test]
fn a_false_high_price_buys_nobody_anything() {
    let s = setup();
    s.pump();
    // The price has nothing to say about how much must be locked. The signed one does.
    refused!(
        s.cards.try_create(&s.ada, &s.terms(30), &(locked() - 1)),
        Error::NotEnoughLocked
    );
    let id = s.unpaid();
    s.cards.cash_out(&id);
    // A token is worth more now, so the rounding is a little coarser. Still under a cent.
    assert!(s.dollar.balance(&s.supplier) < AMOUNT + DOLLAR / 100);
    s.check_books();
}

// ---- When a wallet cannot receive ----

#[test]
fn a_supplier_who_cannot_receive_dollars_cannot_sign() {
    let s = setup();
    let mut terms = s.terms(30);
    // A classic account that does not exist, so it has no trustline.
    terms.supplier = Address::from_str(
        &s.env,
        "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ",
    );
    let id = s.cards.create(&s.ada, &terms, &locked());
    refused!(s.cards.try_sign(&id), Error::CannotReceive);
    s.cards.withdraw(&id);
}

#[test]
fn a_supplier_who_blocks_their_wallet_cannot_stop_a_payment() {
    let s = setup();
    let id = s.with_goods();
    s.freeze(&s.dollar, &s.supplier, true);
    s.cards.pay(&id, &s.ada, &AMOUNT);
    assert_eq!(s.state(id), State::Paid);
    assert_eq!(s.token.balance(&s.ada), START, "Ada is done");
    assert_eq!(s.cards.card(&id).held, AMOUNT);
    s.check_books();
    assert!(s.cards.try_collect(&id).is_err());
    s.freeze(&s.dollar, &s.supplier, false);
    s.cards.collect(&id);
    assert_eq!(s.dollar.balance(&s.supplier), AMOUNT);
    refused!(s.cards.try_collect(&id), Error::WrongState);
    s.check_books();
}

#[test]
fn dollars_that_wait_stay_with_the_seller_of_the_card() {
    let s = setup();
    let id = s.unpaid();
    s.freeze(&s.dollar, &s.supplier, true);
    s.cards.pay(&id, &s.ada, &(100 * DOLLAR));
    s.freeze(&s.dollar, &s.supplier, false);
    s.cards.offer(&id, &(390 * DOLLAR));
    refused!(
        s.cards.try_buy(&id, &s.buyer, &(390 * DOLLAR)),
        Error::WrongState
    );
    s.cards.collect(&id);
    s.cards.buy(&id, &s.buyer, &(390 * DOLLAR));
    assert_eq!(s.dollar.balance(&s.supplier), 490 * DOLLAR);
    s.check_books();
}

#[test]
fn a_blocked_payer_cannot_block_the_supplier() {
    let s = setup();
    let id = s.unpaid();
    s.freeze(&s.token, &s.ada, true);
    s.cards.cash_out(&id);
    assert!(s.dollar.balance(&s.supplier) >= AMOUNT);
    let waiting = s.cards.card(&id).shares;
    assert!(waiting > 0, "the change waits on the card");
    s.check_books();
    s.freeze(&s.token, &s.ada, false);
    let before = s.token.balance(&s.ada);
    s.cards.claim_back(&id);
    s.cards.claim_back(&id);
    assert_eq!(s.token.balance(&s.ada), before + waiting, "and only once");
}

#[test]
fn if_the_issuer_freezes_the_contract_everything_waits() {
    let s = setup();
    let id = s.unpaid();
    s.freeze(&s.token, &s.cards.address, true);
    refused!(s.cards.try_cash_out(&id), Error::CannotSell);
    s.wait(WAIT_DAYS);
    assert!(s.cards.try_take_tokens(&id).is_err());
    assert_eq!(s.cards.card(&id).owed, AMOUNT, "still owed in full");
    // Ada can still pay in dollars, and her tokens wait until the freeze ends.
    s.cards.pay(&id, &s.ada, &AMOUNT);
    assert_eq!(s.cards.card(&id).shares, locked());
    s.freeze(&s.token, &s.cards.address, false);
    s.cards.claim_back(&id);
    assert_eq!(s.token.balance(&s.ada), START);
}

// ---- The limits ----

#[test]
fn no_card_and_no_pile_of_cards_goes_over_the_limit() {
    let s = setup();
    let make = |amount: i128, n: u8| {
        let mut terms = s.terms(30);
        terms.amount = amount * DOLLAR;
        terms.invoice = BytesN::from_array(&s.env, &[n; 32]);
        StellarAssetClient::new(&s.env, &s.token.address).mint(&s.ada, &(1_000 * TOKEN));
        s.cards
            .try_create(&s.ada, &terms, &tokens_for(terms.amount, FLOOR))
    };
    refused!(make(1_001, 0), Error::OverLimit);
    for n in 1..=5 {
        make(1_000, n).unwrap().unwrap();
    }
    refused!(make(1, 6), Error::OverLimit);
    s.cards.withdraw(&3);
    make(1_000, 7).unwrap().unwrap();
    s.check_books();
}

#[test]
fn the_contract_is_only_made_with_settings_that_make_sense() {
    let s = setup();
    let made = |token: &Address, card: i128, open: i128| {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            s.env.register(
                LiveCards,
                LiveCardsArgs::__constructor(
                    token,
                    &s.dollar.address,
                    &s.pool.address,
                    &DAY,
                    &14,
                    &3,
                    &card,
                    &open,
                ),
            )
        }))
        .is_ok()
    };
    assert!(made(&s.token.address, 1, 1));
    assert!(!made(&s.token.address, 2, 1), "one card over the whole");
    assert!(!made(&s.dollar.address, 1, 1), "a dollar behind a dollar");
    let other = asset(&s.env);
    assert!(!made(&other, 1, 1), "a token the pool does not sell");
}

// ---- A little more time ----

#[test]
fn a_new_date_needs_the_owners_yes_and_stays_within_the_card() {
    let s = setup();
    let id = s.with_goods();
    let old = s.cards.card(&id).due;
    let new = old + 15 * DAY;
    refused!(s.cards.try_accept_date(&id, &new), Error::DateChanged);
    refused!(s.cards.try_ask_date(&id, &old), Error::DueTooSoon);
    refused!(s.cards.try_ask_date(&id, &(new + 1)), Error::NotOnCard);
    s.cards.ask_date(&id, &new);
    assert_eq!(s.cards.card(&id).due, old, "asking changes nothing");
    refused!(s.cards.try_accept_date(&id, &(new + 1)), Error::DateChanged);
    s.cards.accept_date(&id, &new);
    s.wait(31);
    refused!(s.cards.try_cash_out(&id), Error::BeforeEndDate);
    refused!(
        s.cards.try_ask_date(&id, &(new + 15 * DAY)),
        Error::NotOnCard
    );
}

#[test]
fn a_charge_for_more_time_is_covered_from_the_start() {
    let s = setup();
    let mut terms = s.terms(30);
    terms.extension.fee = 10 * DOLLAR;
    refused!(
        s.cards.try_create(&s.ada, &terms, &locked()),
        Error::NotEnoughLocked
    );
    let id = s
        .cards
        .create(&s.ada, &terms, &tokens_for(510 * DOLLAR, FLOOR));
    s.cards.sign(&id);
    let later = terms.due + 10 * DAY;
    s.cards.ask_date(&id, &later);
    assert_eq!(s.cards.card(&id).owed, AMOUNT, "nothing for only asking");
    s.cards.accept_date(&id, &later);
    s.wait(40);
    s.cards.cash_out(&id);
    assert_eq!(s.state(id), State::Paid);
    assert!(s.dollar.balance(&s.supplier) >= 510 * DOLLAR);
    s.check_books();
}

#[test]
fn giving_more_time_puts_the_key_away_and_takes_the_price_off() {
    let s = setup();
    let id = s.unpaid();
    s.cards.offer(&id, &(490 * DOLLAR));
    let later = s.cards.card(&id).due + 15 * DAY;
    s.cards.ask_date(&id, &later);
    s.cards.accept_date(&id, &later);
    refused!(s.cards.try_cash_out(&id), Error::BeforeEndDate);
    s.wait(15);
    refused!(
        s.cards.try_buy(&id, &s.buyer, &(490 * DOLLAR)),
        Error::PriceChanged
    );
    s.cards.cash_out(&id);
}

// ---- Who can take the money out ----

#[test]
fn without_paying_the_payer_gets_it_back_only_before_the_signature() {
    let s = setup();
    let id = s.issued();
    s.cards.withdraw(&id);
    assert_eq!(s.token.balance(&s.ada), START);
    assert_eq!(s.state(id), State::Cancelled);
    let id = s.signed();
    refused!(s.cards.try_withdraw(&id), Error::WrongState);
    s.check_books();
}

#[test]
fn every_step_needs_the_right_signature() {
    let s = setup();
    let id = s.signed();
    let mut terms = s.terms(30);
    terms.invoice = BytesN::from_array(&s.env, &[8; 32]);
    let issued = s.cards.create(&s.ada, &terms, &locked());
    s.env.set_auths(&[]);
    assert!(s.cards.try_withdraw(&issued).is_err());
    assert!(s.cards.try_sign(&issued).is_err());
    assert!(s.cards.try_confirm_goods(&id).is_err());
    assert!(s.cards.try_dispute(&id).is_err());
    assert!(s.cards.try_agree(&id, &s.ada, &0).is_err());
    assert!(s.cards.try_pay(&id, &s.ada, &1).is_err());
    assert!(s.cards.try_ask_date(&id, &u64::MAX).is_err());
    assert!(s.cards.try_accept_date(&id, &u64::MAX).is_err());
    assert!(s.cards.try_create(&s.ada, &s.terms(30), &locked()).is_err());
    s.wait(40);
    assert!(s.cards.try_offer(&id, &AMOUNT).is_err());
    assert!(s.cards.try_cash_out(&id).is_err());
    assert!(s.cards.try_take_tokens(&id).is_err());
    assert!(s.cards.try_buy(&id, &s.buyer, &AMOUNT).is_err());
}

#[test]
fn bad_cards_are_refused() {
    let s = setup();
    let make = |terms: &Terms, shares: i128| s.cards.try_create(&s.ada, terms, &shares);
    refused!(make(&s.terms(30), 0), Error::BadAmount);
    refused!(make(&s.terms(1), locked()), Error::DueTooSoon);
    refused!(make(&s.terms(121), locked()), Error::NotOnCard);
    let with = |change: &dyn Fn(&mut Terms)| {
        let mut terms = s.terms(30);
        change(&mut terms);
        make(&terms, locked())
    };
    refused!(with(&|t| t.amount = -1), Error::BadAmount);
    refused!(with(&|t| t.floor = 0), Error::BadAmount);
    refused!(with(&|t| t.extension.fee = -1), Error::BadAmount);
    refused!(with(&|t| t.supplier = s.ada.clone()), Error::SamePerson);
    refused!(with(&|t| t.referee = s.supplier.clone()), Error::SamePerson);
    refused!(s.cards.try_card(&99), Error::NoSuchCard);
}

#[test]
fn one_invoice_backs_one_live_card() {
    let s = setup();
    let id = s.issued();
    refused!(
        s.cards.try_create(&s.ada, &s.terms(30), &locked()),
        Error::InvoiceInUse
    );
    s.cards.withdraw(&id);
    let id = s.issued();
    s.wait(30);
    refused!(s.cards.try_sign(&id), Error::TooLate);
}

// ---- Selling the card ----

#[test]
fn a_buyer_takes_the_card_and_its_key() {
    let s = setup();
    let id = s.unpaid();
    let price = 495 * DOLLAR;
    s.cards.offer(&id, &price);
    refused!(
        s.cards.try_buy(&id, &s.buyer, &(price - 1)),
        Error::PriceChanged
    );
    refused!(s.cards.try_buy(&id, &s.ada, &price), Error::SamePerson);
    refused!(s.cards.try_buy(&id, &s.supplier, &price), Error::SamePerson);
    s.cards.buy(&id, &s.buyer, &price);
    assert_eq!(s.dollar.balance(&s.supplier), price, "paid at once");
    s.cards.cash_out(&id);
    assert_eq!(s.env.auths()[0].0, s.buyer);
    assert!(s.dollar.balance(&s.buyer) >= CASH + 5 * DOLLAR);
    s.check_books();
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
    refused!(s.cards.try_dispute(&id), Error::GoodsConfirmed);
    refused!(s.cards.try_agree(&id, &s.supplier, &0), Error::WrongState);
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

// ---- Disputes ----

#[test]
fn a_dispute_stops_the_payment_even_after_the_due_date() {
    let s = setup();
    let id = s.signed();
    s.wait(20);
    s.cards.dispute(&id);
    s.wait(13);
    assert_eq!(s.cards.advance(&id), State::Disputed);
    refused!(s.cards.try_cash_out(&id), Error::WrongState);
    refused!(s.cards.try_offer(&id, &DOLLAR), Error::WrongState);
    refused!(s.cards.try_pay(&id, &s.ada, &DOLLAR), Error::WrongState);
}

#[test]
fn the_referee_can_split_the_money_and_it_is_paid_at_once() {
    let s = setup();
    let id = s.signed();
    refused!(s.cards.try_decide(&id, &0), Error::WrongState);
    s.cards.pay(&id, &s.ada, &(100 * DOLLAR));
    s.cards.dispute(&id);
    refused!(
        s.cards.try_decide(&id, &(400 * DOLLAR + 1)),
        Error::BadAmount
    );
    s.cards.decide(&id, &(200 * DOLLAR));
    assert_eq!(s.state(id), State::Split);
    let got = s.dollar.balance(&s.supplier);
    assert!((300 * DOLLAR..300 * DOLLAR + 10).contains(&got), "{got}");
    s.check_books();
}

#[test]
fn a_split_stands_even_if_the_exchange_is_closed_that_day() {
    let s = setup();
    let id = s.signed();
    s.cards.dispute(&id);
    s.pool.pause(&true);
    s.cards.decide(&id, &(300 * DOLLAR));
    assert_eq!(s.state(id), State::Settling);
    refused!(s.cards.try_advance(&id), Error::CannotSell);
    refused!(s.cards.try_take_tokens(&id), Error::BeforeEndDate);
    s.pool.pause(&false);
    s.env.set_auths(&[]);
    assert_eq!(s.cards.advance(&id), State::Split, "anyone may finish it");
    s.check_books();
}

#[test]
fn a_split_can_also_be_paid_by_the_payer_or_in_tokens() {
    let s = setup();
    let id = s.signed();
    s.cards.dispute(&id);
    s.pool.pause(&true);
    s.cards.decide(&id, &(300 * DOLLAR));
    s.cards.pay(&id, &s.ada, &(100 * DOLLAR));
    s.wait(WAIT_DAYS);
    s.cards.take_tokens(&id);
    assert_eq!(s.state(id), State::Split);
    assert_eq!(
        s.token.balance(&s.supplier),
        tokens_for(200 * DOLLAR, FLOOR)
    );
    s.check_books();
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
    assert_eq!(s.token.balance(&s.ada), START);
    s.check_books();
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
    s.cards.agree(&id, &s.ada, &0);
    assert_eq!(s.state(id), State::Signed, "nobody agrees with themselves");
    s.cards.agree(&id, &s.supplier, &0);
    assert_eq!(s.state(id), State::Cancelled);
    assert_eq!(s.token.balance(&s.ada), START);
    refused!(s.cards.try_agree(&id, &s.buyer, &0), Error::NotYours);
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

const SOLD: usize = 7;
const EXTENDED: usize = 8;
const IN_TOKENS: usize = 9;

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
    for ending in [State::Paid, State::Split, State::Cancelled] {
        assert!(reached(ending as usize) > 0, "never reached {ending:?}");
    }
    assert!(reached(SOLD) > 0 && reached(EXTENDED) > 0 && reached(IN_TOKENS) > 0);
}

/// Presses random buttons for a while, checking the books after each one.
fn play(seed: u64) -> [u32; 10] {
    let mut tally = [0u32; 10];
    let s = setup();
    StellarAssetClient::new(&s.env, &s.token.address).mint(&s.ada, &(90_000 * TOKEN));
    StellarAssetClient::new(&s.env, &s.dollar.address).mint(&s.ada, &(90_000 * DOLLAR));
    StellarAssetClient::new(&s.env, &s.dollar.address).mint(&s.buyer, &(90_000 * DOLLAR));
    let everyone = [&s.supplier, &s.buyer, &s.ada];
    let mut dice = Dice(seed * 7_919);
    for step in 0..60u32 {
        // Mostly the newest cards, so that each one gets enough presses to end.
        let id = s.cards.count().saturating_sub(dice.roll(3)).max(1);
        let part = dice.roll(26) as i128 * 20 * DOLLAR;
        match dice.roll(28) {
            0 | 1 => {
                let mut terms = s.terms(4 + dice.roll(20));
                terms.invoice = BytesN::from_array(&s.env, &[step as u8; 32]);
                terms.extension.times = dice.roll(3) as u32;
                terms.extension.fee = dice.roll(3) as i128 * 10 * DOLLAR;
                let _ = s.cards.try_create(&s.ada, &terms, &(600 * TOKEN));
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
            17 => s.pool.pause(&(dice.roll(2) == 0)),
            18 => s.freeze(&s.token, &s.ada, dice.roll(2) == 0),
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
            25 => {
                if s.cards.try_take_tokens(&id).is_ok() {
                    tally[IN_TOKENS] += 1;
                }
            }
            26 => s.freeze(
                &s.dollar,
                everyone[dice.roll(2) as usize],
                dice.roll(2) == 0,
            ),
            _ => drop(s.cards.try_collect(&id)),
        }
        s.wait(dice.roll(6));
        for id in 1..=s.cards.count() {
            let _ = s.cards.try_advance(&id);
        }
        s.check_books();
    }
    for id in 1..=s.cards.count() {
        tally[s.cards.card(&id).state as usize] += 1;
    }
    tally
}

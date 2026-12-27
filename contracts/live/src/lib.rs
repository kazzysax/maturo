#![no_std]
//! A contract card for tokens that move freely and sell on Stellar, such as USTRY.
//!
//! The payer needs goods or a service, has savings in a token, and has no dollars today.
//! They issue a card and lock tokens behind it. The supplier signs and delivers. The payer
//! pays in USDC by the end date, and every token comes back.
//!
//! If the end date passes unpaid, the key goes to whoever holds the card. They can turn
//! just enough tokens into USDC on the exchange, or sell the card. The key never opens more
//! than what is owed. Before the end date nothing is ever sold.
//!
//! No price feed decides anything here. Both sides sign the lowest price the tokens may be
//! sold at, and enough tokens are locked to cover the card at that price. If the exchange
//! offers less, nothing is sold. After a short wait the holder may take the tokens
//! themselves at the signed price, so a broken or tricked market can never trap them.
//!
//! Nobody has an admin key. The contract cannot be paused, upgraded or redirected, and the
//! limits it starts with are the limits it keeps.

mod pool;
mod store;
mod types;

pub use types::*;

use soroban_sdk::{
    contract, contractimpl, panic_with_error, token::TokenClient, Address, Env, Vec,
};

/// Prices are dollars per token with nine decimals.
const PRICE_ONE: i128 = 1_000_000_000;
/// The furthest away an end date may be, in days.
const LONGEST: u64 = 120;
/// Most cards a single `page` call returns.
const MAX_PAGE: u32 = 25;

#[contract]
pub struct LiveCards;

// Comments on public calls use `//`: `///` would go into the file on the network, and the
// network charges for every byte.
#[contractimpl]
impl LiveCards {
    // `referee_days`: how long a referee has before a dispute falls back to the payer.
    // `wait_days`: how long the key must fail to sell before the tokens can be taken.
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        token: Address,
        dollar: Address,
        pool: Address,
        day_secs: u64,
        referee_days: u64,
        wait_days: u64,
        max_card: i128,
        max_open: i128,
    ) {
        if day_secs == 0
            || referee_days == 0
            || wait_days == 0
            || max_card <= 0
            || max_open < max_card
            || token == dollar
        {
            panic_with_error!(&env, Error::BadConfig);
        }
        let Some((token_place, dollar_place)) = pool::places(&env, &pool, &token, &dollar) else {
            panic_with_error!(&env, Error::BadConfig);
        };
        let config = Config {
            token,
            dollar,
            pool,
            token_place,
            dollar_place,
            day_secs,
            referee_secs: referee_days * day_secs,
            wait_secs: wait_days * day_secs,
            max_card,
            max_open,
        };
        store::init(&env, &config);
    }

    // ---- Issuing and signing a card ----

    // Issues a card and locks the payer's tokens behind it, in one step.
    pub fn create(env: Env, payer: Address, terms: Terms, shares: i128) -> u64 {
        payer.require_auth();
        let config = store::config(&env);
        let now = env.ledger().timestamp();
        let Terms {
            supplier,
            referee,
            amount,
            due,
            invoice,
            extension,
            floor,
        } = terms;

        if amount <= 0 || shares <= 0 || extension.fee < 0 || floor <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        if supplier == payer || referee == payer || referee == supplier {
            panic_with_error!(&env, Error::SamePerson);
        }
        if due <= now + config.day_secs {
            panic_with_error!(&env, Error::DueTooSoon);
        }
        expect(
            &env,
            due <= now + LONGEST * config.day_secs,
            Error::NotOnCard,
        );
        // Every extra charge the card allows has to be covered from the start too.
        let most = amount + extension.fee * extension.times as i128;
        let open = store::open(&env) + most;
        if most > config.max_card || open > config.max_open {
            panic_with_error!(&env, Error::OverLimit);
        }
        // Even sold at the lowest price both sides sign, the tokens pay for all of it.
        if shares < tokens_for(most, floor) {
            panic_with_error!(&env, Error::NotEnoughLocked);
        }
        if store::invoice_in_use(&env, &payer, &invoice) {
            panic_with_error!(&env, Error::InvoiceInUse);
        }

        let id = store::next_id(&env);
        let card = Card {
            id,
            owner: supplier.clone(),
            payer: payer.clone(),
            supplier: supplier.clone(),
            referee,
            amount,
            owed: amount,
            paid: 0,
            due,
            created: now,
            invoice: invoice.clone(),
            shares,
            floor,
            most,
            state: State::Issued,
            goods_ok: false,
            ask: None,
            new_due: 0,
            extension,
            held: 0,
            disputed_at: 0,
            settled_at: 0,
            split_by: None,
            split_amount: 0,
        };
        store::use_invoice(&env, &payer, &invoice, id);
        store::save(&env, &card);
        store::set_open(&env, open);
        tokens(&env, &config).transfer(&payer, env.current_contract_address(), &shares);
        Created {
            payer,
            supplier,
            id,
            amount,
            due,
        }
        .publish(&env);
        id
    }

    // The supplier accepts the card as it is. The payer can no longer take the
    // tokens back without paying.
    pub fn sign(env: Env, id: u64) {
        let mut card = store::load(&env, id);
        card.supplier.require_auth();
        expect(&env, card.state == State::Issued, Error::WrongState);
        expect(&env, env.ledger().timestamp() < card.due, Error::TooLate);
        check_can_receive(&env, &card.supplier);
        card.state = State::Signed;
        store::save(&env, &card);
        Signed {
            supplier: card.supplier,
            id,
        }
        .publish(&env);
    }

    // The payer takes everything back, as long as the supplier has not signed.
    pub fn withdraw(env: Env, id: u64) {
        let mut card = store::load(&env, id);
        card.payer.require_auth();
        expect(&env, card.state == State::Issued, Error::WrongState);
        close(&env, &mut card, State::Cancelled);
        give_back(&env, &mut card);
    }

    // ---- Paying ----

    // Pays in dollars, all at once or in parts. Anyone may pay for the payer.
    // The last part unlocks every token. Also works after the date, until the key is used.
    pub fn pay(env: Env, id: u64, from: Address, amount: i128) {
        from.require_auth();
        let mut card = store::load(&env, id);
        expect(
            &env,
            matches!(card.state, State::Signed | State::Settling),
            Error::WrongState,
        );
        expect(&env, amount > 0 && amount <= card.owed, Error::BadAmount);
        let usdc = dollars(&env);
        let sent = usdc
            .try_transfer(&from, &card.owner, &amount)
            .is_ok_and(|inner| inner.is_ok());
        if !sent {
            // The owner's wallet cannot take dollars. That must not stop the payer from
            // paying in time, so the money waits here for the owner.
            usdc.transfer(&from, env.current_contract_address(), &amount);
            card.held += amount;
        }
        record_payment(&env, &mut card, amount, false);
        finish_if_paid(&env, &mut card);
    }

    // Sends the owner dollars that their wallet could not take when they were paid.
    pub fn collect(env: Env, id: u64) {
        let mut card = store::load(&env, id);
        expect(&env, card.held > 0, Error::WrongState);
        let held = card.held;
        card.held = 0;
        store::save(&env, &card);
        dollars(&env).transfer(&env.current_contract_address(), &card.owner, &held);
    }

    // ---- The extension both sides signed ----

    // The payer asks for more time, within what the card allows. Nothing changes until
    // the owner accepts it. This also works after the end date, until the key is used.
    pub fn ask_date(env: Env, id: u64, due: u64) {
        let mut card = store::load(&env, id);
        card.payer.require_auth();
        check_can_move(&env, &card);
        expect(&env, due > card.due, Error::DueTooSoon);
        let longest = card.extension.days * store::config(&env).day_secs;
        expect(
            &env,
            card.extension.times > 0 && due <= card.due + longest,
            Error::NotOnCard,
        );
        card.new_due = due;
        store::save(&env, &card);
    }

    // The owner accepts the new date. `due` must match what was asked for.
    pub fn accept_date(env: Env, id: u64, due: u64) {
        let mut card = store::load(&env, id);
        card.owner.require_auth();
        check_can_move(&env, &card);
        expect(
            &env,
            card.new_due != 0 && card.new_due == due,
            Error::DateChanged,
        );
        card.due = due;
        card.new_due = 0;
        card.extension.times -= 1;
        card.amount += card.extension.fee;
        card.owed += card.extension.fee;
        // The key goes back in the drawer, and so does any price it had.
        card.ask = None;
        store::save(&env, &card);
        DateMoved {
            owner: card.owner,
            id,
            due,
        }
        .publish(&env);
    }

    // ---- While the card waits ----

    // The payer confirms the delivery. Nothing can stop the key after this.
    pub fn confirm_goods(env: Env, id: u64) {
        let mut card = store::load(&env, id);
        card.payer.require_auth();
        expect(&env, card.state == State::Signed, Error::WrongState);
        card.goods_ok = true;
        card.split_by = None;
        store::save(&env, &card);
        GoodsConfirmed {
            payer: card.payer,
            id,
        }
        .publish(&env);
    }

    // ---- The key: after the end date ----

    // The owner turns the key: just enough tokens are sold for USDC to pay what is owed,
    // and the rest go back to the payer. Fails if the exchange pays less than the lowest
    // price on the card. It also finishes a split that could not be paid at once.
    pub fn cash_out(env: Env, id: u64) {
        let mut card = store::load(&env, id);
        card.owner.require_auth();
        check_key(&env, &card);
        expect(&env, sell(&env, &mut card), Error::CannotSell);
        finish_if_paid(&env, &mut card);
    }

    // If the tokens still cannot be sold some days later, the owner takes them instead,
    // at the lowest price both sides signed. The rest go back to the payer.
    pub fn take_tokens(env: Env, id: u64) {
        let config = store::config(&env);
        let mut card = store::load(&env, id);
        card.owner.require_auth();
        check_key(&env, &card);
        let since = if card.state == State::Settling {
            card.settled_at
        } else {
            card.due
        };
        expect(
            &env,
            env.ledger().timestamp() >= since + config.wait_secs,
            Error::BeforeEndDate,
        );
        expect(&env, !sell(&env, &mut card), Error::CanStillSell);
        let owed = card.owed;
        let take = tokens_for(owed, card.floor).min(card.shares);
        card.shares -= take;
        store::save(&env, &card);
        tokens(&env, &config).transfer(&env.current_contract_address(), &card.owner, &take);
        KeyUsed {
            owner: card.owner.clone(),
            id,
            tokens: take,
            in_tokens: true,
        }
        .publish(&env);
        record_payment(&env, &mut card, owed, true);
        finish_if_paid(&env, &mut card);
    }

    // Or the owner puts the card up for sale, key included.
    pub fn offer(env: Env, id: u64, price: i128) {
        let mut card = store::load(&env, id);
        card.owner.require_auth();
        check_key(&env, &card);
        expect(&env, card.state == State::Signed, Error::WrongState);
        expect(&env, price > 0 && price <= card.owed, Error::BadAmount);
        card.ask = Some(price);
        store::save(&env, &card);
        Offered {
            owner: card.owner,
            id,
            price,
        }
        .publish(&env);
    }

    pub fn cancel_offer(env: Env, id: u64) {
        let mut card = store::load(&env, id);
        card.owner.require_auth();
        card.ask = None;
        store::save(&env, &card);
    }

    // Pays the owner now and takes over the card. `price` must match what is on offer.
    pub fn buy(env: Env, id: u64, buyer: Address, price: i128) {
        buyer.require_auth();
        let mut card = store::load(&env, id);
        check_key(&env, &card);
        expect(&env, card.ask == Some(price), Error::PriceChanged);
        expect(
            &env,
            buyer != card.owner && buyer != card.payer,
            Error::SamePerson,
        );
        // Dollars that wait here belong to the seller, who has to collect them first.
        expect(&env, card.held == 0, Error::WrongState);
        check_can_receive(&env, &buyer);
        let seller = card.owner.clone();
        card.owner = buyer.clone();
        card.ask = None;
        // The buyer had no part in the delivery, so it can no longer be argued about,
        // not even if they later agree to an extension.
        card.goods_ok = true;
        card.split_by = None;
        store::save(&env, &card);
        dollars(&env).transfer(&buyer, &seller, &price);
        Sold {
            seller,
            buyer,
            id,
            price,
        }
        .publish(&env);
    }

    // ---- When something goes wrong ----

    // The payer stops the card. Not after confirming the delivery, and not once it is due.
    pub fn dispute(env: Env, id: u64) {
        let mut card = store::load(&env, id);
        card.payer.require_auth();
        expect(&env, card.state == State::Signed, Error::WrongState);
        expect(&env, !card.goods_ok, Error::GoodsConfirmed);
        let now = env.ledger().timestamp();
        expect(&env, now < card.due, Error::TooLate);
        card.state = State::Disputed;
        card.disputed_at = now;
        store::save(&env, &card);
        Disputed {
            payer: card.payer,
            id,
        }
        .publish(&env);
    }

    // The payer or the supplier suggests how much the supplier should get. When the
    // other one suggests the same amount, it is done. Zero cancels the card.
    pub fn agree(env: Env, id: u64, who: Address, to_supplier: i128) {
        who.require_auth();
        let mut card = store::load(&env, id);
        expect(
            &env,
            who == card.payer || who == card.supplier,
            Error::NotYours,
        );
        let open =
            card.state == State::Signed && !card.goods_ok && env.ledger().timestamp() < card.due;
        expect(
            &env,
            card.state == State::Disputed || open,
            Error::WrongState,
        );
        check_split(&env, &card, to_supplier);
        let other_side_said_so =
            card.split_amount == to_supplier && card.split_by.as_ref().is_some_and(|by| *by != who);
        if other_side_said_so {
            resolve(&env, &mut card, to_supplier);
        } else {
            card.split_by = Some(who);
            card.split_amount = to_supplier;
            store::save(&env, &card);
        }
    }

    // The referee named on the card decides a dispute. The money can only go to the
    // supplier and the payer.
    pub fn decide(env: Env, id: u64, to_supplier: i128) {
        let mut card = store::load(&env, id);
        card.referee.require_auth();
        expect(&env, card.state == State::Disputed, Error::WrongState);
        check_split(&env, &card, to_supplier);
        resolve(&env, &mut card, to_supplier);
    }

    // ---- What anyone may press ----

    // Pays out a split that could not be paid at once, or ends a dispute nobody decided.
    // It can only pay the people on the card.
    pub fn advance(env: Env, id: u64) -> State {
        let mut card = store::load(&env, id);
        let late = card.disputed_at + store::config(&env).referee_secs;
        match card.state {
            State::Disputed if env.ledger().timestamp() >= late => {
                resolve(&env, &mut card, 0);
            }
            State::Settling => {
                expect(&env, sell(&env, &mut card), Error::CannotSell);
                finish_if_paid(&env, &mut card);
            }
            _ => {}
        }
        card.state
    }

    // Sends the payer tokens that could not be returned when the card closed.
    pub fn claim_back(env: Env, id: u64) {
        let mut card = store::load(&env, id);
        expect(&env, is_closed(&card), Error::WrongState);
        give_back(&env, &mut card);
    }

    // ---- Reading ----

    pub fn card(env: Env, id: u64) -> Card {
        store::load(&env, id)
    }

    // Cards made so far. Ids run from 1 to this number.
    pub fn count(env: Env) -> u64 {
        store::count(&env)
    }

    // Up to 25 cards, newest first, starting at `from`.
    pub fn page(env: Env, from: u64, limit: u32) -> Vec<Card> {
        let mut cards = Vec::new(&env);
        let mut id = from.min(store::count(&env));
        while id > 0 && cards.len() < limit.min(MAX_PAGE) {
            cards.push_back(store::load(&env, id));
            id -= 1;
        }
        cards
    }

    // How many tokens it takes to get this many dollars on the exchange right now.
    pub fn quote(env: Env, dollars: i128) -> Option<i128> {
        pool::quote(&env, &store::config(&env), dollars)
    }

    // What all open cards can come to together. It never passes `max_open`.
    pub fn open_total(env: Env) -> i128 {
        store::open(&env)
    }

    pub fn config(env: Env) -> Config {
        store::config(&env)
    }
}

fn expect(env: &Env, ok: bool, error: Error) {
    if !ok {
        panic_with_error!(env, error);
    }
}

fn dollars(env: &Env) -> TokenClient<'_> {
    TokenClient::new(env, &store::config(env).dollar)
}

fn tokens<'a>(env: &Env, config: &Config) -> TokenClient<'a> {
    TokenClient::new(env, &config.token)
}

/// The tokens that bring in `dollars` at `price`, rounded up.
fn tokens_for(dollars: i128, price: i128) -> i128 {
    (dollars * PRICE_ONE + price - 1) / price
}

fn is_closed(card: &Card) -> bool {
    matches!(card.state, State::Paid | State::Split | State::Cancelled)
}

/// The key works once the end date has passed, or once a split has been decided.
fn check_key(env: &Env, card: &Card) {
    expect(
        env,
        matches!(card.state, State::Signed | State::Settling),
        Error::WrongState,
    );
    expect(
        env,
        card.state == State::Settling || env.ledger().timestamp() >= card.due,
        Error::BeforeEndDate,
    );
}

/// A date can move while the card is signed and the key has not been used.
fn check_can_move(env: &Env, card: &Card) {
    expect(env, card.state == State::Signed, Error::WrongState);
}

/// A classic account needs a trustline before it can be paid in USDC.
fn check_can_receive(env: &Env, who: &Address) {
    let ready = dollars(env)
        .try_balance(who)
        .is_ok_and(|inner| inner.is_ok());
    expect(env, ready, Error::CannotReceive);
}

fn record_payment(env: &Env, card: &mut Card, amount: i128, from_guarantee: bool) {
    card.owed -= amount;
    card.paid += amount;
    // A price or a split was named for the old amount.
    card.ask = None;
    card.split_by = None;
    Paid {
        owner: card.owner.clone(),
        id: card.id,
        amount,
        owed: card.owed,
        from_guarantee,
    }
    .publish(env);
}

fn check_split(env: &Env, card: &Card, to_supplier: i128) {
    expect(
        env,
        (0..=card.owed).contains(&to_supplier),
        Error::BadAmount,
    );
}

/// Ends a disagreement: the supplier is owed `to_supplier`, and the rest is the payer's.
fn resolve(env: &Env, card: &mut Card, to_supplier: i128) {
    card.owed = to_supplier;
    card.split_by = None;
    card.settled_at = env.ledger().timestamp();
    card.state = State::Settling;
    Resolved {
        supplier: card.supplier.clone(),
        id: card.id,
        to_supplier,
    }
    .publish(env);
    if to_supplier > 0 {
        // If it cannot be sold now, the split still stands and the key still works.
        sell(env, card);
    }
    finish_if_paid(env, card);
}

/// Sells just enough tokens to pay the owner what is owed. False, with nothing changed,
/// if the exchange cannot do it at the lowest price on the card or better.
fn sell(env: &Env, card: &mut Card) -> bool {
    let config = store::config(env);
    let owed = card.owed;
    let most = tokens_for(owed, card.floor).min(card.shares);
    let Some(needed) = pool::quote(env, &config, owed) else {
        return false;
    };
    if needed > most {
        return false;
    }
    let usdc = dollars(env);
    let me = env.current_contract_address();
    let before = usdc.balance(&me);
    if !pool::try_sell(env, &config, needed, owed) {
        return false;
    }
    let got = usdc.balance(&me) - before;
    // The exchange said yes and paid less. Everything is undone.
    expect(env, got >= owed, Error::CannotSell);
    card.shares -= needed;
    // Rounding can bring in a hair more than what is owed. It goes to the owner.
    usdc.transfer(&me, &card.owner, &got);
    KeyUsed {
        owner: card.owner.clone(),
        id: card.id,
        tokens: needed,
        in_tokens: false,
    }
    .publish(env);
    record_payment(env, card, owed, true);
    true
}

/// Closes the card with the word that fits what was paid, and returns what is left.
fn finish_if_paid(env: &Env, card: &mut Card) {
    if card.owed > 0 {
        store::save(env, card);
        return;
    }
    let end = if card.paid >= card.amount {
        State::Paid
    } else if card.paid > 0 {
        State::Split
    } else {
        State::Cancelled
    };
    close(env, card, end);
    give_back(env, card);
}

fn close(env: &Env, card: &mut Card, state: State) {
    card.state = state;
    card.ask = None;
    store::set_open(env, store::open(env) - card.most);
    if state == State::Cancelled {
        store::free_invoice(env, &card.payer, &card.invoice);
    }
}

/// Returns what is left to the payer. If the payer cannot receive it right now, it stays
/// on the card for `claim_back`, so a blocked payer can never block the supplier.
fn give_back(env: &Env, card: &mut Card) {
    let shares = card.shares;
    // Cleared before the transfer, so nothing can be sent twice.
    card.shares = 0;
    store::save(env, card);
    if shares > 0 {
        let sent = tokens(env, &store::config(env))
            .try_transfer(&env.current_contract_address(), &card.payer, &shares)
            .is_ok_and(|inner| inner.is_ok());
        if !sent {
            card.shares = shares;
            store::save(env, card);
        }
    }
}

#[cfg(test)]
mod test;

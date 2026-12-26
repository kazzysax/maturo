#![no_std]
//! A contract card: a payment two sides agree on, guaranteed by tokenized fund money.
//!
//! The payer needs goods or a service, has savings in a fund, and has no dollars today.
//! They issue a card and lock fund tokens behind it. The supplier signs and delivers. The
//! payer pays in dollars by the end date, and every token comes back with its interest.
//!
//! If the end date passes unpaid, the key goes to whoever holds the card. They can cash
//! out what is still owed, or sell the card. The key never opens more than what is owed,
//! and it pays dollars, not tokens. Before the end date nothing is ever sold.
//!
//! Nobody has an admin key here. The contract cannot be paused, upgraded or redirected.

mod fund;
mod store;
mod types;

pub use types::*;

use soroban_sdk::{
    contract, contractimpl, panic_with_error, token::TokenClient, Address, Env, Vec,
};

/// Fund prices are dollars per token with nine decimals.
const PRICE_ONE: i128 = 1_000_000_000;
/// Tokens locked must be worth at least 2% more than the card.
const CUSHION_BPS: i128 = 200;
const BPS: i128 = 10_000;
/// Most cards a single `page` call returns.
const MAX_PAGE: u32 = 25;

#[contract]
pub struct Cards;

#[contractimpl]
impl Cards {
    /// `referee_days`: how long a referee has before a dispute falls back to the payer.
    pub fn __constructor(
        env: Env,
        fund: Address,
        dollar: Address,
        day_secs: u64,
        referee_days: u64,
    ) {
        if day_secs == 0 || referee_days == 0 {
            panic_with_error!(&env, Error::BadConfig);
        }
        let config = Config {
            fund,
            dollar,
            referee_secs: referee_days * day_secs,
            day_secs,
        };
        store::init(&env, &config);
    }

    // ---- Issuing and signing a card ----

    /// Issues a card and locks the payer's tokens behind it, in one step.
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
        } = terms;

        if amount <= 0 || shares <= 0 || extension.fee < 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        if supplier == payer || referee == payer || referee == supplier {
            panic_with_error!(&env, Error::SamePerson);
        }
        if due <= now + config.day_secs {
            panic_with_error!(&env, Error::DueTooSoon);
        }
        // Every extra charge the card allows has to be covered from the start too.
        let most = amount + extension.fee * extension.times as i128;
        if value_of(&env, &config, shares) < with_cushion(most) {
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
            state: State::Issued,
            goods_ok: false,
            ask: None,
            new_due: 0,
            extension,
            order: None,
            cash: 0,
            disputed_at: 0,
            split_by: None,
            split_amount: 0,
        };
        store::use_invoice(&env, &payer, &invoice, id);
        store::save(&env, &card);
        fund::pull(&env, &config, &payer, shares);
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

    /// The supplier accepts the card as it is. The payer can no longer take the
    /// tokens back without paying.
    pub fn sign(env: Env, id: u64) {
        let mut card = store::load(&env, id);
        card.supplier.require_auth();
        expect(&env, card.state == State::Issued, Error::WrongState);
        expect(&env, env.ledger().timestamp() < card.due, Error::TooLate);
        card.state = State::Signed;
        store::save(&env, &card);
        Signed {
            supplier: card.supplier,
            id,
        }
        .publish(&env);
    }

    /// The payer takes everything back, as long as the supplier has not signed.
    pub fn withdraw(env: Env, id: u64) {
        let mut card = store::load(&env, id);
        card.payer.require_auth();
        expect(&env, card.state == State::Issued, Error::WrongState);
        close(&env, &mut card, State::Cancelled);
        give_back(&env, &mut card);
    }

    // ---- Paying ----

    /// Pays in dollars, all at once or in parts. Anyone may pay for the payer.
    /// The last part unlocks every token. Also works after the date.
    pub fn pay(env: Env, id: u64, from: Address, amount: i128) {
        from.require_auth();
        let mut card = store::load(&env, id);
        expect(
            &env,
            matches!(card.state, State::Signed | State::Short),
            Error::WrongState,
        );
        expect(&env, amount > 0 && amount <= card.owed, Error::BadAmount);
        dollars(&env).transfer(&from, &card.owner, &amount);
        record_payment(&env, &mut card, amount, false);
        if card.owed == 0 {
            close(&env, &mut card, State::Paid);
            give_back(&env, &mut card);
        } else {
            store::save(&env, &card);
        }
    }

    // ---- The extension both sides signed ----

    /// The payer asks for more time, within what the card allows. Nothing changes until
    /// the owner accepts it. This also works after the end date, until the key is used.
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

    /// The owner accepts the new date. `due` must match what was asked for.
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

    /// The payer confirms the delivery. Nothing can stop the key after this.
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

    /// Anyone approved by the fund may add tokens, for example after the price dips.
    pub fn top_up(env: Env, id: u64, from: Address, shares: i128) {
        from.require_auth();
        let mut card = store::load(&env, id);
        expect(&env, shares > 0, Error::BadAmount);
        expect(
            &env,
            card.order.is_none() && is_open(&card),
            Error::WrongState,
        );
        card.shares += shares;
        store::save(&env, &card);
        fund::pull(&env, &store::config(&env), &from, shares);
        ToppedUp { from, id, shares }.publish(&env);
    }

    // ---- The key: after the end date ----

    /// The owner turns the key: the fund is asked for just enough cash to pay what is
    /// owed. The payer can still pay in dollars while that is on its way.
    pub fn cash_out(env: Env, id: u64) {
        let mut card = store::load(&env, id);
        card.owner.require_auth();
        check_key(&env, &card);
        card.ask = None;
        KeyUsed {
            owner: card.owner.clone(),
            id,
        }
        .publish(&env);
        use_guarantee(&env, &store::config(&env), &mut card);
        expect(&env, card.order.is_some(), Error::FundRefused);
    }

    /// Or the owner puts the card up for sale, key included.
    pub fn offer(env: Env, id: u64, price: i128) {
        let mut card = store::load(&env, id);
        card.owner.require_auth();
        check_key(&env, &card);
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

    /// Pays the owner now and takes over the card. `price` must match what is on offer.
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

    /// The payer stops the card. Not after confirming the delivery, and not once it is due.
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

    /// The payer or the supplier suggests how much the supplier should get. When the
    /// other one suggests the same amount, it is done. Zero cancels the card.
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

    /// The referee named on the card decides a dispute. The money can only go to the
    /// supplier and the payer.
    pub fn decide(env: Env, id: u64, to_supplier: i128) {
        let mut card = store::load(&env, id);
        card.referee.require_auth();
        expect(&env, card.state == State::Disputed, Error::WrongState);
        check_split(&env, &card, to_supplier);
        resolve(&env, &mut card, to_supplier);
    }

    // ---- What anyone may press ----

    /// Collects cash the fund has paid out and sends it on, or ends a dispute nobody
    /// decided. It never starts a cash-out, and can only pay the people on the card.
    pub fn advance(env: Env, id: u64) -> State {
        let config = store::config(&env);
        let mut card = store::load(&env, id);
        let now = env.ledger().timestamp();

        match card.state {
            State::Disputed if now >= card.disputed_at + config.referee_secs => {
                resolve(&env, &mut card, 0);
            }
            State::Signed if card.order.is_some() => use_guarantee(&env, &config, &mut card),
            State::Settling => use_guarantee(&env, &config, &mut card),
            // The payer paid while the fund's cash was on its way. It is theirs.
            _ if is_closed(&card) && card.order.is_some() => {
                collect(&env, &config, &mut card);
                give_back(&env, &mut card);
            }
            _ => {}
        }
        card.state
    }

    /// Sends the payer anything still here after the card closed: change that could not be
    /// delivered, or cash the fund sent after the payer had already paid.
    pub fn claim_back(env: Env, id: u64) {
        let mut card = store::load(&env, id);
        expect(&env, is_closed(&card), Error::WrongState);
        collect(&env, &store::config(&env), &mut card);
        give_back(&env, &mut card);
    }

    // ---- Reading ----

    pub fn card(env: Env, id: u64) -> Card {
        store::load(&env, id)
    }

    /// Cards made so far. Ids run from 1 to this number.
    pub fn count(env: Env) -> u64 {
        store::count(&env)
    }

    /// Up to 25 cards, newest first, starting at `from`.
    pub fn page(env: Env, from: u64, limit: u32) -> Vec<Card> {
        let mut cards = Vec::new(&env);
        let mut id = from.min(store::count(&env));
        while id > 0 && cards.len() < limit.min(MAX_PAGE) {
            cards.push_back(store::load(&env, id));
            id -= 1;
        }
        cards
    }

    /// What the tokens locked to a card are worth today, in dollars.
    pub fn worth(env: Env, id: u64) -> i128 {
        let card = store::load(&env, id);
        value_of(&env, &store::config(&env), card.shares) + card.cash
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

fn value_of(env: &Env, config: &Config, shares: i128) -> i128 {
    shares * fund::price(env, config) / PRICE_ONE
}

fn with_cushion(amount: i128) -> i128 {
    amount * (BPS + CUSHION_BPS) / BPS
}

fn is_open(card: &Card) -> bool {
    matches!(card.state, State::Issued | State::Signed | State::Disputed)
}

fn is_closed(card: &Card) -> bool {
    matches!(
        card.state,
        State::Paid | State::Short | State::Split | State::Cancelled
    )
}

/// The key works once the end date has passed, and only until it has been used.
fn check_key(env: &Env, card: &Card) {
    expect(
        env,
        card.state == State::Signed && card.order.is_none(),
        Error::WrongState,
    );
    expect(
        env,
        env.ledger().timestamp() >= card.due,
        Error::BeforeEndDate,
    );
}

/// A date can move while the card is signed and the key has not been used.
fn check_can_move(env: &Env, card: &Card) {
    expect(
        env,
        card.state == State::Signed && card.order.is_none(),
        Error::WrongState,
    );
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
    let config = store::config(env);
    card.owed = to_supplier;
    card.split_by = None;
    Resolved {
        supplier: card.supplier.clone(),
        id: card.id,
        to_supplier,
    }
    .publish(env);

    if to_supplier == 0 {
        finish(env, card);
        return;
    }
    card.state = State::Settling;
    use_guarantee(env, &config, card);
}

/// One step of turning the guarantee into a payment.
fn use_guarantee(env: &Env, config: &Config, card: &mut Card) {
    if card.order.is_none() {
        cash_in(env, config, card);
    }
    collect(env, config, card);
    if card.cash > 0 {
        let pay = card.owed.min(card.cash);
        card.cash -= pay;
        dollars(env).transfer(&env.current_contract_address(), &card.owner, &pay);
        record_payment(env, card, pay, true);
        if card.owed == 0 || card.shares == 0 {
            finish(env, card);
            return;
        }
        // The fund paid less than its price said. There are tokens left, so ask again.
        cash_in(env, config, card);
    }
    store::save(env, card);
}

/// Asks the fund to turn just enough tokens into dollars. The rest keep earning.
fn cash_in(env: &Env, config: &Config, card: &mut Card) {
    let price = fund::price(env, config);
    // Rounded up, plus one unit, so rounding never leaves the card short.
    let needed = (card.owed * PRICE_ONE + price - 1) / price + 1;
    let shares = needed.min(card.shares);
    // A frozen holder cannot cash in. The card then waits, and anyone can try again.
    if let Some(order) = fund::try_redeem(env, config, shares) {
        card.shares -= shares;
        card.order = Some(order);
    }
}

/// Takes in the fund's cash if it has arrived.
fn collect(env: &Env, config: &Config, card: &mut Card) {
    if let Some(cash) = card
        .order
        .and_then(|order| fund::try_collect(env, config, order))
    {
        card.cash += cash;
        card.order = None;
    }
}

/// Closes the card with the word that fits what was paid, and returns what is left.
fn finish(env: &Env, card: &mut Card) {
    let end = if card.owed > 0 {
        State::Short
    } else if card.paid >= card.amount {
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
    if state == State::Cancelled {
        store::free_invoice(env, &card.payer, &card.invoice);
    }
}

/// Returns what is left to the payer. If the payer cannot receive it right now, it stays
/// on the card for `claim_back`, so a blocked payer can never block the supplier.
fn give_back(env: &Env, card: &mut Card) {
    let config = store::config(env);
    let (shares, cash) = (card.shares, card.cash);
    // Cleared before the transfers, so nothing can be sent twice.
    card.shares = 0;
    card.cash = 0;
    store::save(env, card);
    if shares > 0 && !fund::try_push(env, &config, &card.payer, shares) {
        card.shares = shares;
    }
    if cash > 0 {
        let sent = dollars(env)
            .try_transfer(&env.current_contract_address(), &card.payer, &cash)
            .is_ok_and(|inner| inner.is_ok());
        if !sent {
            card.cash = cash;
        }
    }
    store::save(env, card);
}

#[cfg(test)]
mod test;

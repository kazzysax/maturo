// Plain `//` here too, so the words stay out of the file on the network.

use soroban_sdk::{contracterror, contractevent, contracttype, Address, BytesN};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NoSuchCard = 1,
    BadAmount = 2,
    SamePerson = 3,
    DueTooSoon = 4,
    NotEnoughLocked = 5,
    InvoiceInUse = 6,
    WrongState = 7,
    TooLate = 8,
    // The key does nothing before the end date.
    BeforeEndDate = 9,
    GoodsConfirmed = 10,
    PriceChanged = 11,
    NotYours = 12,
    BadConfig = 13,
    DateChanged = 14,
    // Longer, or more often, than the card allows.
    NotOnCard = 15,
    // The exchange will not sell the tokens at the lowest price on the card, or better.
    CannotSell = 16,
    // Larger than one card may be, or than this contract may guard in all.
    OverLimit = 17,
    // This wallet cannot receive dollars. It needs a trustline for them first.
    CannotReceive = 18,
    // The tokens can still be sold for dollars, so they cannot be taken as they are.
    CanStillSell = 19,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum State {
    // Tokens are locked and the supplier has not signed yet.
    Issued = 0,
    // Signed by the supplier. The tokens are its guarantee, and they go on earning.
    Signed = 1,
    // Stopped by the payer.
    Disputed = 2,
    // A split was decided, and the tokens could not be sold yet.
    Settling = 3,
    Paid = 4,
    // Shared between the supplier and the payer.
    Split = 5,
    // Everything went back to the payer.
    Cancelled = 6,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    // What is locked, for example USTRY.
    pub token: Address,
    // What cards are paid in: USDC.
    pub dollar: Address,
    // The exchange pool that turns one into the other.
    pub pool: Address,
    pub token_place: u32,
    pub dollar_place: u32,
    pub day_secs: u64,
    pub referee_secs: u64,
    // How long after the key works the tokens themselves can be taken, if nobody buys them.
    pub wait_secs: u64,
    // The most one card can come to.
    pub max_card: i128,
    // The most all open cards can come to together.
    pub max_open: i128,
}

// How the end date may move. Both sides sign this with the rest of the card.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Extension {
    // How many more times it may move. Zero means never.
    pub times: u32,
    // The most days it may move each time.
    pub days: u64,
    // Added to what is owed each time, or zero.
    pub fee: i128,
}

// What the payer fills in. Everything here is what the supplier signs.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub supplier: Address,
    pub referee: Address,
    // Dollars, with seven decimals.
    pub amount: i128,
    // Unix seconds.
    pub due: u64,
    // SHA-256 of the invoice file. The file itself stays with its owners.
    pub invoice: BytesN<32>,
    pub extension: Extension,
    // The lowest price the tokens may be sold at: dollars per token, nine decimals.
    pub floor: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Card {
    pub id: u64,
    pub payer: Address,
    pub supplier: Address,
    pub referee: Address,
    // Who the card is paid to. The supplier, until the card is sold.
    pub owner: Address,
    pub amount: i128,
    // What the owner has still to receive.
    pub owed: i128,
    // What has been paid on the card so far.
    pub paid: i128,
    pub due: u64,
    pub created: u64,
    pub invoice: BytesN<32>,
    // Tokens still locked to this card.
    pub shares: i128,
    pub floor: i128,
    // The most the card can come to, with every extra charge it allows.
    pub most: i128,
    pub state: State,
    pub goods_ok: bool,
    // The price, when the card is up for sale.
    pub ask: Option<i128>,
    // A new due date the payer is asking for, or 0.
    pub new_due: u64,
    pub extension: Extension,
    // Dollars the payer paid that the owner's wallet could not receive yet.
    pub held: i128,
    pub disputed_at: u64,
    // When a split was decided, or 0.
    pub settled_at: u64,
    // Who last suggested a split, and how much the supplier would get.
    pub split_by: Option<Address>,
    pub split_amount: i128,
}

#[contractevent]
pub struct Created {
    #[topic]
    pub payer: Address,
    #[topic]
    pub supplier: Address,
    pub id: u64,
    pub amount: i128,
    pub due: u64,
}

#[contractevent]
pub struct Signed {
    #[topic]
    pub supplier: Address,
    pub id: u64,
}

#[contractevent]
pub struct GoodsConfirmed {
    #[topic]
    pub payer: Address,
    pub id: u64,
}

#[contractevent]
pub struct Offered {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub price: i128,
}

#[contractevent]
pub struct Sold {
    #[topic]
    pub seller: Address,
    #[topic]
    pub buyer: Address,
    pub id: u64,
    pub price: i128,
}

#[contractevent]
pub struct Disputed {
    #[topic]
    pub payer: Address,
    pub id: u64,
}

#[contractevent]
pub struct Resolved {
    #[topic]
    pub supplier: Address,
    pub id: u64,
    pub to_supplier: i128,
}

#[contractevent]
pub struct DateMoved {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub due: u64,
}

#[contractevent]
pub struct Paid {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub amount: i128,
    pub owed: i128,
    // True when the money came out of the guarantee, not from the payer.
    pub from_guarantee: bool,
}

#[contractevent]
pub struct KeyUsed {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub tokens: i128,
    // True when the owner took the tokens themselves, because nobody would buy them.
    pub in_tokens: bool,
}

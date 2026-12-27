//! Plays cards on a copy of Stellar's mainnet.
//!
//! Every ledger entry a test touches is read from the real network when it is first
//! needed: USDC, the tokens, their issuers, and the Aquarius pools with their real code and
//! reserves. What the test changes stays in memory. Nothing is signed, sent or spent.
//!
//! These need the internet, so they only run when asked:
//! `cargo test -p live-card-contract --test mainnet_copy -- --ignored --nocapture`

use live_card_contract::{Card, Error, Extension, LiveCardsArgs, LiveCardsClient, State, Terms};
use soroban_sdk::{
    contractclient,
    testutils::{
        Address as _, EnvTestConfig, HostError, Ledger, LedgerInfo, SnapshotSource,
        SnapshotSourceInput,
    },
    token::{StellarAssetClient, TokenClient},
    xdr::{
        AccountEntry, AccountEntryExt, AccountId, AlphaNum4, AssetCode4, LedgerEntry,
        LedgerEntryData, LedgerEntryExt, LedgerKey, Limits, PublicKey, ReadXdr, SequenceNumber,
        String32, Thresholds, TrustLineAsset, TrustLineEntry, TrustLineEntryExt, Uint256, WriteXdr,
    },
    Address, BytesN, Env, Vec as SorobanVec,
};
use std::{cell::RefCell, collections::HashMap, process::Command, rc::Rc, sync::Mutex};

/// The very file that would be deployed.
const LIVE: &[u8] = include_bytes!("../../wasm/live.wasm");
const RPC: [&str; 2] = [
    "https://mainnet.sorobanrpc.com",
    "https://soroban-rpc.aqua.network",
];
const USDC: &str = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const DAY: u64 = 86_400;
const ONE: i128 = 10_000_000;

struct Live {
    name: &'static str,
    token: &'static str,
    pool: &'static str,
    /// How far below today's price the card's lowest price is, in basis points.
    cushion: i128,
}

const TOKENS: [Live; 3] = [
    Live {
        name: "USTRY",
        token: "CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR",
        pool: "CCX2TYR4AQTPPMTZOIMP3YIBHAYLLSTXVP47PAGTL753PCQFSKV32MIA",
        cushion: 300,
    },
    Live {
        name: "CETES",
        token: "CAL6ER2TI6CTRAY6BFXWNWA7WTYXUXTQCHUBCIBU5O6KM3HJFG6Z6VXV",
        pool: "CCKGQSQG5JLZBMYMB4HT6M4H7FUC3NK5C75MIHN6627LRAY5B2SYL2AD",
        cushion: 1_200,
    },
    Live {
        name: "USDY",
        token: "CB3YA656OYIHU57657I5KGSBRHE5I3OZU4VFC22PYAOANFZHEWNYGAGP",
        pool: "CAFHLHGZXOVNCGFJ7DOXL7JDNMBCEZKDI3LS5NRQH3GXC7CSIMQZHUSM",
        cushion: 300,
    },
];

#[contractclient(name = "RealPool")]
#[allow(dead_code)]
trait RealPoolInterface {
    fn get_reserves(env: Env) -> SorobanVec<u128>;
    fn swap(env: Env, user: Address, in_idx: u32, out_idx: u32, amount: u128, min: u128) -> u128;
}

// ---- Reading the real network, one entry at a time ----

fn ask(method: &str, params: &str) -> String {
    let body = format!(r#"{{"jsonrpc":"2.0","id":1,"method":"{method}","params":{params}}}"#);
    for tries in 0..12 {
        let out = Command::new("curl")
            .args(["-sS", "-m", "20", "-H", "content-type: application/json"])
            .args(["-d", &body, RPC[tries % RPC.len()]])
            .output()
            .expect("curl is installed");
        let text = String::from_utf8_lossy(&out.stdout).into_owned();
        if text.contains("\"result\"") {
            return text;
        }
        // Public servers limit how often they answer.
        std::thread::sleep(std::time::Duration::from_millis(500 * (tries as u64 + 1)));
    }
    panic!("mainnet did not answer {method}");
}

/// The value of `"name":` in a small JSON answer, without its quotes.
fn field<'a>(json: &'a str, name: &str) -> Option<&'a str> {
    let start = json.find(&format!("\"{name}\":"))? + name.len() + 3;
    let rest = json[start..].trim_start().trim_start_matches('"');
    Some(rest[..rest.find(['"', ',', '}'])?].trim())
}

type Entry = Option<(Rc<LedgerEntry>, Option<u32>)>;

/// What the network has answered so far, shared by every test so it is asked only once.
static ANSWERS: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

fn ask_once(method: &str, params: &str) -> String {
    let mut answers = ANSWERS.lock().unwrap_or_else(|broken| broken.into_inner());
    answers
        .get_or_insert_with(HashMap::new)
        .entry(format!("{method} {params}"))
        .or_insert_with(|| ask(method, params))
        .clone()
}

#[derive(Default)]
struct Mainnet {
    seen: RefCell<HashMap<Vec<u8>, Entry>>,
}

impl Mainnet {
    /// Adds a wallet that exists only in this copy.
    fn add(&self, key: LedgerKey, data: LedgerEntryData) {
        let entry = LedgerEntry {
            last_modified_ledger_seq: 1,
            data,
            ext: LedgerEntryExt::V0,
        };
        self.seen.borrow_mut().insert(
            key.to_xdr(Limits::none()).unwrap(),
            Some((Rc::new(entry), None)),
        );
    }
}

impl SnapshotSource for Mainnet {
    fn get(&self, key: &Rc<LedgerKey>) -> Result<Entry, HostError> {
        let id = key.to_xdr(Limits::none()).unwrap();
        if let Some(known) = self.seen.borrow().get(&id) {
            return Ok(known.clone());
        }
        let wanted = key.to_xdr_base64(Limits::none()).unwrap();
        let answer = ask_once("getLedgerEntries", &format!(r#"{{"keys":["{wanted}"]}}"#));
        let entry = field(&answer, "xdr").map(|xdr| {
            let data = LedgerEntryData::from_xdr_base64(xdr, Limits::none()).unwrap();
            let until = field(&answer, "liveUntilLedgerSeq").and_then(|n| n.parse().ok());
            let entry = LedgerEntry {
                last_modified_ledger_seq: 1,
                data,
                ext: LedgerEntryExt::V0,
            };
            (Rc::new(entry), until)
        });
        self.seen.borrow_mut().insert(id, entry.clone());
        Ok(entry)
    }
}

// ---- One deployment, with four people ----

struct Copy {
    env: Env,
    source: Rc<Mainnet>,
    cards: LiveCardsClient<'static>,
    token: TokenClient<'static>,
    dollar: TokenClient<'static>,
    pool: RealPool<'static>,
    ada: Address,
    supplier: Address,
    referee: Address,
}

fn copy(live: &Live) -> Copy {
    let ledger = ask_once("getLatestLedger", "null");
    let source = Rc::new(Mainnet::default());
    let mut env = Env::from_ledger_snapshot(SnapshotSourceInput {
        source: source.clone(),
        ledger_info: Some(LedgerInfo {
            protocol_version: field(&ledger, "protocolVersion").unwrap().parse().unwrap(),
            sequence_number: field(&ledger, "sequence").unwrap().parse().unwrap(),
            timestamp: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_secs(),
            // SHA-256 of "Public Global Stellar Network ; September 2015".
            network_id: hex("7ac33997544e3175d266bd022439b22cdb16508c01163f26e5cb2a3e1045a979"),
            base_reserve: 5_000_000,
            min_temp_entry_ttl: 17_280,
            min_persistent_entry_ttl: 2_073_600,
            max_entry_ttl: 3_110_400,
        }),
        snapshot: None,
    });
    env.set_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    env.mock_all_auths();
    let at = |id: &str| Address::from_str(&env, id);
    let (token, dollar, pool) = (at(live.token), at(USDC), at(live.pool));
    let cards = env.register(
        LIVE,
        LiveCardsArgs::__constructor(
            &token,
            &dollar,
            &pool,
            &DAY,
            &14,
            &3,
            &(1_000 * ONE),
            &(10_000 * ONE),
        ),
    );
    let [ada, supplier, referee] = core::array::from_fn(|_| Address::generate(&env));
    // The real issuers' contracts, in a copy where we may sign for them.
    let mint = |asset: &Address, to: &Address, amount: i128| {
        StellarAssetClient::new(&env, asset).mint(to, &amount);
    };
    mint(&token, &ada, 50_000 * ONE);
    mint(&dollar, &ada, 5_000 * ONE);
    Copy {
        cards: LiveCardsClient::new(&env, &cards),
        token: TokenClient::new(&env, &token),
        dollar: TokenClient::new(&env, &dollar),
        pool: RealPool::new(&env, &pool),
        ada,
        supplier,
        referee,
        source,
        env,
    }
}

fn hex(text: &str) -> [u8; 32] {
    core::array::from_fn(|i| u8::from_str_radix(&text[i * 2..i * 2 + 2], 16).unwrap())
}

impl Copy {
    /// What one token brings in today, with nine decimals, less the cushion.
    fn floor(&self, live: &Live) -> i128 {
        let needed = self.cards.quote(&(500 * ONE)).expect("the pool answers");
        500 * ONE * 1_000_000_000 / needed * (10_000 - live.cushion) / 10_000
    }

    fn signed(&self, live: &Live, dollars: i128, invoice: u8) -> u64 {
        let floor = self.floor(live);
        let terms = Terms {
            supplier: self.supplier.clone(),
            referee: self.referee.clone(),
            amount: dollars,
            due: self.env.ledger().timestamp() + 30 * DAY,
            invoice: BytesN::from_array(&self.env, &[invoice; 32]),
            extension: Extension {
                times: 0,
                days: 0,
                fee: 0,
            },
            floor,
        };
        let locked = dollars * 1_000_000_000 / floor + 1;
        let id = self.cards.create(&self.ada, &terms, &locked);
        self.cards.sign(&id);
        id
    }

    fn wait(&self, days: u64) {
        self.env.ledger().with_mut(|l| {
            l.timestamp += days * DAY;
            l.sequence_number += days as u32 * 17_280;
        });
    }

    fn card(&self, id: u64) -> Card {
        self.cards.card(&id)
    }
}

fn dollars(units: i128) -> String {
    format!("{}.{:07}", units / ONE, units % ONE)
}

// ---- The checks, on each token ----

#[test]
#[ignore = "reads mainnet"]
fn paying_in_time_gives_every_real_token_back() {
    for live in &TOKENS {
        let c = copy(live);
        let before = c.token.balance(&c.ada);
        let id = c.signed(live, 500 * ONE, 1);
        println!(
            "{}: locked {} behind $500",
            live.name,
            dollars(c.card(id).shares)
        );
        c.cards.pay(&id, &c.ada, &(500 * ONE));
        assert_eq!(c.card(id).state, State::Paid);
        assert_eq!(c.token.balance(&c.ada), before);
        assert_eq!(c.dollar.balance(&c.supplier), 500 * ONE);
    }
}

#[test]
#[ignore = "reads mainnet"]
fn an_unpaid_card_turns_into_real_usdc_on_the_real_pool() {
    for live in &TOKENS {
        for (n, size) in [1, 37, 500, 1_000].into_iter().enumerate() {
            let c = copy(live);
            let before = c.token.balance(&c.ada);
            let id = c.signed(live, size * ONE, n as u8);
            c.wait(30);
            c.cards.cash_out(&id);
            let used = c.env.cost_estimate().resources();
            let got = c.dollar.balance(&c.supplier);
            let sold = before - c.token.balance(&c.ada);
            println!(
                "{}: a ${size} card paid ${} for {} tokens ({} instructions)",
                live.name,
                dollars(got),
                dollars(sold),
                used.instructions
            );
            assert_eq!(c.card(id).state, State::Paid);
            assert!(got >= size * ONE && got < size * ONE + ONE / 1_000);
            assert_eq!(c.token.balance(&c.cards.address), 0);
            assert_eq!(c.dollar.balance(&c.cards.address), 0);
        }
    }
}

#[test]
#[ignore = "reads mainnet"]
fn a_dumped_price_sells_nothing_and_the_tokens_can_be_taken_later() {
    for live in &TOKENS {
        let c = copy(live);
        let id = c.signed(live, 500 * ONE, 1);
        c.wait(30);
        // Someone dumps half as many tokens as the real pool holds.
        let whale = Address::generate(&c.env);
        let place = c.cards.config().token_place;
        let dump = c.pool.get_reserves().get(place).unwrap() / 2;
        StellarAssetClient::new(&c.env, &c.token.address).mint(&whale, &(dump as i128));
        c.pool.swap(&whale, &place, &(1 - place), &dump, &0);
        let refused = c.cards.try_cash_out(&id).err().unwrap().unwrap();
        assert_eq!(refused, Error::CannotSell.into());
        c.wait(3);
        c.cards.take_tokens(&id);
        assert_eq!(c.card(id).state, State::Paid);
        assert!(c.token.balance(&c.supplier) > 0);
        println!(
            "{}: after a crash the holder took {} tokens",
            live.name,
            dollars(c.token.balance(&c.supplier))
        );
    }
}

#[test]
#[ignore = "reads mainnet"]
fn when_the_real_issuer_freezes_the_contract_the_card_waits() {
    for live in &TOKENS {
        let c = copy(live);
        let id = c.signed(live, 500 * ONE, 1);
        c.wait(30);
        let issuer = StellarAssetClient::new(&c.env, &c.token.address);
        issuer.set_authorized(&c.cards.address, &false);
        assert!(c.cards.try_cash_out(&id).is_err());
        issuer.set_authorized(&c.cards.address, &true);
        c.cards.cash_out(&id);
        assert_eq!(c.card(id).state, State::Paid);
    }
}

#[test]
#[ignore = "reads mainnet"]
fn ordinary_wallets_work_once_they_have_a_usdc_trustline() {
    let live = &TOKENS[0];
    let c = copy(live);
    let id = c.signed(live, 1, 9); // Wakes everything up before the wallets are added.
    c.cards.pay(&id, &c.ada, &1);

    let with = wallet(&c, 1, true);
    let without = wallet(&c, 2, false);
    let mut terms = Terms {
        supplier: without,
        referee: c.referee.clone(),
        amount: 500 * ONE,
        due: c.env.ledger().timestamp() + 30 * DAY,
        invoice: BytesN::from_array(&c.env, &[3; 32]),
        extension: Extension {
            times: 0,
            days: 0,
            fee: 0,
        },
        floor: c.floor(live),
    };
    let locked = 500 * ONE * 1_000_000_000 / terms.floor + 1;
    let id = c.cards.create(&c.ada, &terms, &locked);
    let refused = c.cards.try_sign(&id).err().unwrap().unwrap();
    assert_eq!(refused, Error::CannotReceive.into());
    c.cards.withdraw(&id);

    terms.supplier = with.clone();
    let id = c.cards.create(&c.ada, &terms, &locked);
    c.cards.sign(&id);
    c.wait(30);
    c.cards.cash_out(&id);
    assert!(c.dollar.balance(&with) >= 500 * ONE);
}

/// A classic account that exists only in this copy, with or without a USDC trustline.
fn wallet(c: &Copy, seed: u8, trusts_usdc: bool) -> Address {
    let who = AccountId(PublicKey::PublicKeyTypeEd25519(Uint256([seed; 32])));
    c.source.add(
        LedgerKey::Account(soroban_sdk::xdr::LedgerKeyAccount {
            account_id: who.clone(),
        }),
        LedgerEntryData::Account(AccountEntry {
            account_id: who.clone(),
            balance: 100 * 10_000_000,
            seq_num: SequenceNumber(1),
            num_sub_entries: 1,
            inflation_dest: None,
            flags: 0,
            home_domain: String32::default(),
            thresholds: Thresholds([1, 0, 0, 0]),
            signers: Default::default(),
            ext: AccountEntryExt::V0,
        }),
    );
    let circle = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    let issuer: AccountId = circle.parse().unwrap();
    let asset = TrustLineAsset::CreditAlphanum4(AlphaNum4 {
        asset_code: AssetCode4(*b"USDC"),
        issuer,
    });
    if trusts_usdc {
        c.source.add(
            LedgerKey::Trustline(soroban_sdk::xdr::LedgerKeyTrustLine {
                account_id: who.clone(),
                asset: asset.clone(),
            }),
            LedgerEntryData::Trustline(TrustLineEntry {
                account_id: who.clone(),
                asset,
                balance: 0,
                limit: i64::MAX,
                flags: 1,
                ext: TrustLineEntryExt::V0,
            }),
        );
    }
    Address::from_str(&c.env, &who.to_string())
}

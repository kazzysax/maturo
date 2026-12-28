# Maturo

**Get the goods or the work now, keep your savings, and pay by the date you both signed.**

Maturo is a contract card on Stellar. The person who owes locks tokenized savings behind one signed deal. They pay in dollars by the end date and every token comes back, with the interest it earned. If the date passes unpaid, the key to the tokens goes to the person they owe.

On testnet, one command plays six cards to six different endings: **42 transactions, 15 checks, all passed**, with a link for each one.

Built for Stellar Hacks: Full Orbit · Team @kazzysax · License MIT · Live on testnet with test money. The mainnet version is written, not deployed

[![CI](https://github.com/kazzysax/maturo/actions/workflows/ci.yml/badge.svg)](https://github.com/kazzysax/maturo/actions/workflows/ci.yml)

**Judges, start here:** [check it yourself](#verify-it-yourself) · [your criteria, with proof](#how-it-meets-the-criteria) · [a full run on testnet](#a-full-run-on-testnet) · [what is real and what is not](#what-is-real-and-what-is-not-yet)

![The front page: get the goods now, keep your savings, pay by the date you both signed](docs/screenshots/front-page.png)

| Both sides signed | The date passed unpaid | Paid in full |
|---|---|---|
| ![A signed card, with the tokens behind it](docs/screenshots/card.png) | ![The supplier holds the key](docs/screenshots/key.png) | ![A paid card, with its tokens back](docs/screenshots/paid.png) |
| The supplier sees the tokens are there, then delivers. | The supplier uses the key, or sells the card. | Every token goes back, with its interest. |

## Contents

[The problem](#the-problem) · [What happens to a card](#what-happens-to-a-card) · [How it works](#how-it-works) · [Verify it yourself](#verify-it-yourself) · [Live on testnet](#live-on-testnet) · [A full run on testnet](#a-full-run-on-testnet) · [Why it needs Stellar](#why-it-needs-stellar) · [Architecture](#architecture) · [Who holds which key](#who-holds-which-key) · [What the contract refuses](#what-the-contract-refuses) · [Tech stack](#tech-stack) · [Criteria](#how-it-meets-the-criteria) · [What is real](#what-is-real-and-what-is-not-yet) · [Run it](#run-it) · [Repository map](#repository-map) · [Known limits](#known-limits) · [Credits](#earlier-work-and-credits)

## The problem

Ada runs a pharmacy. She needs $500 of medicine today. Her money is in a tokenized fund that earns interest, and she has no dollars. Her supplier doesn't know her, so a promise to pay later isn't enough.

She could sell the savings and lose the interest, or borrow against them and pay for the loan. With a card she does neither. The savings stay hers and go on earning, and they stand behind this one bill.

| Who it is for | What the card does for them |
|---|---|
| A shop buying stock | Gets the goods now, and pays from its own sales |
| A client hiring a freelancer | Shows the money is there before the work starts, and keeps it earning until the work is due |
| A crypto team paying a builder | Pays in dollars on the agreed date without selling its tokens first |
| The person who gets paid | Can see the guarantee on the network, and doesn't need to trust the payer |

Real-world assets on Stellar [passed $6 billion on December 17, 2026](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review), up from $869 million when the year began. A card lets savings like these back a bill while they go on earning.

## What happens to a card

Each row is a story that `npm run demo` plays from start to finish. The run stops if a number is wrong.

| What happens | The supplier | Ada, who owes $500 |
|---|---|---|
| She pays in time, in two parts | Gets $500 | Gets every token back, with its interest |
| She needs more time | Signs 10 more days, then gets $500 | Gets every token back |
| She doesn't pay | Uses the key and gets $500 | Gets the rest back |
| She doesn't pay, and the supplier can't wait | Sells the card for $495 at once | Gets the rest back. The buyer gets $500 |
| Part of the order never came | Gets the $300 the referee decides | Gets the other tokens back |
| The fund loses 10% | Gets all there is, then the rest from her | Still owes what the tokens could not cover |

## How it works

1. **Issue.** Ada writes the card: $500, who gets it, the end date, and how much more time is allowed. She locks about $510 of fund tokens behind it in the same step.
2. **Sign.** Her supplier checks the card and the tokens, signs, and delivers.
3. **Pay.** Ada pays in dollars by the end date, at once or in parts. The last part closes the card and every token comes back.
4. **More time.** The card says from day one how long the date may move, and how often. She asks, the supplier signs, and the date moves.
5. **The key.** If the end date passes unpaid, the key goes to the supplier. They cash out what is owed, or sell the card. The rest goes back to Ada.

```mermaid
stateDiagram-v2
    [*] --> Issued: Ada locks tokens
    Issued --> Signed: supplier signs
    Issued --> Cancelled: Ada takes it back
    Signed --> Signed: part paid, or more time
    Signed --> Paid: paid in dollars
    Signed --> Stopped: something is wrong
    Stopped --> Split: they agree, or the referee decides
    Signed --> KeyOut: end date passes unpaid
    KeyOut --> Paid: paid late, or cashed out
    KeyOut --> KeyOut: the card is sold
    KeyOut --> Short: the fund lost more than 2%
    Short --> Paid: Ada pays the rest
```

**What the key opens**

- It does nothing before the end date, for anyone.
- It opens only what is still owed.
- It pays dollars and never tokens, because real fund tokens can only be held by approved wallets.

## Verify it yourself

Nothing here asks you to trust us. No row needs a wallet, a key or a sign-up.

| Do this | What it proves | Needs |
|---|---|---|
| Open [this payment](https://stellar.expert/explorer/testnet/tx/4c2508321f6d75be04b8f0cf8d2a1fd3e5d84e424dcf767e33e98cc40c80b8ba) on a public explorer | Ada's last $300 and all her tokens move in one transaction | A browser |
| `npm install && npm run verify` | The code on testnet is, byte for byte, the code in [contracts/wasm](contracts/wasm), and each deployment transaction succeeded. Testnet's server forgets old transactions after about a week, and the code check still stands | Node 22.18 |
| `npm run demo` | Puts fresh copies of the contracts on testnet and plays all six stories. It checks the balances and four refusals, and prints a link for each transaction | Node 22.18, about five minutes |
| `npm run dev` | You press the buttons yourself, as the payer, the supplier, a buyer and the referee | Node 22.18 |
| `npm test` | Every contract test, one for each rule. One plays 80 random games and checks that no money is lost or made | Rust |
| `npm run contracts`, then `git diff --stat contracts/wasm` | The files in `contracts/wasm` come from the source you are reading. No difference means the same bytes | Linux, Rust 1.100.1, Stellar CLI 30.1.0 |

To check the code on the network without any of our scripts, fetch it and compare:

```bash
stellar contract fetch --network testnet --id CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB --out-file onchain.wasm
sha256sum onchain.wasm
# 8141ba67e66effa6ca99f7dc027d06471253e5f25f82fa5abcd4d2d5094b0bb1
```

The [CI run](https://github.com/kazzysax/maturo/actions/workflows/ci.yml) on every push to `main` checks the format, runs the linter with warnings as errors, runs every contract test, and builds the web page. The [testnet run](evidence/testnet-demo.json) was made and [saved](https://github.com/kazzysax/maturo/commit/5be5d4b) by a [workflow](.github/workflows/testnet.yml), not typed by hand.

## Live on testnet

| Contract | Address | Code (sha256) |
|---|---|---|
| Card contract | [`CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB`](https://stellar.expert/explorer/testnet/contract/CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB) | `8141ba67e66effa6…` |
| Stand-in fund | [`CAD5SZ4PQ6QO36IOKB7TM6RXQXU44JVZWNIZZRXLH7PD2RED3JTMNMQO`](https://stellar.expert/explorer/testnet/contract/CAD5SZ4PQ6QO36IOKB7TM6RXQXU44JVZWNIZZRXLH7PD2RED3JTMNMQO) | `38b8da333ebbdcd4…` |
| Test dollar | [`CBNMPFFJD52B2PCSSFB7VG6Y2S6ALM4O5A5E2OOTHUFHACUIZWVVZFL7`](https://stellar.expert/explorer/testnet/contract/CBNMPFFJD52B2PCSSFB7VG6Y2S6ALM4O5A5E2OOTHUFHACUIZWVVZFL7) | Stellar's own asset contract |

Deployed on December 26, 2026. The full hashes are in [contracts/wasm/SHA256SUMS](contracts/wasm/SHA256SUMS), and each deployment transaction is in [deployments/testnet.json](deployments/testnet.json). Nothing is on Stellar mainnet. There is no hosted page or video yet, so `npm run dev` is the way to try it.

## A full run on testnet

`npm run demo` made these on December 26, 2026, with its own fresh copy of the contracts. The other transactions of the run are in [evidence/testnet-demo.json](evidence/testnet-demo.json).

| Story | Step by step |
|---|---|
| Paid in time | Issued [`b9cb60ea`](https://stellar.expert/explorer/testnet/tx/b9cb60ea0f0d70bb6ce2bdbe859b1bf50f783a09246ac8c43f8a8aeb0cc6351a) → signed [`8a6e117b`](https://stellar.expert/explorer/testnet/tx/8a6e117b809c5f42d147195b4c7e697a7009538db7a221a4d2fc97f163b0fb03) → delivery confirmed [`a44e150e`](https://stellar.expert/explorer/testnet/tx/a44e150ef02fa29561b2ed3bc24d533920b2e7288a6ab6e4883a3063f2772dca) → $200 paid [`b4c744fb`](https://stellar.expert/explorer/testnet/tx/b4c744fb5c1b14bb60c1e4800fb3266ea0b014a8af9870e31fdefce83a0c89e0) → $300 paid, tokens unlocked [`4c250832`](https://stellar.expert/explorer/testnet/tx/4c2508321f6d75be04b8f0cf8d2a1fd3e5d84e424dcf767e33e98cc40c80b8ba) |
| More time | Ada asks for 10 days [`61cd0153`](https://stellar.expert/explorer/testnet/tx/61cd0153f3d340acebdffd0f19aee03b03aad36fca8f95ebcdc413a9b2c9db11) → the supplier signs [`8d33e2e4`](https://stellar.expert/explorer/testnet/tx/8d33e2e41abf8683b585f174c6ab3efa625e9bef66beebb7f0bc1490898031f8) → $500 paid [`a37789ee`](https://stellar.expert/explorer/testnet/tx/a37789eeb9fd020b37817de1878cbdcb176ddb88ccabc7c801f355518d380330) |
| Not paid | The supplier uses the key [`b4ce989b`](https://stellar.expert/explorer/testnet/tx/b4ce989b5dcf1b0c728ffdd2515ab29b5c0e359aa16a25bf5406f37fe7868311) → gets $500, and Ada gets the rest [`c9f97de5`](https://stellar.expert/explorer/testnet/tx/c9f97de5f59356ab96b145c6e880dc2b08e2e33ac06ce1b8c6b2f9cc3b571a85) |
| Card sold | Offered at $495 [`d7a47a07`](https://stellar.expert/explorer/testnet/tx/d7a47a07eb0af63167eeb348497ba38e0b5b39217bf8dac535980b97a49c7127) → bought [`267b6002`](https://stellar.expert/explorer/testnet/tx/267b6002d5b45ac67430b44837ed05d2901cd917c18f139d1856dd5584f16d1f) → the buyer gets $500 [`3be9bcfd`](https://stellar.expert/explorer/testnet/tx/3be9bcfd9d6c9cf29e6425cdf5a60f52ccce519416990d379e9caf28b5fad292) |
| Dispute | Ada stops the card [`1221d63e`](https://stellar.expert/explorer/testnet/tx/1221d63ed3a19093dec2a7e46e1810f02d94322257a0822c2eabb9fbd4b7dda5) → the referee decides [`be9c9818`](https://stellar.expert/explorer/testnet/tx/be9c9818ebea1826a6afea87920524a2984fdaaebe67b81deffd987151964e6f) → $300 to the supplier, the rest to Ada [`aa64edc8`](https://stellar.expert/explorer/testnet/tx/aa64edc8e3f88a627355fdc8b0bbc3274c282182170e87b7e16535950d379f73) |
| The fund drops 10% | The price falls [`46195657`](https://stellar.expert/explorer/testnet/tx/46195657c770e1dbe5fb8138b6b1840638fd578e3a5f819004ab805e4d3d0ad1) → the tokens pay all they can, $42.09 still owed [`0e01ad7d`](https://stellar.expert/explorer/testnet/tx/0e01ad7deca8497b5ccf786965932aea57f58c62804c16d2a12c29456920a233) → Ada pays it [`5d7d4536`](https://stellar.expert/explorer/testnet/tx/5d7d453644400cf24900983cf5d5027dca4842b1b8260a75f36e172872658f53) |

Testnet is wiped from time to time. If a link stops working, `npm run demo` makes a new set.

## Why it needs Stellar

A written promise with savings behind it only works if neither side can touch the savings alone. That is the contract's job. The supplier can read the lock before they deliver, and after they sign, Ada can only get her tokens back by paying, by agreeing with the supplier, or through the referee.

| What Stellar gives | What Maturo does with it | Where |
|---|---|---|
| Soroban contracts | Hold the tokens of each card, and move them only by its rules | [contracts/cards/src/lib.rs](contracts/cards/src/lib.rs) |
| `require_auth` | Each step asks for the signature of the person it belongs to | [contracts/cards/src/lib.rs](contracts/cards/src/lib.rs) |
| Stellar Asset Contract | The dollar is a normal Stellar asset that the contract is given by address, so USDC fits the same place | [contracts/cards/src/lib.rs](contracts/cards/src/lib.rs), [sdk/deploy.ts](sdk/deploy.ts) |
| Contract calls between contracts | The card asks the fund for its price, for cash and for the payout | [contracts/cards/src/fund.rs](contracts/cards/src/fund.rs) |
| Calls that may fail (`try_`) | If the fund freezes a payer, the supplier still gets paid and the change waits on the card | [contracts/cards/src/fund.rs](contracts/cards/src/fund.rs) |
| Ledger time | Nobody can move the end date alone, us included | [contracts/cards/src/lib.rs](contracts/cards/src/lib.rs) |
| Storage that is renewed on use | Each step on a card keeps it on the network for another 120 days | [contracts/cards/src/store.rs](contracts/cards/src/store.rs) |
| Contract events | Each issue, signature, new date, sale, dispute and closing leaves a public record | [contracts/cards/src/types.rs](contracts/cards/src/types.rs) |
| Dry runs before sending | The page shows why a step would be refused, in plain words, before anyone pays a fee | [sdk/chain.ts](sdk/chain.ts) |

## Architecture

Two contracts, one TypeScript kit, one web page. There is no server and no database, so there is nothing of ours to trust in between.

```mermaid
flowchart LR
    page["Web page<br/>four test wallets"] --> kit["TypeScript kit<br/>build, dry run, sign, send"]
    demo["npm run demo"] --> kit
    kit --> rpc["Stellar testnet"]
    rpc --> cards["Card contract<br/>holds the locked tokens"]
    cards -->|"price, lock, cash out"| fund["Stand-in fund"]
    cards -->|"payments and sales"| dollar["Test dollar"]
    fund -->|"pays out dollars"| dollar
```

What happens when the date passes unpaid:

```mermaid
sequenceDiagram
    participant S as Supplier
    participant C as Card contract
    participant F as Fund
    participant A as Ada
    S->>C: use the key
    C->>C: is the end date past, and is money still owed?
    C->>F: turn just enough tokens into dollars
    Note over F: payout delay, days on a real fund
    F-->>C: dollars
    C->>S: what is owed, and no more
    C->>A: every token that is left
```

`fund.rs` is the only file that talks to the fund, so a real fund needs its own version of that one file. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and the reasons in [docs/DECISIONS.md](docs/DECISIONS.md).

## Who holds which key

| Who | Can | Can never |
|---|---|---|
| The payer (Ada) | Issue a card, take it back before the supplier signs, pay, ask for more time, stop it before the delivery is confirmed | Take the tokens back alone once the supplier has signed |
| The supplier | Sign, accept more time, and after the end date use the key or sell the card | Touch the tokens before the end date, or get more than is owed |
| A buyer of the card | Pay the asking price and take the supplier's place | Pay a price they didn't see, or reopen the delivery |
| The referee named on the card | Split the money, only in a dispute | Send it to anyone but the two sides, or hold it by staying silent. After 14 days the tokens go back to the payer |
| Anyone | Pay for the payer, or carry the fund's cash over | Choose where it goes |
| The fund's company | Approve holders, set the price, and freeze a holder | Change a card, or the date on it |
| Us, who wrote it | Nothing. The card contract has no owner, no pause and no upgrade. On testnet we also run the stand-in fund | Move, freeze or change any card |

## What the contract refuses

The four marked with a star are also tried on testnet by `npm run demo`, which stops if one of them works.

| Someone tries to | The contract answers | Test |
|---|---|---|
| Use the key before the end date ★ | `BeforeEndDate` | `the_key_does_nothing_before_the_end_date` |
| Sell the card before the end date ★ | `BeforeEndDate` | `the_key_does_nothing_before_the_end_date` |
| Take the tokens back after the supplier signed ★ | `WrongState` | `without_paying_the_payer_gets_it_back_only_before_the_signature` |
| Ask for more time than the card says ★ | `NotOnCard` | `more_time_never_goes_past_what_the_card_says` |
| Lock less than the bill and its 2% cushion | `NotEnoughLocked` | `bad_cards_are_refused` |
| Put one invoice behind two live cards | `InvoiceInUse` | `one_invoice_backs_one_live_card` |
| Name the supplier as the referee | `SamePerson` | `bad_cards_are_refused` |
| Stop a card after confirming the delivery | `GoodsConfirmed` | `no_dispute_once_the_goods_are_confirmed_or_the_card_is_due` |
| Decide when there is no dispute | `WrongState` | `a_referee_has_no_say_without_a_dispute` |
| Change the price while a buyer is paying | `PriceChanged` | `a_buyer_pays_only_the_price_they_saw` |
| Act without the right signature | The network refuses it | `every_step_needs_the_right_signature` |

All of them are in [contracts/cards/src/test.rs](contracts/cards/src/test.rs).

## Tech stack

| Layer | Tool | What it does here | Where |
|---|---|---|---|
| Network | Stellar testnet | Runs the contracts and keeps every signature and payment | [sdk/networks.ts](sdk/networks.ts) |
| Contracts | Rust, `soroban-sdk` 30.1.0 | The card, with its dates, key, sale, dispute and refunds | [contracts/cards](contracts/cards) |
| Fund | Rust, `soroban-sdk` 30.1.0 | A stand-in with approved holders, a rising price, a payout delay and a freeze switch | [contracts/fund](contracts/fund) |
| Dollar | Stellar Asset Contract | The test dollar that bills are paid in | [sdk/deploy.ts](sdk/deploy.ts) |
| Contract tools | Stellar CLI 30.1.0 | Builds the contracts, and lets you fetch the code on the network to compare | [scripts/build-contracts.sh](scripts/build-contracts.sh) |
| Contract tests | `cargo test`, Clippy, rustfmt | A test for each rule, with the linter's warnings as errors | [contracts/cards/src/test.rs](contracts/cards/src/test.rs) |
| Kit | TypeScript 7, `@stellar/stellar-sdk` 17.5 | Builds, tries, signs and sends each step, and turns contract errors into plain words | [sdk](sdk) |
| Web page | React 19, Vite 8 | Shows the card, the coins behind it and only what this person can do now | [web/src](web/src) |
| Wallet | Freighter API 6 | Lets people sign with their own wallet in the mainnet version | [web/src/live/wallet.ts](web/src/live/wallet.ts) |
| Scripts | Node 22.18, which runs TypeScript as it is | Deploy, demo and verify, with no build step | [scripts](scripts) |
| Browser check | `playwright-core` 1.66 | Presses the real buttons against testnet and takes the pictures above | [scripts/browser.ts](scripts/browser.ts) |
| Checks | GitHub Actions | Tests every push to `main`, and records testnet runs into the repo | [.github/workflows](.github/workflows) |
| Pictures | Blender, from Python | The coins, the key and the lock | [art](art) |

## How it meets the criteria

| You score | What to look at |
|---|---|
| Working product | `npm run demo` plays six stories on testnet, and [this run](evidence/testnet-demo.json) made 42 transactions and passed 15 checks. `npm run dev` lets you press the buttons. `npm run verify` ties the code here to the code on the network |
| Innovation | Savings stand behind one signed deal, with no loan and no pool. The unpaid card can be sold, but only after the end date. See [how it compares](docs/COMPARISON.md) with other projects on Stellar |
| Market fit | [Who it is for](#the-problem): anyone who holds tokenized savings and has a bill to pay later. Nobody outside the team uses it yet |
| Code quality | Tests, one for each rule, no server, and one file that talks to the fund. See [why it is built this way](docs/DECISIONS.md) |

## What is real and what is not yet

This table is about the test version, which copies funds that only let approved wallets in. For tokens that move freely, such as USTRY, see [the mainnet version](docs/MAINNET.md).

| Part | Here | What mainnet needs |
|---|---|---|
| Card contract | Real, in [contracts/cards](contracts/cards) | An outside audit |
| Fund | A stand-in we wrote, in [contracts/fund](contracts/fund). It has approved holders, a rising price, a payout delay and a freeze switch, like real ones | An agreement with a real fund, and its approval of the card contract |
| Dollars | A test dollar we issue | USDC, or the stablecoin the fund pays in |
| Time | One fund day lasts 8 seconds in the demo and 10 on the web page | Real working days |
| People | Test wallets made in your browser | Business checks, done by the fund |
| Law | Not needed for test money | A lawyer's view on holding tokens as a guarantee, notice before a sale, and buying unpaid cards |

**The mainnet version**, for tokens that move freely, is in [contracts/live](contracts/live). It pays USDC, and both sides sign the lowest price the tokens may be sold at. It is tested on a copy of mainnet and played on testnet, and it is not deployed on mainnet. [docs/MAINNET.md](docs/MAINNET.md) has the limits, the costs and the steps.

## Run it

You need Node 22.18 or newer. There are no environment variables to set and no keys to make.

```bash
git clone -b mainnet https://github.com/kazzysax/maturo && cd maturo
npm install
npm run demo        # plays every story on testnet, with its own copy of the contracts
npm run dev         # opens the web page, where you can play every side of a card
npm run verify      # checks that the code on testnet is the code in this repo
npm run deploy      # puts a new shared copy on testnet
npm test            # every contract test, needs Rust
npm run live        # plays the mainnet version on testnet
```

Add `-- --local` to `demo` or `deploy` to use a Stellar network on your own computer. [AGENTS.md](AGENTS.md) says how to start one, and [docs/USING.md](docs/USING.md) goes through the web page, page by page.

![Issuing a card, signing it, holding the key and being paid, on a phone](docs/screenshots/phone.png)

## Repository map

```
contracts/
  cards/          the card contract and its tests
    src/lib.rs    every step of a card
    src/fund.rs   the only file that talks to the fund
    src/store.rs  what is saved, and for how long
    src/types.rs  the card, its states, errors and events
  fund/           the stand-in fund, for test networks only
  live/           the card contract for mainnet, paid in USDC. Not deployed yet
  pool/           a stand-in exchange, for tests only
  wasm/           the built contracts and their hashes
sdk/              TypeScript that both the demo and the web page use
scripts/          deploy, demo, verify, build, browser
web/              the web page
deployments/      the addresses on testnet, with each transaction
evidence/         what each run did, with every transaction
docs/             how it is built, and why
art/              the 3D pictures, made in Blender from code
.github/          the checks that run on `main`, and the testnet runs
```

| Read | For |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Who may call what, and the rules that always hold |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Why it is built this way |
| [docs/COMPARISON.md](docs/COMPARISON.md) | How it differs from other projects |
| [docs/USING.md](docs/USING.md) | The web page, page by page |
| [docs/MAINNET.md](docs/MAINNET.md) | The mainnet version: limits, costs and steps |
| [SECURITY.md](SECURITY.md) | How to report a problem |

## Known limits

- A supplier who cashes out waits for the fund, which is one to three working days in real life. The card says so before anyone signs.
- If the fund loses more than the 2% cushion, the supplier gets everything there is, and the payer still owes the rest.
- On a real fund, its company can freeze or take back tokens. The contract waits when that happens and cannot prevent it.
- The contract can't see a delivery. If the payer says something is wrong, both sides must agree or the referee must decide.
- The code has not been audited. Don't put real money in it.

## Earlier work and credits

The contracts, the kit, the page and the pictures were made for this hackathon. Built with [Soroban](https://developers.stellar.org) and the Stellar JavaScript SDK. The type is Schibsted Grotesk.

## License

MIT. See [LICENSE](LICENSE).

# Maturo

**A contract card on Stellar: get the goods or the work now, keep your savings, and pay by the date you both signed.**

The person who owes locks tokenized savings behind one signed deal. They pay in dollars by the end date and every token comes back, with the interest it earned. If the date passes unpaid, the key to the tokens goes to the person they owe, who can cash out what is owed or sell the card.

It is for anyone who will have stablecoins later: a shop buying stock, a client hiring a freelancer, a team paying a builder.

Built for Stellar Hacks: Full Orbit · Team @kazzysax · License MIT · Runs on testnet, with test money only

[![CI](https://github.com/kazzysax/maturo/actions/workflows/ci.yml/badge.svg)](https://github.com/kazzysax/maturo/actions/workflows/ci.yml)

| | |
|---|---|
| Live app | https://maturo-nine.vercel.app (testnet) |
| Mainnet version | [`mainnet` branch](https://github.com/kazzysax/maturo/tree/mainnet), built and not deployed |
| Docs | [Architecture](docs/ARCHITECTURE.md) · [Page by page](docs/USING.md) · [Judging](docs/JUDGING.md) |

**Start here:** open the [live app](https://maturo-nine.vercel.app), press **Try without a wallet**, and play every side of one card. No install and no sign-up. Or open [one real payment](https://stellar.expert/explorer/testnet/tx/4c2508321f6d75be04b8f0cf8d2a1fd3e5d84e424dcf767e33e98cc40c80b8ba), where Ada's last $300 and all her tokens move in one transaction.

![The front page: get the goods now, keep your savings, pay by the date you both signed](docs/screenshots/front-page.png)
*The front page: connect Freighter, or try it without a wallet.*

> Your savings stand behind your word. They are not sold to pay the bill, and nothing is sold before the date you signed.

> **What it means for a pharmacy:** Ada needs $500 of medicine today. She has no stablecoins to pay with, and she won't sell tokens that are still earning. She locks about $510 of fund tokens behind a card, her supplier signs and hands over the medicine, and she pays by the date. Every token comes back.

## What only Maturo does

- **One signed deal, with no loan and no pool.** The savings the payer already holds are the guarantee ([the contract](contracts/cards/src/lib.rs), checked December 31, 2026).
- **Nothing is sold before the end date, even if the price dips** ([`the_key_does_nothing_before_the_end_date`](contracts/cards/src/test.rs), passed in [CI on December 28, 2026](https://github.com/kazzysax/maturo/actions/workflows/ci.yml)).
- **An unpaid card can be sold.** A buyer paid $495 for a $500 card on the live app and then collected $500 ([`aa6a501d`](https://stellar.expert/explorer/testnet/tx/aa6a501d424c6e7dccd67c98a6234be31bbf712ea66a81a956bc9c2ee2795cf9), December 31, 2026).
- **Nobody has an admin key.** The card contract has no owner, no pause and no upgrade ([`CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB`](https://stellar.expert/explorer/testnet/contract/CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB)).

## Check it yourself

On the [live app](https://maturo-nine.vercel.app), with no wallet. One day lasts 10 seconds, so a 7 day card ends in just over a minute.

1. Press **Try without a wallet**, then **Make the test wallets**.
2. As Ada, issue a card with a **7 days** end date.
3. Switch to **Udi Medical Supply** and press **Sign the card**.
4. Wait until the card says the date passed unpaid.
5. Still as Udi, under **Use the key**, find **Or sell the card for** and press **Offer it**.
6. Switch to **Chidi** and press **Buy the card for $495.00**, then **Use the key**.

Every step leaves a **Proof** link to the transaction on testnet.

![A signed card, with the tokens behind it](docs/screenshots/card.png)
*Both sides signed: the supplier can see the tokens are there.*

![The date passed unpaid: the supplier can use the key, or type a price and offer the card](docs/screenshots/key.png)
*The date passed unpaid. This is where a card is sold: **Or sell the card for**, on the supplier's side.*

![A paid card, with its tokens back](docs/screenshots/paid.png)
*Paid in full: every token is back with the payer.*

**With your own wallet:** on a computer, install [Freighter](https://www.freighter.app), switch it to Testnet, press **Connect wallet**, then **Get test tokens** (first-time setup takes about a minute). Draft a card with your supplier's address, send them the link, and pay when you're ready.

### Selling a card to someone else

A card can be sold only after its end date has passed unpaid. The holder names a price, up to what is still owed. A buyer pays it, the dollars go straight to the seller, and the buyer takes the seller's place: the key, and the money still owed.

**There is no marketplace.** Cards for sale are not listed anywhere. With your own wallet, the seller sends the buyer the link to the card's page, and the buyer sees the **Buy** button there.

## Results

On testnet, `npm run demo` plays six cards to six endings and stops if a number is wrong. The run of December 26, 2026 made **42 transactions and passed 15 checks** ([full record](evidence/testnet-demo.json)).

| What happens | The supplier | Ada, who owes $500 | Testnet transactions, in order |
|---|---|---|---|
| She pays in time, in two parts | Gets $500 | Gets every token back, with its interest | [`b9cb60ea`](https://stellar.expert/explorer/testnet/tx/b9cb60ea0f0d70bb6ce2bdbe859b1bf50f783a09246ac8c43f8a8aeb0cc6351a) → [`8a6e117b`](https://stellar.expert/explorer/testnet/tx/8a6e117b809c5f42d147195b4c7e697a7009538db7a221a4d2fc97f163b0fb03) → [`a44e150e`](https://stellar.expert/explorer/testnet/tx/a44e150ef02fa29561b2ed3bc24d533920b2e7288a6ab6e4883a3063f2772dca) → [`b4c744fb`](https://stellar.expert/explorer/testnet/tx/b4c744fb5c1b14bb60c1e4800fb3266ea0b014a8af9870e31fdefce83a0c89e0) → [`4c250832`](https://stellar.expert/explorer/testnet/tx/4c2508321f6d75be04b8f0cf8d2a1fd3e5d84e424dcf767e33e98cc40c80b8ba) |
| She needs more time | Signs 10 more days, then gets $500 | Gets every token back | [`61cd0153`](https://stellar.expert/explorer/testnet/tx/61cd0153f3d340acebdffd0f19aee03b03aad36fca8f95ebcdc413a9b2c9db11) → [`8d33e2e4`](https://stellar.expert/explorer/testnet/tx/8d33e2e41abf8683b585f174c6ab3efa625e9bef66beebb7f0bc1490898031f8) → [`a37789ee`](https://stellar.expert/explorer/testnet/tx/a37789eeb9fd020b37817de1878cbdcb176ddb88ccabc7c801f355518d380330) |
| She doesn't pay | Uses the key and gets $500 | Gets the rest back | [`b4ce989b`](https://stellar.expert/explorer/testnet/tx/b4ce989b5dcf1b0c728ffdd2515ab29b5c0e359aa16a25bf5406f37fe7868311) → [`c9f97de5`](https://stellar.expert/explorer/testnet/tx/c9f97de5f59356ab96b145c6e880dc2b08e2e33ac06ce1b8c6b2f9cc3b571a85) |
| She doesn't pay, and the supplier can't wait | Sells the card to a buyer for $495 | Gets the rest back. The buyer gets $500 | [`d7a47a07`](https://stellar.expert/explorer/testnet/tx/d7a47a07eb0af63167eeb348497ba38e0b5b39217bf8dac535980b97a49c7127) → [`267b6002`](https://stellar.expert/explorer/testnet/tx/267b6002d5b45ac67430b44837ed05d2901cd917c18f139d1856dd5584f16d1f) → [`3be9bcfd`](https://stellar.expert/explorer/testnet/tx/3be9bcfd9d6c9cf29e6425cdf5a60f52ccce519416990d379e9caf28b5fad292) |
| Part of the order never came | Gets the $300 the referee decides | Gets the other tokens back | [`1221d63e`](https://stellar.expert/explorer/testnet/tx/1221d63ed3a19093dec2a7e46e1810f02d94322257a0822c2eabb9fbd4b7dda5) → [`be9c9818`](https://stellar.expert/explorer/testnet/tx/be9c9818ebea1826a6afea87920524a2984fdaaebe67b81deffd987151964e6f) → [`aa64edc8`](https://stellar.expert/explorer/testnet/tx/aa64edc8e3f88a627355fdc8b0bbc3274c282182170e87b7e16535950d379f73) |
| The fund loses 10% | Gets all there is, then the rest from her | Still owes what the tokens could not cover | [`46195657`](https://stellar.expert/explorer/testnet/tx/46195657c770e1dbe5fb8138b6b1840638fd578e3a5f819004ab805e4d3d0ad1) → [`0e01ad7d`](https://stellar.expert/explorer/testnet/tx/0e01ad7deca8497b5ccf786965932aea57f58c62804c16d2a12c29456920a233) → [`5d7d4536`](https://stellar.expert/explorer/testnet/tx/5d7d453644400cf24900983cf5d5027dca4842b1b8260a75f36e172872658f53) |

The demo deploys its own fresh copy of the contracts. Testnet is wiped from time to time; if a link stops working, `npm run demo` makes a new set.

## The problem

Ada runs a pharmacy. She needs $500 of medicine today. Her money is in a tokenized fund that earns interest, and she has no dollars. Her regular supplier knows her, but a promise to pay later is still only a promise.

She could sell the savings and lose the interest, or borrow against them and pay for the loan. With a card she does neither. The savings stay hers and go on earning, and they stand behind this one bill.

| Who it is for | What the card does for them |
|---|---|
| A shop buying from its usual supplier | Gets the goods now, and pays from its own sales |
| A client hiring a freelancer | Shows the money is there before the work starts, and keeps it earning until the work is due |
| A crypto team paying a builder | Pays in dollars on the agreed date without selling its tokens first |
| The person who gets paid | Can see the guarantee on the network, and doesn't need to trust the payer |

Real-world assets on Stellar [passed $6 billion on December 17, 2026](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review), up from $869 million when the year began. A card lets savings like these back a bill while they go on earning.

## How it works

1. **Issue.** Ada writes the card: $500, who gets it, the end date, and how much more time is allowed. She locks about $510 of fund tokens behind it in the same step.
2. **Sign.** Her supplier checks the card and the tokens, signs, and hands over the goods.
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

## Tech stack and how it connects

| Layer | Tool | What it does here | Where |
|---|---|---|---|
| Network | Stellar testnet | Runs the contracts and keeps every signature and payment | [sdk/networks.ts](sdk/networks.ts) |
| Contracts | Rust, `soroban-sdk` 30.1.0 | The card, with its dates, key, sale, dispute and refunds | [contracts/cards](contracts/cards) |
| Fund | Rust, `soroban-sdk` 30.1.0 | A stand-in with approved holders, a rising price, a payout delay and a freeze switch | [contracts/fund](contracts/fund) |
| Dollar | Stellar Asset Contract | The test dollar that bills are paid in | [sdk/deploy.ts](sdk/deploy.ts) |
| Contract tools | Stellar CLI 30.1.0 | Builds the contracts, and lets you fetch the code on the network to compare | [scripts/build-contracts.sh](scripts/build-contracts.sh) |
| Contract tests | `cargo test`, Clippy, rustfmt | 42 tests for the card and 6 for the fund, with the linter's warnings as errors | [contracts/cards/src/test.rs](contracts/cards/src/test.rs) |
| Kit | TypeScript 7, `@stellar/stellar-sdk` 17.5 | Builds, tries, signs and sends each step, and turns contract errors into plain words | [sdk](sdk) |
| Web page | React 19, Vite 8 | Shows the card, the coins behind it and only what this person can do now | [web/src](web/src) |
| Wallet | Freighter API 6 | Lets people sign with their own wallet | [web/src/live/wallet.ts](web/src/live/wallet.ts) |
| Scripts | Node 22.18, which runs TypeScript as it is | Deploy, demo and verify, with no build step | [scripts](scripts) |
| Browser check | `playwright-core` 1.66 | Presses the real buttons against testnet and takes the pictures above | [scripts/browser.ts](scripts/browser.ts) |
| Checks | GitHub Actions | Tests every push to `main`, and records testnet runs into the repo | [.github/workflows](.github/workflows) |
| Pictures | Blender, from Python | The coins, the key and the lock | [art](art) |

The web page and `npm run demo` call the same TypeScript kit. The kit builds each step, tries it without sending, has Freighter or a test key sign it, and sends it to Stellar testnet. The card contract holds the locked tokens and asks the fund for the price and the cash. Dollars move as a Stellar asset.

Two contracts, one TypeScript kit, one web page. There is no server and no database, so there is nothing of ours to trust in between.

```mermaid
flowchart LR
    page["Web page<br/>Freighter, or four test wallets"] --> kit["TypeScript kit<br/>build, dry run, sign, send"]
    demo["npm run demo"] --> kit
    kit --> rpc["Stellar testnet"]
    rpc --> cards["Card contract<br/>holds the locked tokens"]
    cards -->|"price, lock, cash out"| fund["Stand-in fund"]
    cards -->|"payments and sales"| dollar["Test dollar"]
    fund -->|"pays out dollars"| dollar
```

`fund.rs` is the only file that talks to the fund, so a real fund needs its own version of that one file. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and the reasons in [docs/DECISIONS.md](docs/DECISIONS.md).

One card, from issue to sale:

```mermaid
sequenceDiagram
    participant A as Ada (payer)
    participant S as Udi (supplier)
    participant B as Chidi (buyer)
    participant C as Card contract
    participant F as Fund
    A->>C: issue the card
    C->>F: move about $510 of her tokens into the contract
    S->>C: sign, then hand over the goods
    Note over A,C: the end date passes unpaid
    S->>C: offer the card for $495
    B->>C: buy
    C->>S: $495 of Chidi's dollars
    B->>C: use the key
    C->>F: redeem just enough tokens
    F-->>C: dollars, after the payout delay
    C->>B: $500
    C->>A: the tokens that are left
```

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

## Verifiability

Nothing here asks you to trust us. No row needs a wallet, a key or a sign-up.

| Claim | How to check it | Proof | Read on |
|---|---|---|---|
| Six endings work on testnet | `npm run demo` | [42 transactions, 15 checks](evidence/testnet-demo.json) | Dec 26, 2026 |
| A card can be sold on the live app | Open the four transactions | offer [`2aa2bd04`](https://stellar.expert/explorer/testnet/tx/2aa2bd04c91870f5fcf332d10d6f36d9c53d2e11bb220cc36f68e09f5b940612) → buy [`aa6a501d`](https://stellar.expert/explorer/testnet/tx/aa6a501d424c6e7dccd67c98a6234be31bbf712ea66a81a956bc9c2ee2795cf9) → key [`2f2ef81f`](https://stellar.expert/explorer/testnet/tx/2f2ef81f884254e3d37267027dedd0e7a9fecf992405e83c6db7d4c0f51c4675) → payout [`983b9457`](https://stellar.expert/explorer/testnet/tx/983b9457627724be741aaefb05e155390fb2fdc8cb6d7d6afd0956d4b7000e48) | Dec 31, 2026 |
| The live card contract runs this code | Open the contract and compare the hash with [SHA256SUMS](contracts/wasm/SHA256SUMS) | [`CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB`](https://stellar.expert/explorer/testnet/contract/CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB), `8141ba67…094b0bb1` | Dec 31, 2026 |
| The rules hold | `npm test` | [48 contract tests in CI](https://github.com/kazzysax/maturo/actions/workflows/ci.yml) | Dec 28, 2026 |

| Do this | What it proves | Needs |
|---|---|---|
| `npm install && npm run verify` | The code on testnet is, byte for byte, the code in [contracts/wasm](contracts/wasm), and each deployment transaction succeeded. Testnet's server forgets old transactions after about a week, and the code check still stands | Node 22.18 |
| `npm run demo` | Puts fresh copies of the contracts on testnet and plays all six stories. It checks the balances and four refusals, and prints a link for each transaction | Node 22.18, about five minutes |
| `npm run dev` | You press the buttons yourself, as the payer, the supplier, a buyer and the referee | Node 22.18 |
| `npm test` | 48 contract tests. One plays 80 random games and checks that no money is lost or made | Rust |
| `npm run contracts`, then `git diff --stat contracts/wasm` | The files in `contracts/wasm` come from the source you are reading. No difference means the same bytes | Linux, Rust 1.100.1, Stellar CLI 30.1.0 |

To check the code on the network without any of our scripts, fetch it and compare:

```bash
stellar contract fetch --network testnet --id CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB --out-file onchain.wasm
sha256sum onchain.wasm
# 8141ba67e66effa6ca99f7dc027d06471253e5f25f82fa5abcd4d2d5094b0bb1
```

The [CI run](https://github.com/kazzysax/maturo/actions/workflows/ci.yml) on every push to `main` checks the format, runs the linter with warnings as errors, runs all 48 tests, and builds the web page. The [testnet run](evidence/testnet-demo.json) was made and [saved](https://github.com/kazzysax/maturo/commit/5be5d4b) by a [workflow](.github/workflows/testnet.yml), not typed by hand.

**Not measured:** the real Freighter extension has not been tested here, only a stand-in for it ([record](evidence/wallet/run.json)). A sale between two connected wallets has not been tried. Nothing has been run with real money. The commands above were not run again on December 31.

## Live on testnet

| Contract | Address | Code (sha256) |
|---|---|---|
| Card contract | [`CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB`](https://stellar.expert/explorer/testnet/contract/CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB) | `8141ba67e66effa6…` |
| Stand-in fund | [`CAD5SZ4PQ6QO36IOKB7TM6RXQXU44JVZWNIZZRXLH7PD2RED3JTMNMQO`](https://stellar.expert/explorer/testnet/contract/CAD5SZ4PQ6QO36IOKB7TM6RXQXU44JVZWNIZZRXLH7PD2RED3JTMNMQO) | `38b8da333ebbdcd4…` |
| Test dollar | [`CBNMPFFJD52B2PCSSFB7VG6Y2S6ALM4O5A5E2OOTHUFHACUIZWVVZFL7`](https://stellar.expert/explorer/testnet/contract/CBNMPFFJD52B2PCSSFB7VG6Y2S6ALM4O5A5E2OOTHUFHACUIZWVVZFL7) | Stellar's own asset contract |

Deployed on December 26, 2026. The full hashes are in [contracts/wasm/SHA256SUMS](contracts/wasm/SHA256SUMS), and each deployment transaction is in [deployments/testnet.json](deployments/testnet.json). Nothing is on Stellar mainnet. The web page is hosted at https://maturo-nine.vercel.app.

## Where trust sits

| Who | Can | Can never |
|---|---|---|
| The payer (Ada) | Issue a card, take it back before the supplier signs, pay, ask for more time, stop it before the delivery is confirmed | Take the tokens back alone once the supplier has signed |
| The supplier | Sign, accept more time, and after the end date use the key or sell the card | Touch the tokens before the end date, or get more than is owed |
| A buyer of the card | Pay the asking price and take the supplier's place | Pay a price they didn't see, or reopen the delivery |
| The referee named on the card | Split the money, only in a dispute | Send it to anyone but the two sides, or hold it by staying silent. After 14 days the tokens go back to the payer |
| Anyone | Pay for the payer, or carry the fund's cash over | Choose where it goes |
| The fund's company | Approve holders, set the price, and freeze a holder | Change a card, or the date on it |
| Us, who wrote it | Nothing. The card contract has no owner, no pause and no upgrade. On testnet we also run the stand-in fund | Move, freeze or change any card |

**What the contract refuses**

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

## How it meets the criteria

| You score | What to look at |
|---|---|
| **Working product** (30) | [Results](#results) above. `npm run dev` lets you press the buttons yourself. `npm run verify` ties the code here to the code on the network |
| **Innovation** (25) | Savings stand behind one signed deal, with no loan and no pool. The unpaid card can be sold, but only after the end date. [How it compares](docs/COMPARISON.md) with other projects on Stellar |
| **Market fit** (25) | [Who it is for](#the-problem): people who hold tokenized savings and have a bill to pay later. Nobody outside the team uses it yet |
| **Code quality** (20) | 48 contract tests, [no server](#tech-stack-and-how-it-connects), one file that talks to the fund, and [the reasons behind the design](docs/DECISIONS.md) |

## What is real and what is not yet

| Part | Here | What mainnet needs |
|---|---|---|
| Card contract | Real, in [contracts/cards](contracts/cards) | An outside audit |
| Fund | A stand-in we wrote, in [contracts/fund](contracts/fund). It has approved holders, a rising price, a payout delay and a freeze switch, like real ones | An agreement with a real fund, and its approval of the card contract |
| Dollars | A test dollar we issue | USDC, or the stablecoin the fund pays in |
| Time | One fund day lasts 8 seconds in the demo and 10 on the web page | Real working days |
| People | Your own Freighter wallet (tested with a stand-in for the extension), or made-up people in the walkthrough | Business checks, done by the fund |
| Selling a card | Works in the contract and the web page. No marketplace: the buyer needs the card's link | A place to find buyers |
| Law | Not needed for test money | A lawyer's view on holding tokens as a guarantee, notice before a sale, and buying unpaid cards |

**Mainnet:** nothing is deployed there. A version for tokens that move freely, such as USTRY, is on the [mainnet branch](https://github.com/kazzysax/maturo/tree/mainnet). It passed its [checks on December 28, 2026](https://github.com/kazzysax/maturo/actions/runs/52385851586), on testnet and on a copy of mainnet. It is still being tested: it has not been run with real money, and it gets an outside audit before real users. The results on this page are for `main`.

## Run it

You need Node 22.18 or newer. There are no environment variables to set and no keys to make.

```bash
git clone https://github.com/kazzysax/maturo && cd maturo
npm install
npm run demo        # plays every story on testnet, with its own copy of the contracts
npm run dev         # opens the web page; connect Freighter (Testnet), or "Try without a wallet"
npm run verify      # checks that the code on testnet is the code in this repo
npm run deploy      # puts a new shared copy on testnet
npm run wallet-e2e  # two wallets on the built page: needs Chrome, `npm run build && npx vite preview`
npm test            # 48 contract tests, needs Rust
```

Add `-- --local` to `demo` or `deploy` to use a Stellar network on your own computer. [AGENTS.md](AGENTS.md) says how to start one, and [docs/USING.md](docs/USING.md) goes through the web page, page by page.

![Issuing a card, signing it, holding the key and being paid, on a phone](docs/screenshots/phone.png)
*The same card on a phone.*

### What wears out on testnet

- **Resets.** Testnet is wiped a few times a year. Then run `npm run deploy`, commit `deployments/testnet.json` and publish again. Old card links stop working.
- **Storage.** A card is kept for 120 days after its last step, so the page only offers dates within 90 days.
- **Free XLM.** It comes from Stellar's friendbot, which limits how fast it answers. The test dollars and fund are our own stand-ins.
- **Reading cards.** The page finds your cards by reading every card on the contract. That is fine for a test, and needs an indexer before there are thousands.

## Repository map

<details>
<summary>Folders and docs</summary>

```
contracts/
  cards/          the card contract and its tests
    src/lib.rs    every step of a card
    src/fund.rs   the only file that talks to the fund
    src/store.rs  what is saved, and for how long
    src/types.rs  the card, its states, errors and events
  fund/           the stand-in fund, for test networks only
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
| [SECURITY.md](SECURITY.md) | How to report a problem |

</details>

## Known limits

- A supplier who cashes out waits for the fund, which is one to three working days in real life. The card says so before anyone signs.
- If the fund loses more than the 2% cushion, the supplier gets everything there is, and the payer still owes the rest.
- On a real fund, its company can freeze or take back tokens. The contract waits when that happens and cannot prevent it.
- The contract can't see a delivery. If the payer says something is wrong, both sides must agree or the referee must decide.
- The code has not been audited. Don't put real money in it.
- Cards for sale are not listed anywhere. The seller has to find the buyer.

## Earlier work and credits

The contracts, the kit, the page and the pictures were made for this hackathon. Built with [Soroban](https://developers.stellar.org) and the Stellar JavaScript SDK. The type is Schibsted Grotesk.

## License

MIT. See [LICENSE](LICENSE).

# Maturo

**Contract cards on Stellar: get the goods or the work now, keep your savings, and pay by the date you both signed.**

You have no stables today. Your savings are in tokenized assets that can take time to sell, and you won't sell them because they earn yield. So you lock them behind one signed deal. Pay in stables by the end date and every token comes back, with the interest it earned. If the date passes unpaid, the person you owe can cash out what is owed, or sell the card.

Built for Stellar Hacks: Full Orbit · Team @kazzysax · License MIT

**Live app:** https://maturo-nine.vercel.app (Stellar testnet)\
**Mainnet version:** built and [tested](https://github.com/kazzysax/maturo/actions/runs/52385851586).\
**Docs:** [Page by page](docs/USING.md) · [Architecture](docs/ARCHITECTURE.md) · [Judging](docs/JUDGING.md)

[![CI](https://github.com/kazzysax/maturo/actions/workflows/ci.yml/badge.svg)](https://github.com/kazzysax/maturo/actions/workflows/ci.yml)

> Your savings stand behind your word. Nothing is sold before the date you signed.

**Start here:** install [Freighter](https://www.freighter.app), switch it to Testnet, open the [live app](https://maturo-nine.vercel.app) and press **Connect wallet**. The money is test money and the app gives it to you. No wallet? Open [a card being bought on testnet](https://stellar.expert/explorer/testnet/tx/e6bc53fe22ad9c98dad3bc77b6bfe4565e2e29cf20b3715ed18f81716977e505).

![The front page: get the goods now, keep your savings, pay by the date you both signed](docs/screenshots/front-page.png)
*The front page. One button: connect your wallet.*

![A signed card, with the tokens behind it](docs/screenshots/card.png)
*Both sides signed. The supplier can see the tokens are there.*

![A card paid in full](docs/screenshots/paid.png)
*Paid in full. Every token is back with the payer.*

![The date passed unpaid: the supplier can use the key, or name a price and offer the card](docs/screenshots/key.png)
*The date passed unpaid. The supplier uses the key, or sells the card.*

![A card for sale, with the buyer's button](docs/screenshots/sale.png)
*The buyer opens the card's link and buys it.*

## What a card does

| Step | What you do | What happens |
|---|---|---|
| **Issue** | Name the supplier, the amount and the end date | About $510 of fund tokens are locked behind a $500 card |
| **Sign** | The supplier signs and delivers | You can no longer take the tokens back on your own |
| **Pay** | Pay in dollars, at once or in parts | Every token comes back, with its interest |
| **Key** | Nothing, if you paid. Otherwise the supplier takes over after the end date | They cash out what is owed, and the rest is yours |
| **Sell** | The supplier names a price for an unpaid card | A buyer pays at once and takes over the key |

More time is written on the card from day one: you ask, the supplier signs, and the date moves. A card is sold by its link; there is no list of cards for sale.

## Try it

On a computer, with Freighter on Testnet. Use one Freighter account for each person.

1. **Payer:** press **Connect wallet**, then **Get test tokens**. Approve each step (about a minute).
2. **Payer:** press **Draft a card**, paste the supplier's address, then **Sign and issue the card**. Copy the link.
3. **Supplier:** open the link, press **Connect wallet**, **Set up my wallet to get paid**, then **Sign the card**.
4. **Payer:** press **I have the goods**, then **Pay**. Every token comes back.

To sell a card, give a second one an end date a few minutes ahead with **Pick a date**, sign it, and leave it unpaid. The supplier presses **Offer it**. A third account opens the link and presses **Connect wallet**, **Set up my wallet to get paid**, **Get $1,000 test dollars**, **Buy the card**, then **Use the key** and **Finish the payout**.

## The problem

Ada runs a pharmacy. She needs $500 of medicine today, and she has no stables. She has saved up tokenized assets, but they can take time to sell, and she won't sell them while they earn yield. She could borrow against them and pay for the loan. With a card she neither sells nor borrows.

| Who it is for | What the card does for them |
|---|---|
| A shop buying from its usual supplier | Gets the goods now, and pays from its own sales |
| A client hiring a freelancer | Shows the money is there before the work starts, and keeps it earning until the work is due |
| A crypto team paying a builder | Pays in dollars on the agreed date without selling its tokens first |
| The person who gets paid | Can see the guarantee on the network, and doesn't need to trust the payer |

Real-world assets on Stellar [passed $6 billion on December 17, 2026](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review), up from $869 million when the year began. A card lets savings like these back a bill while they go on earning.

## Why it needs Stellar

- **Neither side can touch the savings alone.** A Soroban contract holds the tokens of each card and moves them only by its rules.
- **Every step is signed by the person it belongs to.** `require_auth` checks it on the network.
- **Nobody can move the end date.** The contract reads ledger time.
- **The dollar is a normal Stellar asset,** so USDC fits the same place.
- **A frozen payer cannot block the supplier.** Calls to the fund may fail without failing the card.

## Architecture

Two contracts, one TypeScript kit, one web page. There is no server and no database.

### System overview

```mermaid
flowchart LR
    page["Web page<br/>you sign in Freighter"] --> kit["TypeScript kit<br/>build, dry run, sign, send"]
    demo["npm run demo"] --> kit
    kit --> rpc["Stellar testnet"]
    rpc --> cards["Card contract<br/>holds the locked tokens"]
    cards -->|"price, lock, cash out"| fund["Stand-in fund"]
    cards -->|"payments and sales"| dollar["Test dollar"]
    fund -->|"pays out dollars"| dollar
```

The kit builds each step, tries it without sending, has Freighter sign it and sends it to Stellar testnet. `fund.rs` is the only file that talks to the fund. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Who holds which key

| Who | Can | Can never |
|---|---|---|
| The payer (Ada) | Issue a card, take it back before the supplier signs, pay, ask for more time, stop it before the delivery is confirmed | Take the tokens back alone once the supplier has signed |
| The supplier | Sign, accept more time, and after the end date use the key or sell the card | Touch the tokens before the end date, or get more than is owed |
| A buyer of the card | Pay the asking price and take the supplier's place | Pay a price they didn't see, or reopen the delivery |
| The referee named on the card | Split the money, only in a dispute | Send it to anyone but the two sides, or hold it by staying silent. After 14 days the tokens go back to the payer |
| Anyone | Pay for the payer, or carry the fund's cash over | Choose where it goes |
| The fund's company | Approve holders, set the price, and freeze a holder | Change a card, or the date on it |
| Us, who wrote it | Nothing. The card contract has no owner, no pause and no upgrade. On testnet we also run the stand-in fund | Move, freeze or change any card |

### One card, from issue to sale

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

### The states of a card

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

## Live on testnet

| Contract | Address | Code (sha256) |
|---|---|---|
| Card contract | [`CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB`](https://stellar.expert/explorer/testnet/contract/CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB) | `8141ba67e66effa6…` |
| Stand-in fund | [`CAD5SZ4PQ6QO36IOKB7TM6RXQXU44JVZWNIZZRXLH7PD2RED3JTMNMQO`](https://stellar.expert/explorer/testnet/contract/CAD5SZ4PQ6QO36IOKB7TM6RXQXU44JVZWNIZZRXLH7PD2RED3JTMNMQO) | `38b8da333ebbdcd4…` |
| Test dollar | [`CBNMPFFJD52B2PCSSFB7VG6Y2S6ALM4O5A5E2OOTHUFHACUIZWVVZFL7`](https://stellar.expert/explorer/testnet/contract/CBNMPFFJD52B2PCSSFB7VG6Y2S6ALM4O5A5E2OOTHUFHACUIZWVVZFL7) | Stellar's own asset contract |

Deployed on December 26, 2026. Hashes are in [SHA256SUMS](contracts/wasm/SHA256SUMS) and each deployment transaction in [testnet.json](deployments/testnet.json).

## Verify it yourself

| Claim | Proof | Checked |
|---|---|---|
| A card is paid in full between two connected wallets | [issue](https://stellar.expert/explorer/testnet/tx/faee313f606320d460c705321a7566593e8e6eaf1d37aa059c74d0029df3ed93) → [sign](https://stellar.expert/explorer/testnet/tx/b16efcf429401ba811455a5590fa004c150623e76d69d78ccb876e9e7dc8e300) → [delivery](https://stellar.expert/explorer/testnet/tx/c04fd9147028efc5904ca858b97f3e8998d9d95545f6612b8fc4eb2432bd5944) → [pay](https://stellar.expert/explorer/testnet/tx/4bb80e453e16f564322552f4a0f3945a312f4f20a6118b2002098889d8f3fc06) | Dec 31, 2026 |
| An unpaid card is sold to a third wallet for $495, and the buyer collects $500 | [issue](https://stellar.expert/explorer/testnet/tx/88d126e557e4e74a837225526e02157f8b4b692b46abcec540dfac3ca9e2910f) → [sign](https://stellar.expert/explorer/testnet/tx/7c9a7d07f8569699a4e111f5b2b2a2722414a5771c40a8889c43e705d14a008a) → [offer](https://stellar.expert/explorer/testnet/tx/97e4a5dd56b14935a6ccc4f1d99fc42ebbd2dea19b246832e54ef9712794d89b) → [buy](https://stellar.expert/explorer/testnet/tx/e6bc53fe22ad9c98dad3bc77b6bfe4565e2e29cf20b3715ed18f81716977e505) → [key](https://stellar.expert/explorer/testnet/tx/e404ed26cb63053592121f822c88a146c02d9abfd6b7ac6c8061a7554b1ff659) → [payout](https://stellar.expert/explorer/testnet/tx/b06bc9ec3824d1b93bad5e8babb95da2c0a8be3c18fb6d2bc964ad3fe5b5c1ac) | Dec 31, 2026 |
| The live card contract runs this code | [the contract](https://stellar.expert/explorer/testnet/contract/CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB), sha256 `8141ba67…094b0bb1`, against [SHA256SUMS](contracts/wasm/SHA256SUMS) | Dec 31, 2026 |
| The contract's rules hold | [48 tests in CI](https://github.com/kazzysax/maturo/actions/workflows/ci.yml) | Dec 31, 2026 |

The two wallet runs were made on the built page by [the browser workflow](.github/workflows/browser.yml), with a stand-in for the Freighter extension that signs with throwaway keys ([record](evidence/wallet/run.json)).

On testnet, `npm run demo` plays six cards to six endings and stops if a number is wrong. The run of December 26, 2026 made **42 transactions and passed 15 checks** ([record](evidence/testnet-demo.json)).

| What happens | The supplier | Ada, who owes $500 | Transactions |
|---|---|---|---|
| She pays in time, in two parts | Gets $500 | Gets every token back, with its interest | [1](https://stellar.expert/explorer/testnet/tx/b9cb60ea0f0d70bb6ce2bdbe859b1bf50f783a09246ac8c43f8a8aeb0cc6351a) [2](https://stellar.expert/explorer/testnet/tx/8a6e117b809c5f42d147195b4c7e697a7009538db7a221a4d2fc97f163b0fb03) [3](https://stellar.expert/explorer/testnet/tx/a44e150ef02fa29561b2ed3bc24d533920b2e7288a6ab6e4883a3063f2772dca) [4](https://stellar.expert/explorer/testnet/tx/b4c744fb5c1b14bb60c1e4800fb3266ea0b014a8af9870e31fdefce83a0c89e0) [5](https://stellar.expert/explorer/testnet/tx/4c2508321f6d75be04b8f0cf8d2a1fd3e5d84e424dcf767e33e98cc40c80b8ba) |
| She needs more time | Signs 10 more days, then gets $500 | Gets every token back | [1](https://stellar.expert/explorer/testnet/tx/61cd0153f3d340acebdffd0f19aee03b03aad36fca8f95ebcdc413a9b2c9db11) [2](https://stellar.expert/explorer/testnet/tx/8d33e2e41abf8683b585f174c6ab3efa625e9bef66beebb7f0bc1490898031f8) [3](https://stellar.expert/explorer/testnet/tx/a37789eeb9fd020b37817de1878cbdcb176ddb88ccabc7c801f355518d380330) |
| She doesn't pay | Uses the key and gets $500 | Gets the rest back | [1](https://stellar.expert/explorer/testnet/tx/b4ce989b5dcf1b0c728ffdd2515ab29b5c0e359aa16a25bf5406f37fe7868311) [2](https://stellar.expert/explorer/testnet/tx/c9f97de5f59356ab96b145c6e880dc2b08e2e33ac06ce1b8c6b2f9cc3b571a85) |
| She doesn't pay, and the supplier can't wait | Sells the card to a buyer for $495 | Gets the rest back. The buyer gets $500 | [1](https://stellar.expert/explorer/testnet/tx/d7a47a07eb0af63167eeb348497ba38e0b5b39217bf8dac535980b97a49c7127) [2](https://stellar.expert/explorer/testnet/tx/267b6002d5b45ac67430b44837ed05d2901cd917c18f139d1856dd5584f16d1f) [3](https://stellar.expert/explorer/testnet/tx/3be9bcfd9d6c9cf29e6425cdf5a60f52ccce519416990d379e9caf28b5fad292) |
| Part of the order never came | Gets the $300 the referee decides | Gets the other tokens back | [1](https://stellar.expert/explorer/testnet/tx/1221d63ed3a19093dec2a7e46e1810f02d94322257a0822c2eabb9fbd4b7dda5) [2](https://stellar.expert/explorer/testnet/tx/be9c9818ebea1826a6afea87920524a2984fdaaebe67b81deffd987151964e6f) [3](https://stellar.expert/explorer/testnet/tx/aa64edc8e3f88a627355fdc8b0bbc3274c282182170e87b7e16535950d379f73) |
| The fund loses 10% | Gets all there is, then the rest from her | Still owes what the tokens could not cover | [1](https://stellar.expert/explorer/testnet/tx/46195657c770e1dbe5fb8138b6b1840638fd578e3a5f819004ab805e4d3d0ad1) [2](https://stellar.expert/explorer/testnet/tx/0e01ad7deca8497b5ccf786965932aea57f58c62804c16d2a12c29456920a233) [3](https://stellar.expert/explorer/testnet/tx/5d7d453644400cf24900983cf5d5027dca4842b1b8260a75f36e172872658f53) |

| Do this | What it proves | Needs |
|---|---|---|
| `npm run verify` | The code on testnet is, byte for byte, the code in [contracts/wasm](contracts/wasm) | Node 22.18 |
| `npm run demo` | Fresh contracts on testnet play all six endings and four refusals | Node 22.18, about five minutes |
| `npm test` | 48 contract tests, one of them 80 random games where no money is lost or made | Rust |

To check the code on the network without our scripts:

```bash
stellar contract fetch --network testnet --id CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB --out-file onchain.wasm
sha256sum onchain.wasm
# 8141ba67e66effa6ca99f7dc027d06471253e5f25f82fa5abcd4d2d5094b0bb1
```

## Safety model

The card contract has no owner, no pause and no upgrade. The key does nothing before the end date and opens only what is still owed. The four marked with a star are also tried on testnet by `npm run demo`.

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

All tests are in [test.rs](contracts/cards/src/test.rs).

## Known limits

- The code has not been audited. Don't put real money in it.
- A supplier who cashes out waits for the fund, which is one to three working days in real life.
- If the fund loses more than the 2% cushion, the supplier gets everything there is and the payer still owes the rest.
- A real fund's company can freeze or take back its tokens. The contract waits and cannot prevent it.
- The contract can't see a delivery. In a dispute both sides agree, or the referee decides.
- Cards for sale are not listed anywhere. The seller finds the buyer.
- Connecting needs the Freighter browser extension, so signing is done on a computer.

## What is real and what is simulated

| Part | Today, on testnet | For production |
|---|---|---|
| Card contract | Real | An outside audit |
| Fund | A stand-in we wrote, with approved holders, a rising price, a payout delay and a freeze switch | A real fund, and its approval of the card contract |
| Dollars | A test dollar we issue | USDC, or what the fund pays in |
| Time on the fund | One fund day lasts 10 seconds | Real working days |
| Wallet | Freighter. Our browser test uses a stand-in for the extension | The same |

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
| Browser check | `playwright-core` 1.66 | Presses the real buttons with stand-in wallets on testnet, and takes the pictures above | [scripts/wallet-e2e.ts](scripts/wallet-e2e.ts) |
| Checks | GitHub Actions | Tests every push to `main`, and records testnet runs into the repo | [.github/workflows](.github/workflows) |
| Pictures | Blender, from Python | The coins, the key and the lock | [art](art) |

The web page and `npm run demo` call the same TypeScript kit, so what you see in the browser is what the demo proves.

## Run it locally

You need Node 22.18 or newer. There are no environment variables to set.

```bash
git clone https://github.com/kazzysax/maturo && cd maturo
npm install
npm run dev         # the web page; connect Freighter on Testnet
npm run demo        # every ending on testnet, with its own copy of the contracts
npm run verify      # the code on testnet against the code here
npm run deploy      # a new shared copy on testnet
npm run wallet-e2e  # stand-in wallets on the built page: needs Chrome, `npm run build && npx vite preview`
npm test            # 48 contract tests, needs Rust
```

Testnet is wiped a few times a year. Then run `npm run deploy`, commit `deployments/testnet.json` and publish again.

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
scripts/          deploy, demo, verify, build, wallet test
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

## Team

Built by [@kazzysax](https://github.com/kazzysax). The contracts, the kit, the page and the pictures were made for this hackathon, with [Soroban](https://developers.stellar.org) and the Stellar JavaScript SDK. The type is Schibsted Grotesk.

## License

MIT. See [LICENSE](LICENSE).

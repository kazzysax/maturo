# Maturo

**A contract card that lets a business get its goods now, keep its savings, and pay by the date both sides signed.**

Built for Stellar Hacks: Full Orbit · Team @kazzysax · License MIT · Live on testnet with test money. The mainnet version is written, not deployed

[![CI](https://github.com/kazzysax/maturo/actions/workflows/ci.yml/badge.svg)](https://github.com/kazzysax/maturo/actions/workflows/ci.yml)

| | |
|---|---|
| On testnet | [Card contract](https://stellar.expert/explorer/testnet/contract/CBENULM3YTDHOTNGX3L4Y5V2P3C6ONS4GYVE7D7KNDISPRGJLRZVKGXB) and [stand-in fund](https://stellar.expert/explorer/testnet/contract/CAD5SZ4PQ6QO36IOKB7TM6RXQXU44JVZWNIZZRXLH7PD2RED3JTMNMQO) |
| Proof | [Every transaction of a full testnet run](evidence/testnet-demo.json), December 26, 2026 |
| The mainnet version | [docs/MAINNET.md](docs/MAINNET.md). Tested on a copy of mainnet. Nothing is on mainnet yet |
| For the judges | [docs/JUDGING.md](docs/JUDGING.md) |
| Page by page | [docs/USING.md](docs/USING.md) |
| How it is built | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| How it compares | [docs/COMPARISON.md](docs/COMPARISON.md) |

**Start here:** `npm install && npm run demo`. It plays six cards to six different endings on Stellar testnet in about five minutes, with a link for every transaction. You need Node 22.18 or newer, and no wallet, keys or sign-up.

![The end date has passed unpaid, so the supplier holds the key](docs/screenshots/key.png)

> Savings that stand behind one signed deal. No loan, no pool, no admin key.

## Results

Each row is a story that `npm run demo` plays from start to finish. The run stops if a number is wrong. The [testnet run](evidence/testnet-demo.json) made 42 transactions and passed all 15 checks.

| What happens | The supplier | Ada, who owes $500 |
|---|---|---|
| She pays in time, in two parts | Gets $500 | Gets every token back, with its interest |
| She needs more time | Signs 10 more days, then gets $500 | Gets every token back |
| She doesn't pay | Uses the key and gets $500 | Gets the rest back |
| She doesn't pay, and the supplier can't wait | Sells the card for $495 at once | Gets the rest back. The buyer gets $500 |
| Part of the order never came | Gets the $300 the referee decides | Gets the other tokens back |
| The fund loses 10% | Gets all there is, then the rest from her | Still owes what the tokens could not cover |

## How it works

1. **Issue.** Ada needs $500 of medicine and has no dollars, only savings in a fund. She issues a card and locks about $510 of fund tokens behind it.
2. **Sign.** Her supplier can see the tokens are there, signs the card, and delivers.
3. **Pay.** Ada pays in dollars by the end date, at once or in parts. The card closes and every token comes back, with the interest it earned.
4. **More time.** The card says from day one how long the date may move, and how often. Both sides sign to use it.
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

![A card that was paid in full, with its tokens back](docs/screenshots/paid.png)

## What's real and what isn't yet

This table is about the test version, which copies funds that only let approved wallets in. For tokens that move freely, such as USTRY, see [the mainnet version](docs/MAINNET.md).

| Part | Here | What mainnet needs |
|---|---|---|
| Card contract | Real, in [contracts/cards](contracts/cards) | An outside audit |
| Fund | A stand-in we wrote, in [contracts/fund](contracts/fund). It has approved holders, a rising price, a payout delay and a freeze switch, like real ones | An agreement with a real fund, and its approval of the card contract |
| Dollars | A test dollar we issue | USDC, or the stablecoin the fund pays in |
| Time | One fund day lasts 8 seconds in the demo and 10 on the web page | Real working days |
| People | Test wallets made in your browser | Business checks, done by the fund |
| Law | Not needed for test money | A lawyer's view on holding tokens as a guarantee, notice before a sale, and buying unpaid cards |

## How to run

You need Node 22.18 or newer. There are no environment variables to set and no keys to make.

```bash
npm install
npm run demo        # plays every story on testnet, with its own copy of the contracts
npm run dev         # opens the web page, where you can play every side of a card
npm run verify      # checks that the code on testnet is the code in this repo
npm run deploy      # puts a new shared copy on testnet
npm test            # every contract test, needs Rust
npm run live        # plays the mainnet version on testnet
```

Add `-- --local` to `demo` or `deploy` to use a Stellar network on your own computer. [AGENTS.md](AGENTS.md) says how to start one.

![Issuing a card, signing it, holding the key and being paid, on a phone](docs/screenshots/phone.png)

## Repo layout

```
contracts/cards   the card contract and its tests
contracts/fund    the stand-in fund, for test networks only
contracts/live    the card contract for mainnet, paid in USDC. Not deployed yet
contracts/pool    a stand-in exchange, for tests only
sdk               TypeScript that both the demo and the web page use
scripts           deploy, demo, verify, build
web               the web page
art               the 3D pictures, made in Blender from code
docs              how it is built, and why
evidence          what each demo run did, with every transaction
```

## Limitations

- A supplier who cashes out waits for the fund, which is one to three working days in real life. The card says so before anyone signs.
- If the fund loses more than the 2% cushion, the supplier gets everything there is, and the payer still owes the rest.
- On a real fund, its company can freeze or take back tokens. The contract waits when that happens and cannot prevent it.
- The code has not been audited.

## Credits

Built with [Soroban](https://developers.stellar.org) and the Stellar JavaScript SDK. The type is Schibsted Grotesk. The 3D pictures are our own, made in Blender.

## License

MIT. See [LICENSE](LICENSE).

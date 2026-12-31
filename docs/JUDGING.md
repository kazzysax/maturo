# For the judges

| You score | Look at |
|---|---|
| Working product | `npm run demo` plays six stories on testnet. [This run](../evidence/testnet-demo.json) made 42 transactions and passed 15 checks. The [live app](https://maturo-nine.vercel.app) lets you press the buttons with Freighter on Testnet |
| Innovation | Savings stand behind one signed deal, with no loan and no pool. The card can be sold, but only after the end date. [How it compares](COMPARISON.md) |
| Market fit | Anyone who holds tokenized savings and has a bill to pay later: a shop buying stock, a client hiring a freelancer, a crypto team paying a builder. Real-world assets on Stellar [passed $6 billion on December 17, 2026](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review) |
| Code quality | 48 contract tests, one for each rule, in [contracts/cards/src/test.rs](../contracts/cards/src/test.rs) and [contracts/fund/src/test.rs](../contracts/fund/src/test.rs). One of them plays 80 random games and checks that no money is lost. [Why it is built this way](DECISIONS.md) |

`npm run verify` checks that the code on testnet is the code in this repo.

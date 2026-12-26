# For the judges

| You score | Look at |
|---|---|
| Working product | `npm run demo` plays six stories on testnet. [This run](../evidence/testnet-demo.json) made 42 transactions and passed 15 checks. Then `npm run dev` lets you press the buttons |
| Innovation | Savings stand behind one signed deal, with no loan and no pool. The card can be sold, but only after the end date. [How it compares](COMPARISON.md) |
| Market fit | Businesses that hold tokenized funds and buy on 7 to 90 days. The hackathon's own page puts real-world assets on Stellar at more than $5 billion |
| Code quality | 48 contract tests, one for each rule, in [contracts/cards/src/test.rs](../contracts/cards/src/test.rs) and [contracts/fund/src/test.rs](../contracts/fund/src/test.rs). One of them plays 80 random games and checks that no money is lost. [Why it is built this way](DECISIONS.md) |

`npm run verify` checks that the code on testnet is the code in this repo.

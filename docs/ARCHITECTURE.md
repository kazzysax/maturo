# How it is built

Two contracts, one TypeScript kit, one web page. There is no server and no database.

This page is about the version on testnet. [MAINNET.md](MAINNET.md) says how the one for real money differs.

**The card contract** (`contracts/cards`) holds the locked fund tokens. Each step asks for the signature of the person it belongs to. `fund.rs` is the only file that talks to the fund, so a real fund needs its own version of that one file.

**The stand-in fund** (`contracts/fund`) is a token with an approved list, a price that rises in a straight line, a payout delay and a freeze switch. It is also allowed to mint the test dollar, so its interest is made up on the spot.

**The kit** (`sdk`) builds, signs and sends transactions, and turns contract errors into plain sentences. The demo and the web page share it, so what you see in the browser is what the demo proves.

**The web page** (`web`) makes four test wallets in your browser and reads the network every few seconds.

## Who may call what

| Call | Who signs | When |
|---|---|---|
| `create` | payer | any time |
| `withdraw` | payer | before the supplier signs |
| `sign` | supplier | before the end date |
| `pay` | anyone | from the signature until it is paid |
| `confirm_goods`, `dispute` | payer | before the end date |
| `ask_date` | payer | until the key is used |
| `accept_date` | holder | until the key is used |
| `cash_out`, `offer`, `cancel_offer` | holder | after the end date |
| `buy` | buyer | while it is for sale |
| `agree` | payer and supplier | before the end date, or in a dispute |
| `decide` | referee | in a dispute |
| `top_up` | anyone the fund approved | until the key is used |
| `advance`, `claim_back` | nobody | collects cash that is ready. It can only go to the people on the card |

## Rules that always hold

- The contract holds exactly the tokens its cards account for.
- Nothing is sold before the end date.
- A payment is counted once, whether it came from the payer or from the fund.
- A payer who cannot receive tokens cannot block the supplier.

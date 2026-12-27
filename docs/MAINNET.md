# The mainnet version

**Nothing here is on mainnet yet.** The contract is written, tested, and tried on a copy of mainnet. Putting it there costs real XLM and is the owner's step.

The test version of Maturo uses a stand-in fund, because most real funds only let approved wallets hold their tokens. Some tokens on Stellar move freely and sell for USDC in seconds. For those, a card needs nobody's permission. That is what `contracts/live` is for.

## Which tokens

| Token | What it is | In this version |
|---|---|---|
| USTRY | US government debt, from Etherfuse | Yes, first |
| CETES | Mexican government debt, from Etherfuse | Yes, with a wider cushion, because it moves with the peso |
| USDY | A dollar note backed by US government debt, from Ondo | Yes |
| deJTRSY, deJAAA | Fund tokens from Centrifuge | No. See below |

**Why not Centrifuge's tokens yet.** Their company can pause them, block a wallet and change their code. They have 18 decimals instead of 7, and they sell on another exchange that works in another way. The card would need its own version of the exchange link, and the test exchange showed no trades on the day we looked.

## What is different from the test version

- **Dollars are USDC.** The key sells just enough tokens on Aquarius, a Stellar exchange, and pays the holder in the same transaction. There is no fund to wait for.
- **Both sides sign a lowest price.** The tokens can never be sold below it, and enough are locked to cover the whole card at that price. The page sets it 3% below today's price for USTRY and USDY, and 12% below for CETES.
- **No price feed.** In February 2026 someone faked USTRY's price on a thin market, and a lending pool that trusted a price feed lost about $10 million. A card doesn't read one. A false price can only make a sale wait.
- **The tokens can be taken instead.** If the exchange still can't pay the lowest price three days after the end date, the holder may take the tokens at the signed price. A closed exchange can't trap them.
- **Small limits.** One card can be $1,000 at most, and all open cards $10,000 for each token. Nobody can raise a limit, us included. A bigger one means a new contract.
- **A supplier's wallet must be able to take USDC** before they can sign. If it stops working later, the payer can still pay, and the money waits on the card.

## What it can't protect you from

- **The tokens' companies.** Etherfuse and Ondo can freeze their tokens, or take them back, from any wallet and from this contract. If they do, a card waits or loses its cover. Tokens taken back from the contract hurt every open card for that token.
- **Paying late.** Once the end date passes, the payer can lose up to the cushion they signed: 3% of the card with USTRY and USDY, 12% with CETES. Someone with enough money can push the exchange's price down for a moment, and the lowest price is the only thing that stops them. Paying before the end date avoids this completely.
- **A price that really falls.** If a token drops below the lowest price and stays there, the holder gets the tokens, which are then worth less than the card. CETES is the likeliest.
- **Mistakes in this code.** Nobody outside has checked it.
- **Someone filling the limit.** A person who locks $10,000 of a token can use up that contract's whole limit until they take it back. Nobody's money is at risk, but new cards have to wait.
- **The exchange's owners** can stop its pool or change its code. The card only lets it take one exact amount, and undoes the sale if too few dollars come back.
- **The law.** The tokens are not for people in the United States. Holding tokens as a guarantee, and buying unpaid cards, may need a lawyer's view where you live.

## How it was checked

| Check | What it does |
|---|---|
| `cargo test -p live-card-contract` | 36 tests, one or more for each rule. One plays 80 random games and counts every token after each move |
| `cargo test -p live-card-contract --test mainnet_copy -- --ignored` | Runs the exact file that would be deployed against a copy of mainnet: the real USDC, the real tokens, and the real pools with their own code and balances. Nothing is signed or sent |
| `npm run live` | Plays five stories on testnet with real transactions and stand-in tokens |
| `npm run mainnet` | Reads mainnet and prints the tokens' rules, the pools and what a sale pays today |

On the copy of mainnet on December 27, 2026, an unpaid $500 card was paid in full with each token:

| Token | Locked | Sold | Paid |
|---|---|---|---|
| USTRY | 477.35 | 463.03 | $500.00 |
| CETES | 9,409.53 | 8,280.39 | $500.00 |
| USDY | 446.57 | 433.18 | $500.00 |

## Putting it on mainnet

You need the [Freighter](https://www.freighter.app) wallet, set to Mainnet, with about 40 XLM. Your key stays in Freighter. Nothing here asks for it, or for a recovery phrase.

1. On your own computer, get this branch with `git clone -b mainnet https://github.com/kazzysax/maturo`. In that folder, run `npm install`, then `npm run dev`.
2. Open `http://localhost:5173/#/golive` and connect Freighter.
3. Upload the contract. On December 27, 2026 the network asked 35.13 XLM for it. The button shows the exact price before you sign.
4. Create the USTRY cards. This should cost well under 1 XLM. An empty contract costs 0.02 XLM, and the exact price shows on the button once the upload is done. You can stop here, and add CETES and USDY later the same way.
5. Save `live-mainnet.json` into `deployments`. The live page at `#/live` then opens in place of "Not live yet".
6. Run `npm run live:verify`. It checks that the code and the settings on mainnet are the ones in this repo.
7. Try one small card first, such as $5. It needs three addresses: a payer with some USTRY and USDC, a supplier who can take USDC, and a referee.

The wallet that creates the contracts keeps no power over them.

**Each card.** Issuing one cost the payer 0.31 XLM on testnet. Going by the upload prices, mainnet charges rent at the same rate, so expect about the same there.

**Rent.** Stellar charges rent for keeping code on the network. The upload pays for 120 days, and most of its price is that rent. Renewing it should cost about the same again. The cards and the tokens behind them are never lost if it isn't paid. The next person to use a card pays it instead, so pay it before then.

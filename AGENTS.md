# For coding agents

**How to run:** `npm install && npm run demo`. It uses Stellar testnet and needs no environment variables.

- `npm install`, then `npm run typecheck`, `npm run build`, `npm test`.
- `npm run demo` proves the whole story on testnet. Add `-- --local` for a network on this computer:
  `docker run -d -p 8000:8000 stellar/quickstart:testing --local --enable rpc,horizon,friendbot`
- After changing a contract, run `npm run contracts` (needs Rust, the `wasm32v1-none` target and Stellar CLI 30) and commit `contracts/wasm`.
- The product name lives in `brand.json`. Only the README repeats it.
- Money is `bigint` with seven decimals. Fund prices have nine.
- Every rule in the contract has a test. Add one when you add a rule.
- Commits are `type(scope): what changed, and why if it is not obvious`. Types: feat, fix, docs, test, refactor, chore, ci, evidence. One change in each.
- Never commit `.env`, keys or wallet seeds.

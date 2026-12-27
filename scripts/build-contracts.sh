#!/usr/bin/env bash
# Builds the contracts and copies the result to contracts/wasm, which is what gets deployed.
set -euo pipefail
cd "$(dirname "$0")/.."
stellar contract build --locked
cp target/wasm32v1-none/release/stand_in_fund.wasm contracts/wasm/fund.wasm
cp target/wasm32v1-none/release/card_contract.wasm contracts/wasm/cards.wasm
cp target/wasm32v1-none/release/live_card_contract.wasm contracts/wasm/live.wasm
cp target/wasm32v1-none/release/stand_in_pool.wasm contracts/wasm/pool.wasm
(cd contracts/wasm && sha256sum fund.wasm cards.wasm live.wasm pool.wasm | tee SHA256SUMS)

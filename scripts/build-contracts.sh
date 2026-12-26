#!/usr/bin/env bash
# Builds both contracts and copies the result to contracts/wasm, which the demo deploys.
set -euo pipefail
cd "$(dirname "$0")/.."
stellar contract build --locked
cp target/wasm32v1-none/release/stand_in_fund.wasm contracts/wasm/fund.wasm
cp target/wasm32v1-none/release/card_contract.wasm contracts/wasm/cards.wasm
(cd contracts/wasm && sha256sum fund.wasm cards.wasm | tee SHA256SUMS)

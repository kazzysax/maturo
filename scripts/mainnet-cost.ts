// Asks Stellar's mainnet what putting the live contract there costs. It sends nothing.
import { readFileSync } from 'node:fs'
import { Account, BASE_FEE, Keypair, Networks, Operation, TransactionBuilder, rpc } from '@stellar/stellar-sdk'

const xlm = (stroops: bigint) => `${Number(stroops) / 1e7} XLM`
for (const [name, url, passphrase] of [
  ['mainnet', process.env.RPC ?? 'https://mainnet.sorobanrpc.com', Networks.PUBLIC],
  ['testnet', 'https://soroban-testnet.stellar.org', Networks.TESTNET],
] as const) {
  const server = new rpc.Server(url)
  const wasm = readFileSync('contracts/wasm/live.wasm')
  const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), '0'), { fee: BASE_FEE, networkPassphrase: passphrase })
    .addOperation(Operation.uploadContractWasm({ wasm }))
    .setTimeout(60)
    .build()
  const sim = await server.simulateTransaction(tx)
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error)
  console.log(`${name}: uploading ${wasm.length} bytes costs ${xlm(BigInt(sim.minResourceFee))}`)
}

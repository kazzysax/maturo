// Asks Stellar's mainnet what putting the live contract there costs. It sends nothing.
import { readFileSync } from 'node:fs'
import { Account, Address, BASE_FEE, Keypair, Networks, Operation, TransactionBuilder, hash, rpc, xdr } from '@stellar/stellar-sdk'

// Creating a card contract can only be priced once its code is there. Until then, this prices
// making an empty contract from code that is already on mainnet: Aquarius's USTRY pool.
import { MAINNET_TOKENS } from '../sdk/live.ts'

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
  if (name !== 'mainnet') continue
  // How long an upload is paid for before its rent is due again.
  const id = xdr.ConfigSettingId.configSettingStateArchival
  const key = xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: id }))
  console.log(`${name}: rent settings ${JSON.stringify((await server.getLedgerEntries(key)).entries[0]?.val)}`)
  const known = await server.getContractWasmByContractId(MAINNET_TOKENS[0]!.pool)
  const from = Keypair.random().publicKey()
  const make = Operation.createCustomContract({
    address: new Address(from),
    wasmHash: hash(known as never) as never,
    salt: crypto.getRandomValues(new Uint8Array(32)) as never,
  })
  const made = await server.simulateTransaction(
    new TransactionBuilder(new Account(from, '0'), { fee: BASE_FEE, networkPassphrase: passphrase }).addOperation(make).setTimeout(60).build(),
  )
  if (rpc.Api.isSimulationError(made)) console.log(`${name}: could not price a new contract: ${made.error.slice(0, 200)}`)
  else console.log(`${name}: making an empty contract costs ${xlm(BigInt(made.minResourceFee))}`)
}

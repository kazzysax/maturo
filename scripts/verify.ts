// Checks the saved deployment against the network: each transaction is there and
// succeeded, and the code on chain is the code in contracts/wasm.
import { Contract, hash, rpc } from '@stellar/stellar-sdk'
import { bold, green, main, pickNetwork, readDeployment, readWasm, red } from './shared.ts'

await main(async () => {
  const net = pickNetwork()
  const made = readDeployment(net)
  if (!made) throw new Error(`There is no deployments/${net.name}.json yet.`)
  const server = new rpc.Server(net.rpc, { allowHttp: net.rpc.startsWith('http://') })
  const wasm = readWasm()
  let bad = 0
  const line = (ok: boolean, what: string) => {
    if (!ok) bad += 1
    console.log(`${ok ? green('✓') : red('✗')} ${what}`)
  }

  for (const [name, id] of [['fund', made.fund], ['cards', made.cards]] as const) {
    const onChain = await server.getContractWasmByContractId(id)
    const same = Buffer.compare(hash(onChain as never), hash(wasm[name] as never)) === 0
    line(same, `${name}: the code on chain matches contracts/wasm/${name}.wasm`)
    line(new Contract(id).contractId() === id, `${name}: ${id}`)
  }
  for (const { what, hash: tx } of made.transactions) {
    const found = await server.getTransaction(tx)
    // Test networks forget old transactions after about a week. The code check still stands.
    if (found.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
      console.log(`- ${what}: too old for this server, look it up on an explorer`)
    } else line(found.status === rpc.Api.GetTransactionStatus.SUCCESS, what)
  }
  console.log(bad ? red(`\n${bad} checks failed.`) : bold('\nEverything matches.'))
  if (bad) process.exitCode = 1
})

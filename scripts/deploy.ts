// Puts one shared copy of the contracts on a test network, for the web page to use.
//   npm run deploy            testnet
//   npm run deploy -- --local a network on this computer
import { Keypair } from '@stellar/stellar-sdk'
import { WEB, deploy } from '../sdk/deploy.ts'
import { bold, dim, green, main, pickNetwork, readWasm, save, where } from './shared.ts'

await main(async () => {
  const net = pickNetwork()
  console.log(`${bold('Deploying to')} ${net.label}\n`)
  // The key is made here and thrown away, so nobody can freeze or reprice the shared demo.
  const admin = Keypair.random()
  const made = await deploy(net, admin, readWasm(), WEB, (what, hash) =>
    console.log(`${green('✓')} ${what}\n  ${dim(where(net, hash))}`),
  )
  save(`deployments/${net.name}.json`, made)
  console.log(`\nCard contract  ${bold(made.cards)}\nStand-in fund  ${made.fund}`)
  console.log(`Saved to deployments/${net.name}.json`)
})

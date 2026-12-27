// Checks live card contracts against this repo: the code on chain, and every setting
// they started with. It only reads. Mainnet by default; --testnet or --local for the others.
import { existsSync, readFileSync } from 'node:fs'
import { hash } from '@stellar/stellar-sdk'
import { Chain } from '../sdk/chain.ts'
import { MAINNET_RULES, MAINNET_TOKENS, USDC_ISSUER, type LiveDeployment } from '../sdk/live.ts'
import { NETWORKS, type NetworkName } from '../sdk/networks.ts'
import { bold, green, main, readWasm, red } from './shared.ts'

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex')

await main(async () => {
  const has = (flag: string) => process.argv.includes(flag)
  const name: NetworkName = has('--testnet') ? 'testnet' : has('--local') ? 'local' : 'mainnet'
  const path = `deployments/live-${name}.json`
  if (!existsSync(path)) throw new Error(`There is no ${path}. Nothing is live on ${name} from this repo.`)
  const made = JSON.parse(readFileSync(path, 'utf8')) as LiveDeployment
  const chain = new Chain(NETWORKS[name])
  const ours = hex(hash(readWasm().live as never) as Uint8Array)
  let bad = 0
  const line = (ok: boolean, what: string) => {
    if (!ok) bad += 1
    console.log(`${ok ? green('✓') : red('✗')} ${what}`)
  }

  if (name === 'mainnet') line(made.dollar.issuer === USDC_ISSUER, "The dollar is Circle's USDC")
  for (const t of made.tokens) {
    const code = await chain.server.getContractWasmByContractId(t.cards)
    line(hex(hash(code as never) as Uint8Array) === ours, `${t.code}: the code on chain matches contracts/wasm/live.wasm`)
    const c = await chain.read<Record<string, unknown>>(t.cards, 'config')
    line(c.token === t.token && c.dollar === made.dollar.contract && c.pool === t.pool, `${t.code}: it uses the token, the dollar and the exchange pool in ${path}`)
    if (name !== 'mainnet') continue
    const known = MAINNET_TOKENS.find((k) => k.code === t.code)
    line(known?.issuer === t.issuer && known?.pool === t.pool, `${t.code}: they are the ones this repo picked`)
    const day = MAINNET_RULES.daySecs
    const rules: [string, bigint][] = [
      ['day_secs', BigInt(day)],
      ['referee_secs', BigInt(MAINNET_RULES.refereeDays * day)],
      ['wait_secs', BigInt(MAINNET_RULES.waitDays * day)],
      ['max_card', MAINNET_RULES.maxCard],
      ['max_open', MAINNET_RULES.maxOpen],
    ]
    for (const [key, value] of rules) line(BigInt(c[key] as bigint) === value, `${t.code}: ${key} is ${value}`)
  }
  console.log(bad ? red(`\n${bad} checks failed.`) : bold('\nEverything matches.'))
  if (bad) process.exitCode = 1
})

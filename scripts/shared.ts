import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NETWORKS, txLink, type Deployment, type Network, type NetworkName } from '../sdk/networks.ts'

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url))

const colour = (code: number) => (text: string) =>
  process.stdout.isTTY ? `\u001b[${code}m${text}\u001b[0m` : text
export const bold = colour(1)
export const dim = colour(2)
export const green = colour(32)
export const red = colour(31)

/** `--local` uses a network on this computer. Without it, everything goes to testnet. */
export function pickNetwork(): Network {
  const name: NetworkName = process.argv.includes('--local') ? 'local' : 'testnet'
  return NETWORKS[name]
}

export function readWasm() {
  return {
    fund: new Uint8Array(readFileSync(root('contracts/wasm/fund.wasm'))),
    cards: new Uint8Array(readFileSync(root('contracts/wasm/cards.wasm'))),
    live: new Uint8Array(readFileSync(root('contracts/wasm/live.wasm'))),
    pool: new Uint8Array(readFileSync(root('contracts/wasm/pool.wasm'))),
  }
}

export function readDeployment(net: Network): Deployment | null {
  const path = root(`deployments/${net.name}.json`)
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Deployment) : null
}

export function save(path: string, data: string | object) {
  const text = typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`
  mkdirSync(dirname(root(path)), { recursive: true })
  writeFileSync(root(path), text)
}

export const where = (net: Network, hash: string) => txLink(net, hash) ?? hash

export async function main(job: () => Promise<void>) {
  try {
    await job()
  } catch (error) {
    console.error(`\n${red('It stopped here:')} ${error instanceof Error ? error.message : error}`)
    process.exitCode = 1
  }
}

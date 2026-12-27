// Reads Stellar's mainnet. It signs nothing and needs no key.
// Prints what the live version depends on: the tokens' rules, the pools and what a sale pays.
import { Address, Asset, Networks, contract, nativeToScVal, xdr } from '@stellar/stellar-sdk'
import { Chain, arg } from '../sdk/chain.ts'

const net = {
  name: 'mainnet', label: 'Stellar mainnet', rpc: process.env.RPC ?? 'https://mainnet.sorobanrpc.com',
  friendbot: '', passphrase: Networks.PUBLIC, explorer: null,
} as unknown as ConstructorParameters<typeof Chain>[0]
const chain = new Chain(net)
const ROUTER = 'CBQDHNBFBZYE4MKPWBSJOPIYLW4SFSXAXUTSXJN76GNKYVYPCKWC6QUK'
const USDC = new Asset('USDC', 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN')
const FUSE = 'GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC'
const TOKENS = [new Asset('USTRY', FUSE), new Asset('CETES', FUSE), new Asset('USDY', 'GAJMPX5NBOG6TQFPQGRABJEEB2YE7RFRLUKJDZAZGAD5GFX4J7TADAZ6')]
const id = (a: Asset) => a.contractId(Networks.PUBLIC)
const raw = (s: string) => Buffer.from(new Address(s).toBuffer() as Uint8Array).toString('hex')
const show = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? v.toString() : v instanceof Uint8Array ? Buffer.from(v).toString('hex') : v))
const attempt = async (name: string, job: () => Promise<unknown>) => {
  try { console.log(name, show(await job())) } catch (e) { console.log(name, 'FAILED', String((e as Error).message).slice(0, 200)) }
}

const latest = await chain.server.getLatestLedger()
console.log('ledger', latest.sequence, 'protocol', latest.protocolVersion)
for (const a of [USDC, TOKENS[0]!, TOKENS[2]!]) {
  const entry = (await chain.server.getAccountEntry(a.getIssuer()!)) as unknown as { flags: number; homeDomain: unknown; signers: unknown[] }
  const { flags } = entry, home = String(entry.homeDomain), signers = entry.signers.length
  console.log(a.getCode(), id(a), 'issuer', { home, signers, required: !!(flags & 1), revocable: !!(flags & 2), immutable: !!(flags & 4), clawback: !!(flags & 8) })
}
const usdc = id(USDC)
let first = ''
for (const a of TOKENS) {
  const token = id(a)
  const pair = [token, usdc].sort((x, y) => (raw(x) < raw(y) ? -1 : 1))
  console.log('\n==', a.getCode(), token)
  const pools = await chain.read<Record<string, string> | Map<Uint8Array, string>>(ROUTER, 'get_pools', xdr.ScVal.scvVec(pair.map((p) => arg.address(p))))
  for (const pool of pools instanceof Map ? pools.values() : Object.values(pools)) {
    first ||= pool
    console.log('pool', pool)
    await attempt(' type', () => chain.read(pool, 'pool_type'))
    await attempt(' tokens', () => chain.read(pool, 'get_tokens'))
    await attempt(' reserves', () => chain.read(pool, 'get_reserves'))
    await attempt(' fee', () => chain.read(pool, 'get_fee_fraction'))
    await attempt(' killed swap', () => chain.read(pool, 'get_is_killed_swap'))
    const i = pair.indexOf(token)
    const u128 = (n: bigint) => nativeToScVal(n, { type: 'u128' })
    for (const dollars of [1n, 100n, 500n, 1000n, 5000n, 20000n]) {
      await attempt(`  tokens needed for $${dollars}`, () => chain.read(pool, 'estimate_swap_strict_receive', arg.u32(i), arg.u32(1 - i), u128(dollars * 10_000_000n)))
    }
  }
}
const spec = (await contract.Client.from({ contractId: first, networkPassphrase: Networks.PUBLIC, rpcUrl: net.rpc })).spec
console.log('\npool functions', spec.funcs().map((f) => `${f.name}(${f.inputs.map((i) => String(i.name)).join(',')})`).join(' '))
for (const [name, token] of [['deJTRSY', 'CBI7UCH5KGSVQRO5H4SUCZUTZABCITZLRHQQZTWL2TK4RZ72TAR6IHRV'], ['deJAAA', 'CC64WBDGS6QQP22QTTIACYIXT3WF7BBQEYOQPLTP7GTKYY7PZ74QYGSL']] as const) {
  console.log('\n==', name)
  await attempt('decimals', () => chain.read(token, 'decimals'))
  await attempt('functions', async () => (await contract.Client.from({ contractId: token, networkPassphrase: Networks.PUBLIC, rpcUrl: net.rpc })).spec.funcs().map((f) => String(f.name)))
}
const SUSHI = 'CDMJRRH5MAJLB7T5SQAWQOOL7UJ3BABGTURSVKIE6AEDSXESDDJIBVCT'
await attempt('sushi deJTRSY held', () => chain.read('CBI7UCH5KGSVQRO5H4SUCZUTZABCITZLRHQQZTWL2TK4RZ72TAR6IHRV', 'balance', arg.address(SUSHI)))
await attempt('sushi USDC held', () => chain.read(usdc, 'balance', arg.address(SUSHI)))
await attempt('sushi functions', async () => (await contract.Client.from({ contractId: SUSHI, networkPassphrase: Networks.PUBLIC, rpcUrl: net.rpc })).spec.funcs().map((f) => `${f.name}(${f.inputs.map((i) => String(i.name)).join(',')})`))
for (const a of TOKENS) await attempt(`holders of ${a.getCode()} that can take USDC`, async () => {
  const page = await fetch(`https://horizon.stellar.org/accounts?asset=${a.getCode()}:${a.getIssuer()}&limit=100`).then((r) => r.json()) as { _embedded: { records: { id: string; balances: { asset_code?: string; asset_issuer?: string; balance: string }[] }[] } }
  return page._embedded.records.filter((r) => r.balances.some((b) => b.asset_code === 'USDC' && b.asset_issuer === USDC.getIssuer()))
    .map((r) => [r.id, r.balances.find((b) => b.asset_code === a.getCode())!.balance] as const).sort((x, y) => Number(y[1]) - Number(x[1])).slice(0, 3)
})

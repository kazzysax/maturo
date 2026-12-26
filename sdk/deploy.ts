import { Address, Asset, Keypair, Operation, StrKey, hash } from '@stellar/stellar-sdk'
import { Chain, arg } from './chain.ts'
import type { Deployment, Network } from './networks.ts'
import { DOLLAR_CODE } from './cards.ts'

export interface DeployOptions {
  /** How long one fund day lasts, in seconds. */
  daySecs: number
  rateBps: number
  /** Fund days from asking for cash to getting it. */
  payoutDays: number
  refereeDays: number
}

/** Fast enough for the command line to play every story in a few minutes. */
export const DEMO: DeployOptions = {
  daySecs: 4,
  rateBps: 375,
  payoutDays: 1,
  refereeDays: 14,
}

/** A little slower, so a person has time to press the buttons. */
export const WEB: DeployOptions = { ...DEMO, daySecs: 10 }

/** Puts a test dollar, the stand-in fund and the card contract on a test network. */
export async function deploy(
  net: Network,
  admin: Keypair,
  wasm: { fund: Uint8Array; cards: Uint8Array },
  options: DeployOptions,
  log: (what: string, hash: string) => void = () => {},
): Promise<Deployment> {
  const chain = new Chain(net)
  const transactions: Deployment['transactions'] = []
  const step = async <T>(what: string, job: Promise<{ hash: string; value: T }>) => {
    const done = await job
    transactions.push({ what, hash: done.hash })
    log(what, done.hash)
    return done.value
  }

  await chain.fund(admin.publicKey())
  const asset = new Asset(DOLLAR_CODE, admin.publicKey())
  const dollar = asset.contractId(net.passphrase)
  await step(
    'Create the test dollar',
    chain.send(admin, Operation.createStellarAssetContract({ asset })),
  )

  const make = async (name: string, code: Uint8Array, args: ReturnType<typeof arg.u64>[]) => {
    const upload = Operation.uploadContractWasm({ wasm: code as never })
    await step(`Upload the ${name} code`, chain.send(admin, upload))
    const create = Operation.createCustomContract({
      address: new Address(admin.publicKey()),
      wasmHash: hash(code as never),
      constructorArgs: args,
      salt: crypto.getRandomValues(new Uint8Array(32)) as never,
    })
    return step(`Create the ${name}`, chain.send<string>(admin, create))
  }

  const fund = await make('stand-in fund', wasm.fund, [
    arg.address(admin.publicKey()),
    arg.address(dollar),
    arg.u64(options.daySecs),
    arg.i128(BigInt(options.rateBps)),
    arg.u64(options.payoutDays),
  ])
  await step(
    'Let the fund mint test dollars',
    chain.call(admin, dollar, 'set_admin', arg.address(fund)),
  )
  const cards = await make('card contract', wasm.cards, [
    arg.address(fund),
    arg.address(dollar),
    arg.u64(options.daySecs),
    arg.u64(options.refereeDays),
  ])
  await step(
    'Approve the card contract as a fund holder',
    chain.call(admin, fund, 'approve_holder', arg.address(cards), arg.bool(true)),
  )
  if (!StrKey.isValidContract(cards)) throw new Error('The card contract has no address.')

  return {
    network: net.name,
    deployedAt: new Date().toISOString(),
    issuer: admin.publicKey(),
    dollar,
    fund,
    cards,
    daySecs: options.daySecs,
    wasm: { fund: hex(hash(wasm.fund as never)), cards: hex(hash(wasm.cards as never)) },
    transactions,
  }
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

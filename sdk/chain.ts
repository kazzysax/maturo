import {
  Account,
  Address,
  type Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  type xdr,
} from '@stellar/stellar-sdk'
import type { Network } from './networks.ts'

export interface Receipt<T = unknown> {
  hash: string
  value: T
}

/** A contract said no. `code` is the number from its error list. */
export class ContractError extends Error {
  code: number | null
  constructor(message: string, code: number | null) {
    super(message)
    this.name = 'ContractError'
    this.code = code
  }
}

/** The dry run passed and the real run did not, because the chain moved in between. */
class Overtaken extends ContractError {}

const TIMEOUT_SECS = 60
const POLL = { attempts: 60, sleepStrategy: () => 1000 }

/** Builds, signs and sends transactions, and waits until the network has confirmed them. */
export class Chain {
  readonly net: Network
  readonly server: rpc.Server
  /** One account's transactions must go one after the other. */
  private queues = new Map<string, Promise<unknown>>()

  constructor(net: Network) {
    this.net = net
    this.server = new rpc.Server(net.rpc, { allowHttp: net.rpc.startsWith('http://') })
  }

  /** Creates a test account with test XLM. Safe to call again. */
  async fund(address: string): Promise<void> {
    for (let tries = 0; tries < 5; tries += 1) {
      const res = await fetch(`${this.net.friendbot}?addr=${encodeURIComponent(address)}`)
      if (res.ok) return
      // It answers 400 when the account already exists, and 5xx when it is busy.
      const exists = await this.server.getAccount(address).then(
        () => true,
        () => false,
      )
      if (exists) return
      await new Promise((done) => setTimeout(done, 1500 * (tries + 1)))
    }
    throw new Error('The test faucet is busy. Try again in a minute.')
  }

  /** Reads from a contract. No signature and no fee. */
  async read<T>(contract: string, method: string, ...args: xdr.ScVal[]): Promise<T> {
    // Reading needs a source account in the envelope, but it does not have to exist.
    const source = new Account(Keypair.random().publicKey(), '0')
    const tx = this.builder(source)
      .addOperation(new Contract(contract).call(method, ...args))
      .setTimeout(TIMEOUT_SECS)
      .build()
    const sim = await this.server.simulateTransaction(tx)
    if (rpc.Api.isSimulationError(sim)) throw contractError(sim.error)
    return scValToNative(sim.result!.retval) as T
  }

  call<T>(signer: Keypair, contract: string, method: string, ...args: xdr.ScVal[]) {
    return this.send<T>(signer, new Contract(contract).call(method, ...args))
  }

  /** Lets a classic account receive an asset. */
  trust(signer: Keypair, asset: Asset) {
    return this.sendClassic(signer, Operation.changeTrust({ asset }))
  }

  /** Sends one contract operation and returns what the contract returned. */
  send<T>(signer: Keypair, op: xdr.Operation): Promise<Receipt<T>> {
    return this.inTurn(signer, async () => {
      for (let tries = 1; ; tries += 1) {
        try {
          return await this.once<T>(signer, op)
        } catch (error) {
          // Someone else's step landed between the dry run and the real run, such as a
          // card issued at the same moment. Nothing happened, so a fresh try is safe.
          if (!(error instanceof Overtaken) || tries >= 8) throw error
          await new Promise((done) => setTimeout(done, Math.random() * 1500 * tries))
        }
      }
    })
  }

  private async once<T>(signer: Keypair, op: xdr.Operation): Promise<Receipt<T>> {
    const source = await this.server.getAccount(signer.publicKey())
    const draft = this.builder(source).addOperation(op).setTimeout(TIMEOUT_SECS).build()
    const sim = await this.server.simulateTransaction(draft)
    if (rpc.Api.isSimulationError(sim)) throw contractError(sim.error)
    const tx = rpc.assembleTransaction(draft, sim).build()
    return this.submit<T>(tx, signer)
  }

  private sendClassic(signer: Keypair, op: xdr.Operation) {
    return this.inTurn(signer, async () => {
      const source = await this.server.getAccount(signer.publicKey())
      const tx = this.builder(source).addOperation(op).setTimeout(TIMEOUT_SECS).build()
      return this.submit<void>(tx, signer)
    })
  }

  private builder(source: ConstructorParameters<typeof TransactionBuilder>[0]) {
    return new TransactionBuilder(source, {
      fee: String(Number(BASE_FEE) * 100),
      networkPassphrase: this.net.passphrase,
    })
  }

  private async submit<T>(
    tx: ReturnType<TransactionBuilder['build']>,
    signer: Keypair,
  ): Promise<Receipt<T>> {
    tx.sign(signer)
    const sent = await this.server.sendTransaction(tx)
    if (sent.status !== 'PENDING' && sent.status !== 'DUPLICATE') {
      throw new Error(`The network did not accept the transaction (${sent.status}). Try again.`)
    }
    const done = await this.server.pollTransaction(sent.hash, POLL)
    if (done.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      const value = done.returnValue ? scValToNative(done.returnValue) : undefined
      return { hash: sent.hash, value: value as T }
    }
    if (done.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Overtaken('The transaction was included, but it failed.', null)
    }
    throw new Error('The network is slow and has not confirmed it yet. Check again in a minute.')
  }

  private inTurn<T>(signer: Keypair, job: () => Promise<T>): Promise<T> {
    const key = signer.publicKey()
    const before = this.queues.get(key) ?? Promise.resolve()
    const next = before.catch(() => undefined).then(job)
    this.queues.set(key, next)
    return next
  }
}

function contractError(detail: string): ContractError {
  const match = /Error\(Contract, #(\d+)\)/.exec(detail)
  const code = match ? Number(match[1]) : null
  return new ContractError(detail.split('\n')[0] ?? detail, code)
}

export const arg = {
  address: (value: string): xdr.ScVal => new Address(value).toScVal(),
  i128: (value: bigint): xdr.ScVal => nativeToScVal(value, { type: 'i128' }),
  u64: (value: bigint | number): xdr.ScVal => nativeToScVal(BigInt(value), { type: 'u64' }),
  u32: (value: number): xdr.ScVal => nativeToScVal(value, { type: 'u32' }),
  bool: (value: boolean): xdr.ScVal => nativeToScVal(value),
  bytes: (value: Uint8Array): xdr.ScVal => nativeToScVal(value, { type: 'bytes' }),
  /** A contract struct: a map whose keys are symbols in alphabetical order. */
  struct: (fields: Record<string, xdr.ScVal>): xdr.ScVal => {
    const names = Object.keys(fields).sort()
    return nativeToScVal(
      Object.fromEntries(names.map((name) => [name, fields[name]])),
      { type: Object.fromEntries(names.map((name) => [name, ['symbol', null]])) },
    )
  },
}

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

/** A wallet that keeps its own key and only hands back signed transactions. */
export interface Wallet {
  publicKey(): string
  signXdr(xdr: string, passphrase: string): Promise<string>
}
export type Signer = Keypair | Wallet
const isWallet = (signer: Signer): signer is Wallet => 'signXdr' in signer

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
/** A person needs time to read what their wallet shows them. */
const WALLET_TIMEOUT_SECS = 300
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
    if (!this.net.friendbot) throw new Error('There is no test money on this network.')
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

  call<T>(signer: Signer, contract: string, method: string, ...args: xdr.ScVal[]) {
    return this.send<T>(signer, new Contract(contract).call(method, ...args))
  }

  /** Lets a classic account receive an asset. */
  trust(signer: Signer, asset: Asset) {
    return this.sendClassic(signer, Operation.changeTrust({ asset }))
  }

  /** Sends one contract operation and returns what the contract returned. */
  send<T>(signer: Signer, op: xdr.Operation): Promise<Receipt<T>> {
    return this.inTurn(signer, async () => {
      for (let tries = 1; ; tries += 1) {
        try {
          return await this.once<T>(signer, op)
        } catch (error) {
          // Someone else's step landed between the dry run and the real run, such as a
          // card issued at the same moment. Nothing happened, so a fresh try is safe.
          // A wallet would have to ask its owner again, so that is left to them.
          if (!(error instanceof Overtaken) || tries >= 8 || isWallet(signer)) throw error
          await new Promise((done) => setTimeout(done, Math.random() * 1500 * tries))
        }
      }
    })
  }

  private async once<T>(signer: Signer, op: xdr.Operation): Promise<Receipt<T>> {
    const source = await patiently(() => this.server.getAccount(signer.publicKey()))
    const draft = this.builder(source).addOperation(op).setTimeout(timeFor(signer)).build()
    const sim = await patiently(() => this.server.simulateTransaction(draft))
    if (rpc.Api.isSimulationError(sim)) throw contractError(sim.error)
    const tx = rpc.assembleTransaction(draft, sim).build()
    return this.submit<T>(tx, signer)
  }

  private sendClassic(signer: Signer, op: xdr.Operation) {
    return this.inTurn(signer, async () => {
      const source = await this.server.getAccount(signer.publicKey())
      const tx = this.builder(source).addOperation(op).setTimeout(timeFor(signer)).build()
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
    draft: ReturnType<TransactionBuilder['build']>,
    signer: Signer,
  ): Promise<Receipt<T>> {
    const tx = await this.signed(draft, signer)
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

  private async signed(tx: ReturnType<TransactionBuilder['build']>, signer: Signer) {
    if (!isWallet(signer)) {
      tx.sign(signer)
      return tx
    }
    const xdr = await signer.signXdr(tx.toXDR(), this.net.passphrase)
    const back = TransactionBuilder.fromXDR(xdr, this.net.passphrase)
    if (hex(back.hash()) !== hex(tx.hash())) {
      throw new Error('The wallet signed something else, so nothing was sent.')
    }
    return back as typeof tx
  }

  /** What an operation would cost in stroops, without sending it. */
  async cost(address: string, op: xdr.Operation): Promise<bigint> {
    const source = await this.server.getAccount(address)
    const sim = await this.server.simulateTransaction(
      this.builder(source).addOperation(op).setTimeout(TIMEOUT_SECS).build(),
    )
    if (rpc.Api.isSimulationError(sim)) throw contractError(sim.error)
    return BigInt(sim.minResourceFee) + BigInt(BASE_FEE) * 100n
  }

  private inTurn<T>(signer: Signer, job: () => Promise<T>): Promise<T> {
    const key = signer.publicKey()
    const before = this.queues.get(key) ?? Promise.resolve()
    const next = before.catch(() => undefined).then(job)
    this.queues.set(key, next)
    return next
  }
}

/**
 * The public test server now and then drops a request, or has not yet seen a new account.
 * Nothing has been sent at this point, so asking again is safe.
 */
async function patiently<T>(ask: () => Promise<T>, tries = 4): Promise<T> {
  for (let n = 1; ; n += 1) {
    try {
      return await ask()
    } catch (error) {
      if (n >= tries) {
        if (error instanceof Error) throw error
        throw new Error('The network did not answer. Check your connection.')
      }
      await new Promise((done) => setTimeout(done, 1000 * n))
    }
  }
}

const timeFor = (signer: Signer) => (isWallet(signer) ? WALLET_TIMEOUT_SECS : TIMEOUT_SECS)
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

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
  list: (values: xdr.ScVal[]): xdr.ScVal => nativeToScVal(values),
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

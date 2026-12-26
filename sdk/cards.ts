import { Asset, type Keypair } from '@stellar/stellar-sdk'
import { Chain, ContractError, type Receipt, arg } from './chain.ts'
import type { Deployment, Network } from './networks.ts'

export const DOLLAR = 10_000_000n
export const PRICE_ONE = 1_000_000_000n
/** Tokens locked must be worth 2% more than the card. */
const CUSHION_BPS = 200n
export const DOLLAR_CODE = 'TUSD'

export const State = {
  Issued: 0,
  Signed: 1,
  Disputed: 2,
  Settling: 3,
  Paid: 4,
  Short: 5,
  Split: 6,
  Cancelled: 7,
} as const
export type State = (typeof State)[keyof typeof State]

export interface Card {
  id: number
  payer: string
  supplier: string
  referee: string
  owner: string
  amount: bigint
  owed: bigint
  /** Paid so far, by anyone. */
  paid: bigint
  due: number
  /** A later date the payer has asked for. */
  newDue: number | null
  extension: Extension
  created: number
  invoice: string
  shares: bigint
  state: State
  goodsOk: boolean
  ask: bigint | null
  order: number | null
  cash: bigint
  disputedAt: number
  splitBy: string | null
  splitAmount: bigint
}

/** How the end date may move. Both sides sign it with the rest of the card. */
export interface Extension {
  /** How many times. Zero means never. */
  times: number
  /** The most days each time. */
  days: number
  /** Added to what is owed each time, or zero. */
  fee: bigint
}

export interface Terms {
  supplier: string
  referee: string
  amount: bigint
  due: number
  /** SHA-256 of the invoice file. */
  invoice: Uint8Array
  extension: Extension
}

export interface Rules {
  daySecs: number
  refereeSecs: number
}

export interface Price {
  /** Dollars per fund token, with nine decimals. */
  value: bigint
  rateBps: number
}

/** What each refusal from the card contract means, in plain words. */
const CARD_ERRORS: Record<number, string> = {
  1: 'There is no card with that number.',
  2: 'That amount does not work here.',
  3: 'Two of the people on this card are the same.',
  4: 'Pick a later date.',
  5: 'Lock a little more. The tokens must be worth 2% more than the card can come to.',
  6: 'This invoice already backs another live card.',
  7: 'The card has moved on, so this step no longer applies.',
  8: 'It is too late for this step.',
  9: 'The key does nothing before the end date.',
  10: 'The delivery is already confirmed, so nothing can stop the card.',
  11: 'The price changed. Look at the new one first.',
  12: 'Only the people on this card can do that.',
  14: 'The date changed. Look at the new one first.',
  15: 'That is more time than the card allows.',
  16: 'The fund will not take the tokens right now. Try again later.',
}

const FUND_ERRORS: Record<number, string> = {
  1: 'The fund has not approved this wallet.',
  2: 'The fund has frozen this wallet.',
  3: 'There are not enough fund tokens.',
}

export function explain(error: unknown): string {
  if (error instanceof ContractError) {
    const known = error.code === null ? undefined : CARD_ERRORS[error.code]
    if (known) return known
    if (/trustline|balance is not sufficient|#10\)|#13\)/.test(error.message)) {
      return 'There are not enough test dollars in this wallet.'
    }
    return 'The contract refused this step.'
  }
  if (error instanceof TypeError) return 'The network did not answer. Check your connection.'
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

/** Everything a person can do, on one deployment. */
export class CardApp {
  readonly chain: Chain
  readonly at: Deployment
  readonly asset: Asset

  constructor(net: Network, at: Deployment) {
    this.chain = new Chain(net)
    this.at = at
    this.asset = new Asset(DOLLAR_CODE, at.issuer)
  }

  // ---- Getting ready ----

  /** Makes a test account that can receive test dollars. */
  async openWallet(who: Keypair) {
    await this.chain.fund(who.publicKey())
    await this.chain.trust(who, this.asset)
  }

  faucet(who: Keypair) {
    return this.chain.call<void>(who, this.at.fund, 'faucet', arg.address(who.publicKey()))
  }

  joinFund(who: Keypair) {
    return this.chain.call<void>(who, this.at.fund, 'join', arg.address(who.publicKey()))
  }

  buyFund(who: Keypair, dollars: bigint) {
    const args = [arg.address(who.publicKey()), arg.i128(dollars)]
    return this.chain.call<bigint>(who, this.at.fund, 'buy', ...args)
  }

  // ---- Cards ----

  async createCard(payer: Keypair, terms: Terms, shares: bigint) {
    const packed = arg.struct({
      supplier: arg.address(terms.supplier),
      referee: arg.address(terms.referee),
      amount: arg.i128(terms.amount),
      due: arg.u64(terms.due),
      invoice: arg.bytes(terms.invoice),
      extension: arg.struct({
        times: arg.u32(terms.extension.times),
        days: arg.u64(terms.extension.days),
        fee: arg.i128(terms.extension.fee),
      }),
    })
    const done = await this.chain.call<bigint>(
      payer,
      this.at.cards,
      'create',
      arg.address(payer.publicKey()),
      packed,
      arg.i128(shares),
    )
    return { ...done, value: Number(done.value) }
  }

  sign = (who: Keypair, id: number) => this.act(who, 'sign', id)
  withdraw = (who: Keypair, id: number) => this.act(who, 'withdraw', id)
  confirmGoods = (who: Keypair, id: number) => this.act(who, 'confirm_goods', id)
  dispute = (who: Keypair, id: number) => this.act(who, 'dispute', id)
  cancelOffer = (who: Keypair, id: number) => this.act(who, 'cancel_offer', id)
  cashOut = (who: Keypair, id: number) => this.act(who, 'cash_out', id)
  claimBack = (who: Keypair, id: number) => this.act(who, 'claim_back', id)

  offer(who: Keypair, id: number, price: bigint) {
    return this.act(who, 'offer', id, arg.i128(price))
  }

  buy(who: Keypair, id: number, price: bigint) {
    return this.act(who, 'buy', id, arg.address(who.publicKey()), arg.i128(price))
  }

  agree(who: Keypair, id: number, toSupplier: bigint) {
    return this.act(who, 'agree', id, arg.address(who.publicKey()), arg.i128(toSupplier))
  }

  decide(who: Keypair, id: number, toSupplier: bigint) {
    return this.act(who, 'decide', id, arg.i128(toSupplier))
  }

  topUp(who: Keypair, id: number, shares: bigint) {
    return this.act(who, 'top_up', id, arg.address(who.publicKey()), arg.i128(shares))
  }

  /** Pays all or part of a card. The last part unlocks every token. */
  pay(who: Keypair, id: number, amount: bigint) {
    return this.act(who, 'pay', id, arg.address(who.publicKey()), arg.i128(amount))
  }

  askDate(who: Keypair, id: number, due: number) {
    return this.act(who, 'ask_date', id, arg.u64(due))
  }

  acceptDate(who: Keypair, id: number, due: number) {
    return this.act(who, 'accept_date', id, arg.u64(due))
  }

  /** Collects cash the fund has paid out and sends it on. Anyone may. */
  async advance(who: Keypair, id: number, tries = 3): Promise<Receipt<State>> {
    try {
      return await this.chain.call<State>(who, this.at.cards, 'advance', arg.u64(id))
    } catch (error) {
      // The fund's cash can become ready between the dry run and the real run. The dry
      // run then named the wrong ledger entries, and a fresh try gets it right.
      const included = error instanceof ContractError && error.code === null
      if (!included || tries <= 1) throw error
      return this.advance(who, id, tries - 1)
    }
  }

  private act(who: Keypair, method: string, id: number, ...rest: Parameters<Chain['call']>[3][]) {
    return this.chain.call<void>(who, this.at.cards, method, arg.u64(id), ...rest)
  }

  // ---- Reading ----

  /** When the fund will have the cash for an order, in unix seconds. */
  async readyAt(order: number): Promise<number> {
    const raw = await this.chain.read<{ ready_at: bigint }>(this.at.fund, 'order', arg.u64(order))
    return Number(raw.ready_at)
  }

  async card(id: number): Promise<Card> {
    return toCard(await this.chain.read<RawCard>(this.at.cards, 'card', arg.u64(id)))
  }

  async latest(limit = 25): Promise<Card[]> {
    const top = (1n << 62n) - 1n
    const raw = await this.chain.read<RawCard[]>(
      this.at.cards,
      'page',
      arg.u64(top),
      arg.u32(limit),
    )
    return raw.map(toCard)
  }

  async rules(): Promise<Rules> {
    const raw = await this.chain.read<Record<string, bigint>>(this.at.cards, 'config')
    return {
      daySecs: Number(raw.day_secs),
      refereeSecs: Number(raw.referee_secs),
    }
  }

  async price(): Promise<Price> {
    const [value, config] = await Promise.all([
      this.chain.read<bigint>(this.at.fund, 'price'),
      this.chain.read<{ rate_bps: bigint }>(this.at.fund, 'config'),
    ])
    return { value, rateBps: Number(config.rate_bps) }
  }

  dollars(who: string) {
    return this.chain
      .read<bigint>(this.at.dollar, 'balance', arg.address(who))
      .catch(() => 0n)
  }

  tokens(who: string) {
    return this.chain.read<bigint>(this.at.fund, 'balance', arg.address(who))
  }

  /** The network's own clock, in unix seconds. */
  async now(): Promise<number> {
    const ledger = await this.chain.server.getLatestLedger()
    const closed = Number((ledger as { closeTime?: string | number }).closeTime)
    return closed || Math.floor(Date.now() / 1000)
  }
}

/** The fewest tokens a card needs, with its cushion and a hair for the price moving. */
export function tokensFor(amount: bigint, price: bigint): bigint {
  const dollars = (amount * (10_000n + CUSHION_BPS)) / 10_000n
  return (dollars * PRICE_ONE) / price + 10n
}

export const worthOf = (tokens: bigint, price: bigint) => (tokens * price) / PRICE_ONE

export async function fingerprint(data: string | ArrayBuffer): Promise<Uint8Array> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
}

export function dollarsText(units: bigint, places = 2): string {
  const scale = 10n ** BigInt(7 - places)
  const sign = units < 0n ? '-' : ''
  const rounded = ((units < 0n ? -units : units) + scale / 2n) / scale
  const base = 10n ** BigInt(places)
  const whole = (rounded / base).toLocaleString('en-US')
  return places === 0
    ? `${sign}$${whole}`
    : `${sign}$${whole}.${(rounded % base).toString().padStart(places, '0')}`
}

/** Reads "495.50" into units. Null when it is not a clean amount. */
export function parseDollars(text: string): bigint | null {
  const match = /^\s*\$?\s*(\d{1,9})(?:\.(\d{1,2}))?\s*$/.exec(text.replaceAll(',', ''))
  if (!match) return null
  return BigInt(match[1]!) * DOLLAR + BigInt((match[2] ?? '').padEnd(7, '0'))
}

interface RawCard {
  id: bigint
  payer: string
  supplier: string
  referee: string
  owner: string
  amount: bigint
  owed: bigint
  paid: bigint
  due: bigint
  new_due: bigint
  extension: { times: number; days: bigint; fee: bigint }
  created: bigint
  invoice: Uint8Array
  shares: bigint
  state: number
  goods_ok: boolean
  ask: bigint | null | undefined
  order: bigint | null | undefined
  cash: bigint
  disputed_at: bigint
  split_by: string | null | undefined
  split_amount: bigint
}

function toCard(raw: RawCard): Card {
  return {
    id: Number(raw.id),
    payer: raw.payer,
    supplier: raw.supplier,
    referee: raw.referee,
    owner: raw.owner,
    amount: raw.amount,
    owed: raw.owed,
    paid: raw.paid,
    due: Number(raw.due),
    newDue: Number(raw.new_due) || null,
    extension: {
      times: raw.extension.times,
      days: Number(raw.extension.days),
      fee: raw.extension.fee,
    },
    created: Number(raw.created),
    invoice: Array.from(raw.invoice, (b) => b.toString(16).padStart(2, '0')).join(''),
    shares: raw.shares,
    state: raw.state as State,
    goodsOk: raw.goods_ok,
    ask: raw.ask ?? null,
    order: raw.order == null ? null : Number(raw.order),
    cash: raw.cash,
    disputedAt: Number(raw.disputed_at),
    splitBy: raw.split_by ?? null,
    splitAmount: raw.split_amount,
  }
}

export { FUND_ERRORS }

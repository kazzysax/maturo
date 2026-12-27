import { Asset, Operation, Address } from '@stellar/stellar-sdk'
import { Chain, ContractError, arg, type Signer } from './chain.ts'
import { DOLLAR, PRICE_ONE, type Extension } from './cards.ts'
import type { Network, NetworkName } from './networks.ts'

/** A token the live card accepts. */
export interface LiveToken {
  code: string
  about: string
  issuer: string
  /** The Aquarius pool that sells it for USDC. */
  pool: string
  /**
   * How far below today's price the card's lowest price is set, in basis points. The same
   * share is locked on top of the card. It has to be wider when the price moves more.
   */
  cushionBps: bigint
}

export const USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN'
const ETHERFUSE = 'GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC'

/** The tokens to put on mainnet, in the order to do it. */
export const MAINNET_TOKENS: LiveToken[] = [
  {
    code: 'USTRY',
    about: 'US government debt, from Etherfuse',
    issuer: ETHERFUSE,
    pool: 'CCX2TYR4AQTPPMTZOIMP3YIBHAYLLSTXVP47PAGTL753PCQFSKV32MIA',
    cushionBps: 300n,
  },
  {
    code: 'CETES',
    about: 'Mexican government debt, from Etherfuse. Its value moves with the peso',
    issuer: ETHERFUSE,
    pool: 'CCKGQSQG5JLZBMYMB4HT6M4H7FUC3NK5C75MIHN6627LRAY5B2SYL2AD',
    cushionBps: 1_200n,
  },
  {
    code: 'USDY',
    about: 'A dollar note backed by US government debt, from Ondo',
    issuer: 'GAJMPX5NBOG6TQFPQGRABJEEB2YE7RFRLUKJDZAZGAD5GFX4J7TADAZ6',
    pool: 'CAFHLHGZXOVNCGFJ7DOXL7JDNMBCEZKDI3LS5NRQH3GXC7CSIMQZHUSM',
    cushionBps: 300n,
  },
]

/** The settings a contract starts with and keeps. Nobody can change them later. */
export const MAINNET_RULES = {
  daySecs: 86_400,
  refereeDays: 14,
  waitDays: 3,
  maxCard: 1_000n * DOLLAR,
  maxOpen: 10_000n * DOLLAR,
}
export type StartRules = typeof MAINNET_RULES

export interface LiveContract extends Omit<LiveToken, 'cushionBps'> {
  cushionBps: number
  /** The token's own contract. */
  token: string
  /** The card contract for this token. */
  cards: string
}

/** What one deployment writes to deployments/live-<network>.json. */
export interface LiveDeployment {
  network: NetworkName
  deployedAt: string
  dollar: { code: string; issuer: string; contract: string }
  wasm: string
  tokens: LiveContract[]
  /** What each transaction did, and its hash. */
  transactions: { what: string; hash: string }[]
}

export const LiveState = {
  Issued: 0,
  Signed: 1,
  Disputed: 2,
  Settling: 3,
  Paid: 4,
  Split: 5,
  Cancelled: 6,
} as const
export type LiveState = (typeof LiveState)[keyof typeof LiveState]

export interface LiveCard {
  id: number
  payer: string
  supplier: string
  referee: string
  owner: string
  amount: bigint
  owed: bigint
  paid: bigint
  due: number
  newDue: number | null
  extension: Extension
  created: number
  invoice: string
  shares: bigint
  /** The lowest price the tokens may be sold at: dollars per token, nine decimals. */
  floor: bigint
  most: bigint
  state: LiveState
  goodsOk: boolean
  ask: bigint | null
  held: bigint
  disputedAt: number
  settledAt: number
  splitBy: string | null
  splitAmount: bigint
}

export interface LiveRules {
  daySecs: number
  refereeSecs: number
  waitSecs: number
  maxCard: bigint
  maxOpen: bigint
}

export interface LiveTerms {
  supplier: string
  referee: string
  amount: bigint
  due: number
  invoice: Uint8Array
  extension: Extension
  floor: bigint
}

const ERRORS: Record<number, string> = {
  1: 'There is no card with that number.',
  2: 'That amount does not work here.',
  3: 'Two of the people on this card are the same.',
  4: 'Pick a later date.',
  5: 'Lock a little more. The price moved while you were typing.',
  6: 'This invoice already backs another live card.',
  7: 'The card has moved on, so this step no longer applies.',
  8: 'It is too late for this step.',
  9: 'It is too early for this step.',
  10: 'The delivery is already confirmed, so nothing can stop the card.',
  11: 'The price changed. Look at the new one first.',
  12: 'Only the people on this card can do that.',
  14: 'The date changed. Look at the new one first.',
  15: 'That is longer than a card allows.',
  16: 'The exchange pays less than the lowest price on the card right now, so nothing was sold.',
  17: 'That is over the limit for now. Try a smaller card.',
  18: 'This wallet can’t receive USDC yet. Add USDC to it first.',
  19: 'The tokens can still be sold for dollars. Use the key instead.',
}

export function explainLive(error: unknown): string {
  if (error instanceof ContractError) {
    const known = error.code === null ? undefined : ERRORS[error.code]
    if (known) return known
    if (/#10\)|#13\)|not sufficient|trustline/i.test(error.message)) {
      return 'There isn’t enough money in this wallet for that.'
    }
    return 'The contract refused this step, and nothing was sent.'
  }
  if (error instanceof TypeError) return 'The network did not answer. Check your connection.'
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

/** Everything a person can do with one token's cards. */
export class LiveCards {
  readonly chain: Chain
  readonly at: LiveContract
  readonly dollar: string

  constructor(chain: Chain, at: LiveContract, dollar: string) {
    this.chain = chain
    this.at = at
    this.dollar = dollar
  }

  async create(payer: Signer, terms: LiveTerms, shares: bigint) {
    const done = await this.chain.call<bigint>(
      payer,
      this.at.cards,
      'create',
      arg.address(payer.publicKey()),
      arg.struct({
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
        floor: arg.i128(terms.floor),
      }),
      arg.i128(shares),
    )
    return { ...done, value: Number(done.value) }
  }

  sign = (who: Signer, id: number) => this.act(who, 'sign', id)
  withdraw = (who: Signer, id: number) => this.act(who, 'withdraw', id)
  confirmGoods = (who: Signer, id: number) => this.act(who, 'confirm_goods', id)
  dispute = (who: Signer, id: number) => this.act(who, 'dispute', id)
  cashOut = (who: Signer, id: number) => this.act(who, 'cash_out', id)
  takeTokens = (who: Signer, id: number) => this.act(who, 'take_tokens', id)
  cancelOffer = (who: Signer, id: number) => this.act(who, 'cancel_offer', id)
  advance = (who: Signer, id: number) => this.act(who, 'advance', id)
  claimBack = (who: Signer, id: number) => this.act(who, 'claim_back', id)
  collect = (who: Signer, id: number) => this.act(who, 'collect', id)

  pay = (who: Signer, id: number, amount: bigint) =>
    this.act(who, 'pay', id, arg.address(who.publicKey()), arg.i128(amount))
  askDate = (who: Signer, id: number, due: number) => this.act(who, 'ask_date', id, arg.u64(due))
  acceptDate = (who: Signer, id: number, due: number) =>
    this.act(who, 'accept_date', id, arg.u64(due))
  offer = (who: Signer, id: number, price: bigint) => this.act(who, 'offer', id, arg.i128(price))
  buy = (who: Signer, id: number, price: bigint) =>
    this.act(who, 'buy', id, arg.address(who.publicKey()), arg.i128(price))
  agree = (who: Signer, id: number, toSupplier: bigint) =>
    this.act(who, 'agree', id, arg.address(who.publicKey()), arg.i128(toSupplier))
  decide = (who: Signer, id: number, toSupplier: bigint) =>
    this.act(who, 'decide', id, arg.i128(toSupplier))

  private act(who: Signer, method: string, id: number, ...rest: Parameters<Chain['call']>[3][]) {
    return this.chain.call<void>(who, this.at.cards, method, arg.u64(id), ...rest)
  }

  async card(id: number): Promise<LiveCard> {
    return toCard(await this.chain.read<RawCard>(this.at.cards, 'card', arg.u64(id)))
  }

  async latest(limit = 25): Promise<LiveCard[]> {
    const args = [arg.u64((1n << 62n) - 1n), arg.u32(limit)]
    return (await this.chain.read<RawCard[]>(this.at.cards, 'page', ...args)).map(toCard)
  }

  async rules(): Promise<LiveRules> {
    const raw = await this.chain.read<Record<string, bigint>>(this.at.cards, 'config')
    return {
      daySecs: Number(raw.day_secs),
      refereeSecs: Number(raw.referee_secs),
      waitSecs: Number(raw.wait_secs),
      maxCard: raw.max_card!,
      maxOpen: raw.max_open!,
    }
  }

  openTotal = () => this.chain.read<bigint>(this.at.cards, 'open_total')

  /** Tokens it takes to get this many dollars right now, or null if the pool can't. */
  async quote(dollars: bigint): Promise<bigint | null> {
    return (await this.chain.read<bigint | null>(this.at.cards, 'quote', arg.i128(dollars))) ?? null
  }

  tokens = (who: string) => this.balance(this.at.token, who)
  dollars = (who: string) => this.balance(this.dollar, who)

  /** Null when the wallet has no trustline, so it can't hold the asset. */
  private balance(asset: string, who: string): Promise<bigint | null> {
    return this.chain.read<bigint>(asset, 'balance', arg.address(who)).catch((error: unknown) => {
      if (error instanceof ContractError) return null
      throw error
    })
  }
}

/** The lowest price to sign, and the tokens to lock, for a card that can come to `most`. */
export function guarantee(most: bigint, quoted: { dollars: bigint; tokens: bigint }, cushion: bigint) {
  const today = (quoted.dollars * PRICE_ONE) / quoted.tokens
  const floor = (today * (10_000n - cushion)) / 10_000n
  return { today, floor, shares: (most * PRICE_ONE + floor - 1n) / floor }
}

// ---- Putting it on a network ----

export const uploadOp = (wasm: Uint8Array) => Operation.uploadContractWasm({ wasm })

/** Makes the card contract for one token. The signer pays the fee and keeps no power. */
export function createOp(
  from: string,
  wasmHash: string,
  token: { token: string; pool: string },
  dollar: string,
  rules: StartRules,
) {
  return Operation.createCustomContract({
    address: new Address(from),
    wasmHash: Uint8Array.from(wasmHash.match(/../g)!, (pair) => parseInt(pair, 16)),
    salt: crypto.getRandomValues(new Uint8Array(32)),
    constructorArgs: [
      arg.address(token.token),
      arg.address(dollar),
      arg.address(token.pool),
      arg.u64(rules.daySecs),
      arg.u64(rules.refereeDays),
      arg.u64(rules.waitDays),
      arg.i128(rules.maxCard),
      arg.i128(rules.maxOpen),
    ],
  })
}

export const contractOf = (net: Network, code: string, issuer: string) =>
  new Asset(code, issuer).contractId(net.passphrase)

interface RawCard {
  [name: string]: unknown
  extension: { times: number; days: bigint; fee: bigint }
  invoice: Uint8Array
}

function toCard(raw: RawCard): LiveCard {
  const big = (name: string) => raw[name] as bigint
  return {
    id: Number(raw.id),
    payer: raw.payer as string,
    supplier: raw.supplier as string,
    referee: raw.referee as string,
    owner: raw.owner as string,
    amount: big('amount'),
    owed: big('owed'),
    paid: big('paid'),
    due: Number(raw.due),
    newDue: Number(raw.new_due) || null,
    extension: {
      times: raw.extension.times,
      days: Number(raw.extension.days),
      fee: raw.extension.fee,
    },
    created: Number(raw.created),
    invoice: Array.from(raw.invoice, (b) => b.toString(16).padStart(2, '0')).join(''),
    shares: big('shares'),
    floor: big('floor'),
    most: big('most'),
    state: raw.state as LiveState,
    goodsOk: raw.goods_ok as boolean,
    ask: (raw.ask as bigint | null | undefined) ?? null,
    held: big('held'),
    disputedAt: Number(raw.disputed_at),
    settledAt: Number(raw.settled_at),
    splitBy: (raw.split_by as string | null | undefined) ?? null,
    splitAmount: big('split_amount'),
  }
}


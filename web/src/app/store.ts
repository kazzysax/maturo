import { Keypair } from '@stellar/stellar-sdk'
import { useSyncExternalStore } from 'react'
import { NETWORKS, type Deployment, type NetworkName } from '../../../sdk/networks.ts'
import { DOLLAR, State, CardApp, explain, type Card, type Price, type Rules } from '../../../sdk/cards.ts'
import { nextMove } from './rules.ts'

export const ROLES = ['payer', 'supplier', 'buyer', 'referee'] as const
export type Role = (typeof ROLES)[number]

export const PEOPLE: Record<Role, { name: string; short: string; job: string }> = {
  payer: { name: 'Ada’s Pharmacy', short: 'Ada', job: 'needs the goods' },
  supplier: { name: 'Udi Medical Supply', short: 'Udi', job: 'has the goods' },
  buyer: { name: 'Chidi', short: 'Chidi', job: 'buys unpaid cards' },
  referee: { name: 'Ngozi', short: 'Ngozi', job: 'settles disputes' },
}

const chosen = (import.meta.env.VITE_NETWORK ?? 'testnet') as NetworkName
export const network = NETWORKS[chosen] ?? NETWORKS.testnet
const files = import.meta.glob<Deployment>('../../../deployments/*.json', {
  eager: true,
  import: 'default',
})
export const deployment = files[`../../../deployments/${network.name}.json`] ?? null

export interface Entry {
  card: number
  who: string
  what: string
  hash: string
  at: number
}

interface Snapshot {
  /** Test wallets: not made yet, being made, or ready. */
  stage: 'new' | 'opening' | 'ready'
  opened: string[]
  cards: Card[]
  loaded: boolean
  price: Price | null
  /** When `price` was read, on the network's clock. */
  priceAt: number
  rules: Rules | null
  money: Record<Role, { dollars: bigint; tokens: bigint }>
  /** Label of the step that is waiting for the network. */
  busy: string | null
  problem: string | null
  notice: { text: string; hash?: string } | null
  history: Entry[]
  offline: boolean
}

type Wallets = Record<Role | 'helper', Keypair>

const nothing = { dollars: 0n, tokens: 0n }
let state: Snapshot = {
  stage: 'new',
  opened: [],
  cards: [],
  loaded: false,
  price: null,
  priceAt: 0,
  rules: null,
  money: { payer: nothing, supplier: nothing, buyer: nothing, referee: nothing },
  busy: null,
  problem: null,
  notice: null,
  history: [],
  offline: false,
}

const listeners = new Set<() => void>()
const set = (part: Partial<Snapshot>) => {
  state = { ...state, ...part }
  listeners.forEach((tell) => tell())
}
export const useStore = () =>
  useSyncExternalStore(
    (tell) => {
      listeners.add(tell)
      return () => listeners.delete(tell)
    },
    () => state,
  )

export const app = deployment ? new CardApp(network, deployment) : null
const slot = `cards:${network.name}:${deployment?.cards ?? 'none'}`
let wallets: Wallets | null = null
/** Network time minus this computer's time, in seconds. */
let skew = 0

export const now = () => Date.now() / 1000 + skew
export const keyOf = (role: Role) => wallets![role]
export const addressOf = (role: Role) => wallets?.[role].publicKey() ?? ''
export const roleOf = (address: string): Role | null =>
  ROLES.find((role) => addressOf(role) === address) ?? null
export const nameOf = (address: string) => {
  const role = roleOf(address)
  return role ? PEOPLE[role].name : `${address.slice(0, 4)}…${address.slice(-4)}`
}

// ---- Test wallets. They live in this browser and hold nothing of value ----

function recall(): Wallets | null {
  try {
    const saved = JSON.parse(localStorage.getItem(slot) ?? 'null') as Record<string, string> | null
    if (!saved) return null
    return Object.fromEntries(
      Object.entries(saved).map(([role, secret]) => [role, Keypair.fromSecret(secret)]),
    ) as Wallets
  } catch {
    return null
  }
}

function remember(made: Wallets) {
  const secrets = Object.entries(made).map(([role, key]) => [role, key.secret()])
  localStorage.setItem(slot, JSON.stringify(Object.fromEntries(secrets)))
}

export async function openWallets() {
  if (!app || state.stage === 'opening') return
  set({ stage: 'opening', opened: [], problem: null })
  try {
    const made = Object.fromEntries(
      [...ROLES, 'helper' as const].map((role) => [role, Keypair.random()]),
    ) as Wallets
    const done = (what: string) => set({ opened: [...state.opened, what] })
    await Promise.all([
      ...ROLES.map((role) => app.openWallet(made[role])),
      app.chain.fund(made.helper.publicKey()),
    ])
    done('wallets')
    await Promise.all([app.joinFund(made.payer), app.faucet(made.buyer)])
    done('approved')
    await app.faucet(made.payer)
    await app.faucet(made.payer)
    await app.buyFund(made.payer, 2_000n * DOLLAR)
    done('fund')
    wallets = made
    remember(made)
    set({ stage: 'ready' })
    await refresh()
  } catch (error) {
    set({ stage: 'new', problem: explain(error) })
  }
}

export function startOver() {
  localStorage.removeItem(slot)
  localStorage.removeItem(`${slot}:history`)
  wallets = null
  set({ stage: 'new', cards: [], history: [], loaded: false, notice: null, problem: null })
}

// ---- Keeping up with the network ----

let reading = 0
/** Reads everything again. A `fresh` read starts at once and outranks one under way. */
export async function refresh(fresh = false) {
  if (!app || !wallets || (reading && !fresh)) return
  const mineOnly = Date.now()
  reading = mineOnly
  try {
    const mine = new Set(ROLES.map(addressOf))
    const [clock, cards, price, rules, ...money] = await Promise.all([
      app.now(),
      app.latest(),
      app.price(),
      state.rules ?? app.rules(),
      ...ROLES.map(async (role) => {
        const who = addressOf(role)
        const tokens = role === 'payer' ? app.tokens(who) : Promise.resolve(0n)
        return { dollars: await app.dollars(who), tokens: await tokens }
      }),
    ])
    if (reading !== mineOnly) return
    // A ledger is a few seconds old when we see it, so only ever move the clock forward.
    skew = Math.max(skew === 0 ? -Infinity : skew, clock - Date.now() / 1000)
    const ours = cards.filter((card) => mine.has(card.payer))
    announce(state.cards, ours)
    set({
      cards: ours,
      price,
      priceAt: clock,
      rules,
      loaded: true,
      offline: false,
      money: Object.fromEntries(ROLES.map((role, i) => [role, money[i]])) as Snapshot['money'],
    })
  } catch {
    set({ offline: true })
  } finally {
    if (reading === mineOnly) reading = 0
  }
}

function announce(before: Card[], after: Card[]) {
  for (const card of after) {
    const old = before.find((b) => b.id === card.id)
    if (!old || old.state === card.state || state.busy) continue
    if (card.state === State.Paid) {
      set({ notice: { text: `Card ${card.id} is paid. ${nameOf(card.owner)} has the money.` } })
    }
  }
}

/** Anyone may carry the fund's cash over, so this page does it with a wallet of its own. */
let moving = false
async function keepMoving() {
  if (!app || !wallets || !state.rules || moving) return
  const card = state.cards.find((c) => nextMove(c, state.rules!, now()))
  if (!card) return
  moving = true
  try {
    if (card.order !== null && (await app.readyAt(card.order)) > now()) return
    const what = nextMove(card, state.rules, now())!
    const done = await app.advance(wallets.helper, card.id)
    log({ card: card.id, who: 'This page', what, hash: done.hash, at: Date.now() })
    await refresh(true)
  } catch {
    // Someone else may have moved it first. The next look will tell.
  } finally {
    moving = false
  }
}

export function watch() {
  if (!wallets && app) {
    wallets = recall()
    if (wallets) {
      const history = JSON.parse(localStorage.getItem(`${slot}:history`) ?? '[]') as Entry[]
      set({ stage: 'ready', history })
    }
  }
  void refresh()
  const timer = setInterval(() => {
    if (document.hidden) return
    void refresh().then(keepMoving)
  }, 2500)
  return () => clearInterval(timer)
}

// ---- Doing things ----

function log(entry: Entry) {
  const history = [entry, ...state.history].slice(0, 200)
  set({ history })
  localStorage.setItem(`${slot}:history`, JSON.stringify(history))
}

/** Runs one step, shows it while it waits, and records it once the network confirms. */
export async function act(
  role: Role,
  label: string,
  done: string,
  job: (key: Keypair) => Promise<{ hash: string; value: unknown }>,
  card?: number,
): Promise<unknown> {
  if (state.busy) return undefined
  set({ busy: label, problem: null, notice: null })
  try {
    const result = await job(keyOf(role))
    const id = card ?? Number(result.value)
    log({ card: id, who: PEOPLE[role].name, what: done, hash: result.hash, at: Date.now() })
    set({ notice: { text: `${done}.`, hash: result.hash } })
    await refresh(true)
    return result.value ?? true
  } catch (error) {
    set({ problem: explain(error) })
    return undefined
  } finally {
    set({ busy: null })
  }
}

/** Ada's own sales, so that she can pay. On a real network this is just her income. */
export async function takeSales() {
  if (state.busy) return
  set({ busy: 'Taking in some sales', problem: null, notice: null })
  try {
    await app!.faucet(keyOf('payer'))
    set({ notice: { text: 'Ada’s Pharmacy made $1,000 in sales.' } })
    await refresh(true)
  } catch (error) {
    set({ problem: explain(error) })
  } finally {
    set({ busy: null })
  }
}

export const dismiss = () => set({ notice: null, problem: null })

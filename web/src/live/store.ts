import { useSyncExternalStore } from 'react'
import { Asset } from '@stellar/stellar-sdk'
import { Chain, arg, type Receipt, type Signer } from '../../../sdk/chain.ts'
import { DOLLAR } from '../../../sdk/cards.ts'
import {
  LiveCards,
  explainLive,
  type LiveCard,
  type LiveContract,
  type LiveDeployment,
  type LiveRules,
} from '../../../sdk/live.ts'
import { NETWORKS, type NetworkName } from '../../../sdk/networks.ts'
import { connectFreighter, hasTestWallet, testWallet, watchFreighter } from './wallet.ts'

const chosen = (import.meta.env.VITE_LIVE_NETWORK ?? 'mainnet') as NetworkName
export const network = NETWORKS[chosen] ?? NETWORKS.mainnet
const files = import.meta.glob<LiveDeployment>('../../../deployments/live-*.json', {
  eager: true,
  import: 'default',
})
export const deployment = files[`../../../deployments/live-${network.name}.json`] ?? null
export const chain = new Chain(network)

/** One token: its cards, its limits, its price and what this wallet holds of it. */
export interface Pile {
  at: LiveContract
  app: LiveCards
  cards: LiveCard[]
  rules: LiveRules
  open: bigint
  /** Tokens it takes to get $500 today. Null when the exchange can't say. */
  for500: bigint | null
  /** Null when this wallet can't hold the token. */
  mine: bigint | null
}

export interface Entry {
  code: string
  card: number
  what: string
  hash: string
}

interface Snapshot {
  me: Signer | null
  connecting: boolean
  piles: Pile[] | null
  dollars: bigint | null
  busy: string | null
  problem: string | null
  notice: { text: string; hash?: string } | null
  offline: boolean
  history: Entry[]
}

const HISTORY = `live-history:${network.name}`
let state: Snapshot = {
  me: null,
  connecting: false,
  piles: null,
  dollars: null,
  busy: null,
  problem: null,
  notice: null,
  offline: false,
  history: JSON.parse(localStorage.getItem(HISTORY) ?? '[]') as Entry[],
}
const listeners = new Set<() => void>()
const set = (part: Partial<Snapshot>) => {
  state = { ...state, ...part }
  listeners.forEach((tell) => tell())
}
export const useLive = () =>
  useSyncExternalStore(
    (tell) => {
      listeners.add(tell)
      return () => listeners.delete(tell)
    },
    () => state,
  )

/** Network time minus this computer's time, in seconds. */
let skew = 0
export const now = () => Date.now() / 1000 + skew
export const dismiss = () => set({ notice: null, problem: null })

const apps = (deployment?.tokens ?? []).map(
  (at) => new LiveCards(chain, at, deployment!.dollar.contract),
)
/** Limits never change, so they are read once. */
const limits = new Map<string, LiveRules>()

async function readPile(app: LiveCards, who: string | null): Promise<Pile> {
  const code = app.at.code
  if (!limits.has(code)) limits.set(code, await app.rules())
  const [cards, open, for500, mine] = await Promise.all([
    app.latest(),
    app.openTotal(),
    app.quote(500n * DOLLAR),
    who ? app.tokens(who) : null,
  ])
  return { at: app.at, app, cards, open, for500, mine, rules: limits.get(code)! }
}

export async function refresh() {
  const who = state.me?.publicKey() ?? null
  try {
    const [ledger, dollars, ...piles] = await Promise.all([
      chain.server.getLatestLedger(),
      who && apps[0] ? apps[0].dollars(who) : null,
      ...apps.map((app) => readPile(app, who)),
    ])
    const closed = Number((ledger as { closeTime?: string | number }).closeTime)
    if (closed) skew = closed - Date.now() / 1000
    // The wallet may have changed while this was being read.
    if ((state.me?.publicKey() ?? null) === who) set({ piles, dollars, offline: false })
  } catch {
    set({ offline: true })
  }
}

export function watch() {
  if (!deployment) return
  void refresh()
  const timer = setInterval(() => void refresh(), 6000)
  if (network.name !== 'mainnet' && hasTestWallet()) void connectTest()
  return () => clearInterval(timer)
}

let stopWatching: (() => void) | null = null

async function use(find: () => Promise<Signer>) {
  set({ connecting: true, problem: null })
  try {
    set({ me: await find(), dollars: null, piles: null })
    await refresh()
  } catch (error) {
    set({ problem: explainLive(error) })
  }
  set({ connecting: false })
}

export async function connect() {
  await use(() => connectFreighter(network))
  stopWatching?.()
  if (state.me) stopWatching = watchFreighter(state.me.publicKey(), () => void connect())
}

/** Test networks only: a wallet with test money, so every side can be tried. */
export const connectTest = () =>
  use(() =>
    testWallet(chain, async (who) => {
      await chain.fund(who.publicKey())
      for (const { code, issuer } of [deployment!.dollar, ...deployment!.tokens]) {
        await chain.trust(who, new Asset(code, issuer))
      }
      const { pool } = deployment!.tokens[0]!
      await chain.call(who, pool, 'faucet', arg.address(who.publicKey()))
    }),
  )

export function disconnect() {
  stopWatching?.()
  set({ me: null, dollars: null })
}

/** Runs one signed step, and says how it went. */
export async function act<T>(
  busy: string,
  done: string,
  job: (who: Signer) => Promise<Receipt<T>>,
  about: { code: string; card?: number },
): Promise<T | undefined> {
  if (!state.me || state.busy) return
  set({ busy, problem: null, notice: null })
  try {
    const receipt = await job(state.me)
    const card = about.card ?? Number(receipt.value)
    const entry = { code: about.code, card, what: done, hash: receipt.hash }
    const history = [entry, ...state.history].slice(0, 200)
    localStorage.setItem(HISTORY, JSON.stringify(history))
    set({ history, notice: { text: done, hash: receipt.hash } })
    await refresh()
    return receipt.value
  } catch (error) {
    set({ problem: explainLive(error) })
  } finally {
    set({ busy: null })
  }
}

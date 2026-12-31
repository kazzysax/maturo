// The connected wallet, and what the network says about it. Nothing here holds a key.
import { useSyncExternalStore } from 'react'
import { Asset, StrKey, hash } from '@stellar/stellar-sdk'
import { ContractError, arg, type Receipt, type Signer, type Wallet } from '../../../sdk/chain.ts'
import { DOLLAR, dollarsText, explain, type Card, type Price, type Rules } from '../../../sdk/cards.ts'
import type { Entry } from '../app/desk.ts'
import { app, deployment, network } from '../app/shared.ts'
import { connectFreighter, restoreFreighter, walletFor, watchFreighter } from './wallet.ts'

/**
 * The contract wants a referee on every card. Unless the payer names one, this address goes
 * there. It is made from a sentence, so nobody holds its key and nobody can ever decide.
 */
export const NO_REFEREE = StrKey.encodeEd25519PublicKey(
  hash(new TextEncoder().encode('maturo: no referee') as never),
)

export interface Account {
  exists: boolean
  xlm: bigint
  /** Null until the wallet allows test dollars. */
  dollars: bigint | null
  tokens: bigint
  approved: boolean
}

interface Session {
  status: 'off' | 'connecting' | 'on'
  address: string
  wrongNetwork: boolean
  account: Account | null
  /** Every card with this address on it, newest first. Null while the first read runs. */
  cards: Card[] | null
  /** The card being looked at, whoever it belongs to. Null: not read yet. */
  viewing: Card | null
  viewingProblem: string | null
  price: Price | null
  rules: Rules | null
  busy: string | null
  problem: string | null
  notice: { text: string; hash?: string } | null
  history: Entry[]
  offline: boolean
}

const REMEMBER = 'maturo:connected'
const HISTORY = `maturo:history:${deployment?.cards}`
const saved = <T,>(key: string, none: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? none
  } catch {
    return none
  }
}

let state: Session = {
  status: 'off',
  address: '',
  wrongNetwork: false,
  account: null,
  cards: null,
  viewing: null,
  viewingProblem: null,
  price: null,
  rules: null,
  busy: null,
  problem: null,
  notice: null,
  history: saved<Entry[]>(HISTORY, []),
  offline: false,
}
const listeners = new Set<() => void>()
const set = (part: Partial<Session>) => {
  state = { ...state, ...part }
  listeners.forEach((tell) => tell())
}
export const useSession = () =>
  useSyncExternalStore(
    (tell) => {
      listeners.add(tell)
      return () => listeners.delete(tell)
    },
    () => state,
  )

let wallet: Wallet | null = null
let skew = 0
export const now = () => Date.now() / 1000 + skew
export const dismiss = () => set({ problem: null, notice: null })
export const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`

// ---- Connecting ----

let unwatch: (() => void) | null = null

function use(next: Wallet) {
  wallet = next
  localStorage.setItem(REMEMBER, '1')
  set({ status: 'on', address: next.publicKey(), account: null, cards: null, problem: null })
  unwatch ??= watchFreighter((address, passphrase) => {
    set({ wrongNetwork: passphrase !== network.passphrase })
    if (address && wallet && address !== state.address && !state.busy) {
      use(walletFor(network, address))
      set({ notice: { text: `Switched to ${short(address)}.` } })
    }
  })
  void refresh(true)
}

export async function connect() {
  if (state.status === 'connecting') return
  set({ status: 'connecting', problem: null })
  try {
    use(await connectFreighter(network))
    set({ wrongNetwork: false })
  } catch (error) {
    set({ status: 'off', problem: explain(error) })
  }
}

export function disconnect() {
  unwatch?.()
  unwatch = null
  wallet = null
  localStorage.removeItem(REMEMBER)
  set({ status: 'off', address: '', account: null, cards: null, problem: null, notice: null })
}

let restored = false
export async function restore() {
  if (restored || !localStorage.getItem(REMEMBER)) return
  restored = true
  set({ status: 'connecting' })
  try {
    const found = await restoreFreighter(network)
    if (found) use(found)
    else set({ status: 'off' })
  } catch {
    set({ status: 'off' })
  }
}

// ---- Reading ----

const refused = (error: unknown) => {
  if (error instanceof ContractError) return null
  throw error
}

async function readAccount(who: string): Promise<Account> {
  const { chain, at } = app!
  const exists = await chain.server.getAccount(who).then(
    () => true,
    (error: unknown) => {
      if (/not found/i.test(String((error as Error)?.message ?? error))) return false
      throw error
    },
  )
  if (!exists) return { exists, xlm: 0n, dollars: null, tokens: 0n, approved: false }
  const balance = (contract: string) => chain.read<bigint>(contract, 'balance', arg.address(who))
  const [xlm, dollars, tokens, approved] = await Promise.all([
    balance(Asset.native().contractId(network.passphrase)),
    balance(at.dollar).catch(refused),
    app!.tokens(who),
    chain.read<boolean>(at.fund, 'is_approved', arg.address(who)),
  ])
  return { exists, xlm, dollars, tokens, approved }
}

const mine = (card: Card, who: string) =>
  [card.payer, card.supplier, card.owner, card.referee].includes(who)

const count = () => app!.chain.read<bigint>(app!.at.cards, 'count').then(Number)
/** Cards seen so far for this address, and the newest number looked at. */
let seen = { who: '', top: 0, ids: new Set<number>() }

/** Reads every card once, then only the new ones and the ones already known to be mine. */
async function readCards(who: string): Promise<Card[]> {
  if (seen.who !== who) seen = { who, top: 0, ids: new Set() }
  const top = await count()
  const froms: number[] = []
  for (let from = top; from > seen.top; from -= 25) froms.push(from)
  const fresh = new Map<number, Card>()
  for (let i = 0; i < froms.length; i += 4) {
    const pages = await Promise.all(froms.slice(i, i + 4).map((from) => app!.latestFrom(from)))
    for (const card of pages.flat()) if (mine(card, who)) fresh.set(card.id, card)
  }
  const known = [...seen.ids].filter((id) => !fresh.has(id))
  for (const card of await Promise.all(known.map((id) => app!.card(id)))) fresh.set(card.id, card)
  seen = { who, top, ids: new Set(fresh.keys()) }
  return [...fresh.values()].filter((card) => mine(card, who)).sort((a, b) => b.id - a.id)
}

let viewingId: number | null = null
export function view(id: number | null) {
  viewingId = id
  set({ viewing: null, viewingProblem: null })
  if (id !== null) void refresh(true)
}

let reading = 0
export async function refresh(fresh = false) {
  if (!app || (reading && !fresh)) return
  const turn = Date.now() + Math.random()
  reading = turn
  const who = state.address
  const id = viewingId
  try {
    const [clock, price, rules, account, cards, viewing] = await Promise.all([
      app.now(),
      app.price(),
      state.rules ?? app.rules(),
      who ? readAccount(who) : null,
      who ? readCards(who) : null,
      id === null
        ? null
        : app.card(id).catch((error: unknown) => {
            if (error instanceof ContractError) return 'missing' as const
            throw error
          }),
    ])
    if (reading !== turn || who !== state.address || id !== viewingId) return
    skew = Math.max(skew === 0 ? -Infinity : skew, clock - Date.now() / 1000)
    set({
      price,
      rules,
      account,
      cards,
      viewing: viewing === 'missing' ? null : viewing,
      viewingProblem:
        viewing === 'missing'
          ? `There is no card number ${id}. The link may be wrong, or the test network has been reset since it was made.`
          : null,
      offline: false,
    })
  } catch {
    if (reading === turn) set({ offline: true })
  } finally {
    if (reading === turn) reading = 0
  }
}

export function watch() {
  void restore()
  void refresh()
  const timer = setInterval(() => {
    if (!document.hidden) void refresh()
  }, 6000)
  return () => clearInterval(timer)
}

// ---- Doing ----

function log(entry: Entry) {
  const history = [entry, ...state.history].slice(0, 200)
  set({ history })
  localStorage.setItem(HISTORY, JSON.stringify(history))
}

export async function act(
  _role: string,
  label: string,
  done: string,
  job: (key: Signer) => Promise<Receipt>,
  card?: number,
): Promise<unknown> {
  if (state.busy || !wallet) return undefined
  set({ busy: `${label}. Approve it in Freighter`, problem: null, notice: null })
  try {
    const result = await job(wallet)
    const id = card ?? Number(result.value)
    // Buying makes an older card yours, so it is remembered here.
    seen.ids.add(id)
    log({ card: id, who: short(state.address), what: done, hash: result.hash, at: Date.now() })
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

type Step = [label: string, run: (who: Wallet) => Promise<Receipt | void>]

async function runSteps(plan: (have: Account) => Step[], finished: string) {
  if (state.busy || !wallet) return
  const who = wallet
  set({ busy: 'Looking at your wallet', problem: null, notice: null })
  try {
    const steps = plan(await readAccount(who.publicKey()))
    for (const [i, [label, run]] of steps.entries()) {
      set({ busy: `Step ${i + 1} of ${steps.length}: ${label}` })
      const done = await run(who)
      if (done) log({ card: 0, who: short(who.publicKey()), what: label, hash: done.hash, at: Date.now() })
    }
    set({ notice: { text: finished } })
  } catch (error) {
    set({ problem: `${explain(error)} Press the button again to carry on where it stopped.` })
  } finally {
    await refresh(true)
    set({ busy: null })
  }
}

const basics = (have: Account): Step[] => [
  ...(have.exists
    ? []
    : [['Getting test XLM for fees', (who: Wallet) => app!.chain.fund(who.publicKey())] as Step]),
  ...(have.dollars !== null
    ? []
    : [['Allow test stables (approve in Freighter)', (who: Wallet) => app!.chain.trust(who, app!.asset)] as Step]),
]

/** Enough to be paid: an account with fees, and permission to hold test dollars. */
export const getReady = () => runSteps(basics, 'Your wallet is ready to be paid.')

const faucet: Step = ['Take $1,000 test stables (approve in Freighter)', (who) => app!.faucet(who)]

export const getDollars = () =>
  runSteps((have) => [...basics(have), faucet], `You received ${dollarsText(1_000n * DOLLAR)} test stables.`)

/** Everything a payer needs: fees, test dollars, and fund tokens to lock behind a card. */
export const getTestTokens = () =>
  runSteps((have) => {
    if (have.tokens > 0n) return [...basics(have), faucet]
    const more = Math.max(0, 2 - Number((have.dollars ?? 0n) / (1_000n * DOLLAR)))
    return [
      ...basics(have),
      ...(have.approved
        ? []
        : [['Join the stand-in fund (approve in Freighter)', (who: Wallet) => app!.joinFund(who)] as Step]),
      ...Array<Step>(more).fill(faucet),
      ['Put $1,500 into the fund (approve in Freighter)', (who: Wallet) => app!.buyFund(who, 1_500n * DOLLAR)],
    ]
  }, 'Test tokens are in your wallet.')

import { createContext, useContext, type ReactNode } from 'react'
import type { Card, Price, Rules } from '../../../sdk/cards.ts'
import type { Receipt, Signer } from '../../../sdk/chain.ts'
import type { Role } from './rules.ts'

export interface Entry {
  card: number
  who: string
  what: string
  hash: string
  at: number
}

/** What the card page needs to know about whoever is looking at it. */
export interface Desk {
  /** True for a connected wallet, false for the walkthrough with made-up people. */
  live: boolean
  rules: Rules
  price: Price
  busy: string | null
  history: Entry[]
  /** Dollars this person can pay with. */
  dollars: bigint
  getDollars: { label: string; none: string; run: () => void }
  now: () => number
  /** How this person is named above the buttons. */
  you: (role: Role) => string
  /** A wallet address, as words. */
  name: (address: string) => string
  /** The two sides, as they are called in a sentence and under a signature. */
  payer: string
  supplier: string
  signers: { payer: string; supplier: string }
  /** The side the holder of this card is on. */
  holder: (card: Card) => Role | null
  referee: (card: Card) => string
  /** A length of time written on a card in contract days. */
  span: (days: number) => string
  /** A moment, as a date people read. */
  date: (unix: number) => string
  act: (
    role: Role,
    busy: string,
    done: string,
    job: (key: Signer) => Promise<Receipt>,
    card: number,
  ) => Promise<unknown>
  /** Replaces the buttons, for example until the wallet is ready. */
  gate?: ReactNode
}

export const DeskContext = createContext<Desk | null>(null)
export const useDesk = () => useContext(DeskContext)!

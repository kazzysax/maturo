import { State, dollarsText, type Card, type Rules } from '../../../sdk/cards.ts'
export type Role = 'payer' | 'supplier' | 'buyer' | 'referee'

/** What anyone may do for this card right now. Null when there is nothing. */
export function nextMove(card: Card, rules: Rules, now: number): string | null {
  if (card.order !== null) {
    return isOver(card) ? 'Sent the late cash to the payer' : 'Carried the fund’s cash over'
  }
  if (card.state === State.Settling) return 'Asked the fund for cash'
  if (card.state === State.Disputed && now >= card.disputedAt + rules.refereeSecs) {
    return 'Returned the tokens, because nobody decided'
  }
  return null
}

export const isOver = (card: Card) => card.state >= State.Paid

/** The end date has passed unpaid, and the key has not been used. */
export const keyIsOut = (card: Card, now: number) =>
  card.state === State.Signed && card.order === null && now >= card.due

export function moreTime(card: Card, span: (days: number) => string): string {
  const { times, days, fee } = card.extension
  if (times === 0) return 'None left'
  const often = times === 1 ? 'once' : `${times} times`
  return `${span(days)}, ${often}${fee > 0n ? `, ${dollarsText(fee)} each` : ''}`
}

export function statusOf(card: Card, now: number): string {
  switch (card.state) {
    case State.Issued:
      return 'Waiting for the supplier to sign'
    case State.Signed:
      if (card.order !== null) return 'Cashing out'
      if (now >= card.due) return card.ask === null ? 'The key is out' : 'For sale'
      if (card.newDue !== null) return 'More time asked for'
      return card.paid > 0n ? 'Part paid' : 'Signed'
    case State.Disputed:
      return 'Stopped'
    case State.Settling:
      return 'Settled, cash is coming'
    case State.Paid:
      return 'Paid'
    case State.Short:
      return 'Some still owed'
    case State.Split:
      return 'Split'
    default:
      return 'Cancelled'
  }
}

export type Action =
  | 'sign'
  | 'withdraw'
  | 'pay'
  | 'goods'
  | 'ask_date'
  | 'accept_date'
  | 'dispute'
  | 'agree'
  | 'decide'
  | 'cash_out'
  | 'offer'
  | 'cancel_offer'
  | 'buy'
  | 'claim_back'

/** The steps the contract will accept from this person right now, most useful first. */
export function actionsFor(card: Card, role: Role, holder: Role | null, rules: Rules, now: number) {
  const steps: Action[] = []
  const before = now < card.due
  const untouched = card.order === null
  if (card.state === State.Issued) {
    if (role === 'supplier' && before) steps.push('sign')
    if (role === 'payer') steps.push('withdraw')
  }
  if (card.state === State.Signed) {
    if (role === 'payer') {
      if (before && !card.goodsOk) steps.push('goods')
      steps.push('pay')
      const more = card.extension.times > 0 && card.extension.days > 0
      const inReach = now < card.due + card.extension.days * rules.daySecs
      if (untouched && more && card.newDue === null && inReach) steps.push('ask_date')
      if (before && !card.goodsOk) steps.push('dispute')
    }
    if (role === holder && untouched) {
      if (card.newDue !== null && card.newDue > now) steps.push('accept_date')
      if (!before) steps.push('cash_out', card.ask === null ? 'offer' : 'cancel_offer')
    }
    if (role === 'buyer' && holder !== 'buyer' && card.ask !== null && !before && untouched) {
      steps.push('buy')
    }
  }
  if (card.state === State.Disputed) {
    if (role === 'payer' || role === 'supplier') steps.push('agree')
    if (role === 'referee') steps.push('decide')
  }
  if (card.state === State.Short && role === 'payer') steps.push('pay')
  const left = card.shares > 0n || card.cash > 0n
  if (isOver(card) && role === 'payer' && left) steps.push('claim_back')
  return steps
}

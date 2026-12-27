import { LiveState, type LiveCard, type LiveRules } from '../../../sdk/live.ts'

export const isOver = (card: LiveCard) => card.state >= LiveState.Paid

export const keyIsOut = (card: LiveCard, now: number) =>
  card.state === LiveState.Signed && now >= card.due

/** When the tokens themselves can be taken, if they still do not sell. */
export const takeFrom = (card: LiveCard, rules: LiveRules) =>
  (card.state === LiveState.Settling ? card.settledAt : card.due) + rules.waitSecs

export type Step =
  | 'sign'
  | 'withdraw'
  | 'goods'
  | 'pay'
  | 'ask_date'
  | 'accept_date'
  | 'dispute'
  | 'agree'
  | 'decide'
  | 'cash_out'
  | 'take_tokens'
  | 'offer'
  | 'cancel_offer'
  | 'buy'
  | 'collect'
  | 'claim_back'
  | 'advance'

/** The steps the contract accepts from this wallet right now, most useful first. */
export function stepsFor(card: LiveCard, me: string, rules: LiveRules, now: number): Step[] {
  const steps: Step[] = []
  const [payer, supplier] = [me === card.payer, me === card.supplier]
  const owner = me === card.owner
  const before = now < card.due
  if (owner && card.held > 0n) steps.push('collect')
  if (card.state === LiveState.Issued) {
    if (supplier && before) steps.push('sign')
    if (payer) steps.push('withdraw')
  }
  if (card.state === LiveState.Signed) {
    if (payer) {
      if (before && !card.goodsOk) steps.push('goods')
      steps.push('pay')
      const reach = card.due + card.extension.days * rules.daySecs
      if (card.extension.times > 0 && card.newDue === null && now < reach) steps.push('ask_date')
      if (before && !card.goodsOk) steps.push('dispute')
    }
    if (owner) {
      if (card.newDue !== null && card.newDue > now) steps.push('accept_date')
      if (!before) {
        steps.push('cash_out')
        if (now >= takeFrom(card, rules)) steps.push('take_tokens')
        steps.push(card.ask === null ? 'offer' : 'cancel_offer')
      }
    }
    if (!owner && !payer && card.ask !== null && !before) steps.push('buy')
  }
  if (card.state === LiveState.Settling) {
    if (payer) steps.push('pay')
    steps.push(owner ? 'cash_out' : 'advance')
    if (owner && now >= takeFrom(card, rules)) steps.push('take_tokens')
  }
  if (card.state === LiveState.Disputed) {
    if (payer || supplier) steps.push('agree')
    if (me === card.referee) steps.push('decide')
    if (now >= card.disputedAt + rules.refereeSecs) steps.push('advance')
  }
  if (isOver(card) && payer && card.shares > 0n) steps.push('claim_back')
  return steps
}

export function statusOf(card: LiveCard, now: number): string {
  switch (card.state) {
    case LiveState.Issued:
      return 'Waiting for the supplier to sign'
    case LiveState.Signed:
      if (now >= card.due) return card.ask === null ? 'The key is out' : 'For sale'
      if (card.newDue !== null) return 'More time asked for'
      return card.paid > 0n ? 'Part paid' : 'Signed'
    case LiveState.Disputed:
      return 'Stopped'
    case LiveState.Settling:
      return 'Settled, waiting to be paid'
    case LiveState.Paid:
      return 'Paid'
    case LiveState.Split:
      return 'Split'
    default:
      return 'Cancelled'
  }
}

export const shortKey = (key: string) => `${key.slice(0, 4)}…${key.slice(-4)}`

/** Who someone is to this card, in the reader's own terms. */
export function whoIs(card: LiveCard, key: string, me: string): string {
  if (key === me) return 'You'
  if (key === card.supplier) return 'The supplier'
  if (key === card.payer) return 'The payer'
  if (key === card.referee) return 'The referee'
  return shortKey(key)
}

import { useEffect, useState } from 'react'
import { contractLink, txLink } from '../../../sdk/networks.ts'
import { DOLLAR, State, dollarsText, parseDollars, worthOf, type Card } from '../../../sdk/cards.ts'
import { ContractCard, type CardFace } from '../ContractCard.tsx'
import { art } from '../bits.tsx'
import {
  actionsFor,
  calendar,
  isOver,
  keyIsOut,
  moreTime,
  statusOf,
  type Action,
} from './rules.ts'
import {
  PEOPLE,
  act,
  app,
  deployment,
  nameOf,
  network,
  now,
  roleOf,
  takeSales,
  useStore,
  type Role,
} from './store.ts'

/** Re-renders often while `on`, so the days and the interest move in front of you. */
function useTicking(on: boolean) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!on) return
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = setInterval(() => setTick((n) => n + 1), calm ? 1000 : 100)
    return () => clearInterval(timer)
  }, [on])
}

interface Props {
  card: Card
  role: Role
  onRole: (role: Role) => void
}

export function CardView(props: Props) {
  const { card } = props
  useTicking(!isOver(card))
  const time = now()
  return (
    <article className="deal">
      <Stage card={card} time={time} />
      <div className="side">
        <Steps {...props} time={time} />
        <History card={card} />
        <Details card={card} />
      </div>
    </article>
  )
}

// ---- The card, with the tokens behind it ----

function Stage({ card, time }: { card: Card; time: number }) {
  const rules = useStore().rules!
  const days = calendar(card, rules)
  const holder = nameOf(card.owner)
  const out = keyIsOut(card, time)
  const cashing = card.order !== null && !isOver(card)
  const back =
    card.state === State.Paid || card.state === State.Cancelled || card.state === State.Split
  const mood = back ? 'back' : card.state === State.Short ? 'spent' : 'locked'
  const locked = worthOf(card.shares, useStore().price!.value)

  const face: CardFace = {
    number: `No. ${String(card.id).padStart(4, '0')}`,
    amount: dollarsText(card.amount),
    line: lineOf(card, days.date(days.total)),
    rows: [
      ['Goods from', nameOf(card.supplier)],
      ['Owed by', nameOf(card.payer)],
      isOver(card)
        ? ['Paid', dollarsText(card.paid)]
        : ['Behind it', cashing ? 'Being cashed out' : `${dollarsText(locked)} of fund tokens`],
      card.paid > 0n && !isOver(card)
        ? ['Still owed', dollarsText(card.owed)]
        : ['More time', moreTime(card)],
    ],
    payer: PEOPLE.payer.short,
    supplier: PEOPLE.supplier.short,
    signed: {
      payer: true,
      supplier: card.state !== State.Issued && !(card.state === State.Cancelled && !card.disputedAt),
    },
    stamp: STAMPS[card.state] ?? null,
  }

  return (
    <div className={`stage ${mood}`}>
      <div className="scene">
        <img className="coin c1" src={art('coin-indigo')} alt="" />
        <img className="coin c2" src={art('coin-honey')} alt="" />
        <img className="coin c3" src={art('coin-rose')} alt="" />
        <ContractCard face={face} />
        <img className={out || cashing ? 'key out' : 'key'} src={art('key-honey')} alt="" />
      </div>
      <div className="caption">
        <p aria-live="polite">{captionOf(card, out, holder)}</p>
        {!isOver(card) && card.state !== State.Settling && <Days card={card} time={time} />}
      </div>
    </div>
  )
}

function lineOf(card: Card, date: string) {
  if (card.state === State.Paid) return 'Paid in full'
  if (card.state === State.Cancelled) return 'Cancelled'
  if (card.state === State.Split) return `Settled at ${dollarsText(card.paid)}`
  if (card.state === State.Short) return `${dollarsText(card.owed)} still owed`
  return `Pay by ${date}`
}

const STAMPS: Partial<Record<State, CardFace['stamp']>> = {
  [State.Paid]: { word: 'Paid', tone: 'good' },
  [State.Split]: { word: 'Split', tone: 'plain' },
  [State.Short]: { word: 'Part paid', tone: 'bad' },
  [State.Cancelled]: { word: 'Cancelled', tone: 'plain' },
  [State.Disputed]: { word: 'Stopped', tone: 'bad' },
}

function captionOf(card: Card, out: boolean, holder: string) {
  const { payer, supplier } = PEOPLE
  switch (card.state) {
    case State.Issued:
      return `${payer.short} has signed and locked the tokens. ${supplier.short} has not signed yet.`
    case State.Signed:
      if (card.order !== null) return `${holder} used the key. The fund is paying out just enough.`
      if (out) return `The date passed unpaid. ${holder} holds the key.`
      if (!card.goodsOk) return `Both sides have signed. ${supplier.short} can deliver.`
      return `Delivered. ${payer.short}’s tokens stay locked and keep earning.`
    case State.Disputed:
      return 'The card is stopped until it is settled. The tokens stay where they are.'
    case State.Settling:
      return 'It is settled, and the fund is paying out.'
    case State.Paid:
      return card.shares > 0n
        ? 'Paid. Some tokens could not be sent back yet.'
        : `Paid. ${payer.short}’s tokens are back, with the interest they earned.`
    case State.Short:
      return `The tokens could not cover it all. ${payer.short} still owes ${dollarsText(card.owed)}.`
    case State.Split:
      return `Settled. The rest is back with ${payer.short}.`
    default:
      return `Cancelled. Every token is back with ${payer.short}.`
  }
}

function Days({ card, time }: { card: Card; time: number }) {
  const { rules, price } = useStore()
  const days = calendar(card, rules!)
  const today = Math.min(days.day(time), days.total)
  const late = Math.max(0, days.day(time) - days.total)
  const worth = Number(worthOf(card.shares, price!.value)) / 1e7
  const years = Math.max(0, time - card.created) / (rules!.daySecs * 365)
  return (
    <div className="days">
      <div className="ticks" aria-hidden="true">
        {Array.from({ length: days.total }, (_, day) => (
          <i key={day} className={day < today ? 'past' : ''} />
        ))}
      </div>
      <p>
        <span>
          {late > 0
            ? `${late} ${late === 1 ? 'day' : 'days'} past the end date`
            : `Day ${today} of ${days.total}`}
        </span>
        {card.order === null && <span>
          <b>+${(worth * (price!.rateBps / 10_000) * years).toFixed(4)}</b> earned while locked
        </span>}
      </p>
    </div>
  )
}

// ---- What this person can do now ----

interface Plain {
  label: string
  busy: string
  done: string
  note: string
  run: 'sign' | 'withdraw' | 'confirmGoods' | 'dispute' | 'cancelOffer' | 'claimBack' | 'cashOut'
  quiet?: boolean
}

const PLAIN: Partial<Record<Action, Plain>> = {
  sign: {
    label: 'Sign the card',
    busy: 'Signing the card',
    done: 'Signed the card',
    note: 'The tokens are locked for you. If the card is unpaid at the end date, you get the key. The fund then takes a day to pay out.',
    run: 'sign',
  },
  withdraw: {
    label: 'Take the card back',
    busy: 'Taking the card back',
    done: 'Took the card back',
    note: 'You can do this until the supplier signs.',
    run: 'withdraw',
    quiet: true,
  },
  goods: {
    label: 'I have the goods',
    busy: 'Confirming the delivery',
    done: 'Confirmed the delivery',
    note: 'After this, nothing can stop the card.',
    run: 'confirmGoods',
  },
  dispute: {
    label: 'Something is wrong',
    busy: 'Stopping the card',
    done: 'Stopped the card',
    note: 'Stops the card until the two of you, or the referee, settle it.',
    run: 'dispute',
    quiet: true,
  },
  cash_out: {
    label: 'Use the key',
    busy: 'Using the key',
    done: 'Used the key',
    note: 'The fund turns just enough tokens into dollars and pays you in a day.',
    run: 'cashOut',
  },
  cancel_offer: {
    label: 'Take it off sale',
    busy: 'Taking it off sale',
    done: 'Took the card off sale',
    note: 'You keep the card and its key.',
    run: 'cancelOffer',
    quiet: true,
  },
  claim_back: {
    label: 'Collect what is left',
    busy: 'Collecting what is left',
    done: 'Collected what was left',
    note: 'It could not be sent to you when the card closed.',
    run: 'claimBack',
  },
}

function Steps(props: Props & { time: number }) {
  const { card, role, time } = props
  const { rules, busy } = useStore()
  const steps = actionsFor(card, role, roleOf(card.owner), rules!, time)
  return (
    <section className="do" aria-label="What you can do">
      <h2>{PEOPLE[role].name}</h2>
      {steps.length === 0 && <Nothing {...props} />}
      {steps.map((step) => {
        const plain = PLAIN[step]
        if (plain) {
          return (
            <div className="step" key={step}>
              <button
                className={plain.quiet ? 'button quiet' : 'button'}
                disabled={busy !== null}
                onClick={() =>
                  void act(role, plain.busy, plain.done, (key) => app![plain.run](key, card.id), card.id)
                }
              >
                {plain.label}
              </button>
              <p>{plain.note}</p>
            </div>
          )
        }
        if (step === 'pay') return <Pay key={step} card={card} />
        if (step === 'ask_date') return <AskDate key={step} card={card} />
        if (step === 'accept_date') return <AcceptDate key={step} card={card} role={role} />
        if (step === 'buy') return <Buy key={step} card={card} />
        return <Amount key={step} step={step} card={card} role={role} />
      })}
    </section>
  )
}

/** Says why there is nothing to press, and who to be instead. */
function Nothing({ card, role, onRole, time }: Props & { time: number }) {
  const { rules } = useStore()
  const holder = roleOf(card.owner)
  const others: Role[] = ['supplier', 'payer', 'buyer', 'referee']
  const other = others.find(
    (who) => who !== role && actionsFor(card, who, holder, rules!, time).length > 0,
  )
  const words = isOver(card)
    ? 'This card is closed.'
    : card.order !== null || card.state === State.Settling
      ? 'The fund is paying out. This takes a day.'
      : card.state === State.Signed && role === 'supplier' && time < card.due
        ? card.goodsOk
          ? 'Wait to be paid. If the end date passes unpaid, you get the key.'
          : `Deliver the goods, and ask ${PEOPLE.payer.short} to confirm. After that nothing can stop the card.`
        : 'Nothing to do right now.'
  return (
    <div className="step">
      <p className="calm">{words}</p>
      {other && !isOver(card) && (
        <button className="button quiet" onClick={() => onRole(other)}>
          Switch to {PEOPLE[other].name}
        </button>
      )}
    </div>
  )
}

function Pay({ card }: { card: Card }) {
  const { busy, money } = useStore()
  const full = (Number(card.owed) / Number(DOLLAR)).toFixed(2)
  const [typed, setTyped] = useState<string | null>(null)
  const text = typed ?? full
  const value = parseDollars(text)
  const ok = value !== null && value > 0n && value <= card.owed
  const short = ok && value > money.payer.dollars
  const all = value === card.owed
  if (money.payer.dollars === 0n || short) {
    return (
      <div className="step">
        <button className="button" disabled={busy !== null} onClick={() => void takeSales()}>
          Take in $1,000 of sales
        </button>
        <p>
          {money.payer.dollars === 0n
            ? 'You have no dollars yet, only savings. Press this when your own sales come in, then pay the card.'
            : `You have ${dollarsText(money.payer.dollars)}, which is less than that.`}
        </p>
      </div>
    )
  }
  return (
    <form
      className="step"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ok) return
        const amount = dollarsText(value)
        void act(
          'payer',
          'Paying the card',
          `Paid ${amount}`,
          (key) => app!.pay(key, card.id, value),
          card.id,
        ).then(() => setTyped(null))
      }}
    >
      <label htmlFor="pay-amount">Pay the card</label>
      <div className="row">
        <input
          id="pay-amount"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(e) => setTyped(e.target.value)}
          aria-invalid={!ok}
        />
        <button className="button" disabled={busy !== null || !ok}>
          Pay
        </button>
      </div>
      <p>
        {!ok
          ? `Pick an amount up to ${dollarsText(card.owed)}.`
          : all
            ? card.state === State.Short
              ? 'This closes the card.'
              : 'This closes the card, and every token comes back.'
            : `${dollarsText(card.owed - value)} will still be owed.`}
      </p>
    </form>
  )
}

function AskDate({ card }: { card: Card }) {
  const { busy, rules } = useStore()
  const { days, fee } = card.extension
  const later = card.due + days * rules!.daySecs
  return (
    <div className="step">
      <button
        className="button quiet"
        disabled={busy !== null}
        onClick={() =>
          void act(
            'payer',
            'Asking for more time',
            `Asked for ${days} more days`,
            (key) => app!.askDate(key, card.id, later),
            card.id,
          )
        }
      >
        Ask for {days} more days
      </button>
      <p>
        It’s on the card you both signed. The date moves only if {PEOPLE.supplier.short} signs again.
        {fee > 0n && ` It adds ${dollarsText(fee)}.`}
      </p>
    </div>
  )
}

function AcceptDate({ card, role }: { card: Card; role: Role }) {
  const { busy, rules } = useStore()
  const days = Math.round((card.newDue! - card.due) / rules!.daySecs)
  return (
    <div className="step">
      <button
        className="button"
        disabled={busy !== null}
        onClick={() =>
          void act(
            role,
            'Signing the extension',
            `Gave ${days} more days`,
            (key) => app!.acceptDate(key, card.id, card.newDue!),
            card.id,
          )
        }
      >
        Sign for {days} more days
      </button>
      <p>{PEOPLE.payer.short} asked for this. The tokens stay locked until the new date.</p>
    </div>
  )
}

function Buy({ card }: { card: Card }) {
  const { busy } = useStore()
  const price = card.ask!
  return (
    <div className="step">
      <button
        className="button"
        disabled={busy !== null}
        onClick={() =>
          void act(
            'buyer',
            'Buying the card',
            `Bought the card for ${dollarsText(price)}`,
            (key) => app!.buy(key, card.id, price),
            card.id,
          )
        }
      >
        Buy the card for {dollarsText(price)}
      </button>
      <p>
        You get the key, and {dollarsText(card.owed)} once the fund pays out. That is{' '}
        {dollarsText(card.owed - price)} more than you pay now.
      </p>
    </div>
  )
}

const ASK = {
  offer: {
    label: 'Or sell the card for',
    button: 'Offer it',
    busy: 'Putting the card up for sale',
    done: (text: string) => `Offered the card for ${text}`,
    start: (card: Card) => (card.owed * 99n) / 100n,
  },
  agree: {
    label: 'The supplier should get',
    button: 'Suggest this',
    busy: 'Sending your suggestion',
    done: (text: string) => `Suggested ${text} for the supplier`,
    start: (card: Card) => (card.splitBy ? card.splitAmount : card.owed / 2n),
  },
  decide: {
    label: 'The supplier gets',
    button: 'Decide',
    busy: 'Recording the decision',
    done: (text: string) => `Decided the supplier gets ${text}`,
    start: (card: Card) => card.owed / 2n,
  },
}

function Amount(props: { step: Action; card: Card; role: Role }) {
  const { card, role } = props
  const { busy } = useStore()
  const step = props.step as keyof typeof ASK
  const words = ASK[step]
  const [text, setText] = useState(() =>
    (Number(words.start(card)) / Number(DOLLAR)).toFixed(2),
  )
  const value = parseDollars(text)
  const least = step === 'offer' ? 1n : 0n
  const ok = value !== null && value >= least && value <= card.owed
  const theirs = step === 'agree' && card.splitBy !== null && roleOf(card.splitBy) !== role
  const same = theirs && value === card.splitAmount
  return (
    <form
      className="step"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ok) return
        const amount = dollarsText(value)
        const done = same ? `Agreed on ${amount}` : words.done(amount)
        void act(role, words.busy, done, (key) => app![step](key, card.id, value), card.id)
      }}
    >
      {step === 'agree' && card.splitBy !== null && (
        <p className="calm">
          {nameOf(card.splitBy)} suggests {dollarsText(card.splitAmount)} for the supplier.
        </p>
      )}
      <label htmlFor={`${step}-amount`}>{words.label}</label>
      <div className="row">
        <input
          id={`${step}-amount`}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-invalid={!ok}
        />
        <button className={step === 'offer' ? 'button quiet' : 'button'} disabled={busy !== null || !ok}>
          {same ? 'Agree to this' : words.button}
        </button>
      </div>
      <p>
        {!ok
          ? `Pick an amount up to ${dollarsText(card.owed)}.`
          : step === 'offer'
            ? 'A buyer pays you at once and waits for the fund instead of you.'
            : `The other ${dollarsText(card.owed - value)} goes back to ${PEOPLE.payer.short}.`}
      </p>
    </form>
  )
}

// ---- The record ----

function History({ card }: { card: Card }) {
  const { history } = useStore()
  const mine = history.filter((entry) => entry.card === card.id)
  if (mine.length === 0) return null
  return (
    <section className="history" aria-label="What has happened">
      <h2>So far</h2>
      <ol>
        {mine.map((entry) => {
          const link = txLink(network, entry.hash)
          return (
            <li key={entry.hash}>
              <span>
                <b>{entry.who}</b> {entry.what.charAt(0).toLowerCase() + entry.what.slice(1)}
              </span>
              {link ? (
                <a href={link} target="_blank" rel="noreferrer">
                  Proof
                </a>
              ) : (
                <code title={entry.hash}>{entry.hash.slice(0, 6)}</code>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function Details({ card }: { card: Card }) {
  const time = now()
  const link = contractLink(network, deployment!.cards)
  return (
    <details>
      <summary>More about this card</summary>
      <dl>
        <Row name="Status">{statusOf(card, time)}</Row>
        <Row name="Holder">{nameOf(card.owner)}</Row>
        <Row name="Referee">{nameOf(card.referee)}</Row>
        <Row name="Delivery">{card.goodsOk ? 'Confirmed' : 'Not confirmed'}</Row>
        <Row name="More time left">{moreTime(card)}</Row>
        {card.ask !== null && <Row name="For sale at">{dollarsText(card.ask)}</Row>}
        <Row name="Invoice fingerprint">
          <code title={card.invoice}>{card.invoice.slice(0, 12)}…</code>
        </Row>
        {link && (
          <Row name="Contract">
            <a href={link} target="_blank" rel="noreferrer">
              Look it up
            </a>
          </Row>
        )}
      </dl>
    </details>
  )
}

const Row = (props: { name: string; children: React.ReactNode }) => (
  <div>
    <dt>{props.name}</dt>
    <dd>{props.children}</dd>
  </div>
)


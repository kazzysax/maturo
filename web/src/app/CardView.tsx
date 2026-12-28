import { useEffect, useState } from 'react'
import { contractLink, txLink } from '../../../sdk/networks.ts'
import { DOLLAR, State, dollarsText, parseDollars, worthOf, type Card } from '../../../sdk/cards.ts'
import { ContractCard, type CardFace } from '../ContractCard.tsx'
import { art } from '../bits.tsx'
import {
  actionsFor,
  calendar,
  isOver,
  type Role,
  keyIsOut,
  moreTime,
  nextMove,
  statusOf,
  type Action,
} from './rules.ts'
import { useDesk } from './desk.ts'
import { app, deployment, network } from './shared.ts'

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
  /** Null when the person looking has no part in this card. */
  role: Role | null
  /** Only the walkthrough lets you change sides. */
  onRole?: (role: Role) => void
}

export function CardView(props: Props) {
  const { card } = props
  useTicking(!isOver(card))
  const time = useDesk().now()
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
  const desk = useDesk()
  const days = calendar(card, desk.rules)
  const holder = desk.name(card.owner)
  const out = keyIsOut(card, time)
  const cashing = card.order !== null && !isOver(card)
  const back =
    card.state === State.Paid || card.state === State.Cancelled || card.state === State.Split
  const mood = back ? 'back' : card.state === State.Short ? 'spent' : 'locked'
  const locked = worthOf(card.shares, desk.price.value)

  const face: CardFace = {
    number: `No. ${String(card.id).padStart(4, '0')}`,
    amount: dollarsText(card.amount),
    line: lineOf(card, desk.live ? desk.date(card.due) : days.date(days.total)),
    rows: [
      ['Goods from', desk.name(card.supplier)],
      ['Owed by', desk.name(card.payer)],
      isOver(card)
        ? ['Paid', dollarsText(card.paid)]
        : ['Behind it', cashing ? 'Being cashed out' : `${dollarsText(locked)} of fund tokens`],
      card.paid > 0n && !isOver(card)
        ? ['Still owed', dollarsText(card.owed)]
        : ['More time', moreTime(card, desk.span)],
    ],
    payer: desk.signers.payer,
    supplier: desk.signers.supplier,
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
        <p aria-live="polite">{capital(captionOf(card, out, holder, desk.payer, desk.supplier))}</p>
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

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function captionOf(card: Card, out: boolean, holder: string, payer: string, supplier: string) {
  switch (card.state) {
    case State.Issued:
      return `${payer} has signed and locked the tokens. ${capital(supplier)} has not signed yet.`
    case State.Signed:
      if (card.order !== null) return `${holder} used the key. The fund is paying out just enough.`
      if (out) return `The date passed unpaid. ${holder} holds the key.`
      if (!card.goodsOk) return `Both sides have signed. ${capital(supplier)} can deliver.`
      return `Delivered. ${payer}’s tokens stay locked and keep earning.`
    case State.Disputed:
      return 'The card is stopped until it is settled. The tokens stay where they are.'
    case State.Settling:
      return 'It is settled, and the fund is paying out.'
    case State.Paid:
      return card.shares > 0n
        ? 'Paid. Some tokens could not be sent back yet.'
        : `Paid. ${capital(payer)}’s tokens are back, with the interest they earned.`
    case State.Short:
      return `The tokens could not cover it all. ${capital(payer)} still owes ${dollarsText(card.owed)}.`
    case State.Split:
      return `Settled. The rest is back with ${payer}.`
    default:
      return `Cancelled. Every token is back with ${payer}.`
  }
}

function Days({ card, time }: { card: Card; time: number }) {
  const { rules, price, live, date } = useDesk()
  const days = calendar(card, rules)
  const today = Math.min(days.day(time), days.total)
  const late = Math.max(0, days.day(time) - days.total)
  const worth = Number(worthOf(card.shares, price.value)) / 1e7
  const years = Math.max(0, time - card.created) / (rules.daySecs * 365)
  const earned = card.order === null && (
    <span>
      <b>+${(worth * (price.rateBps / 10_000) * years).toFixed(4)}</b> earned while locked
    </span>
  )
  if (live) {
    return (
      <div className="days">
        <p>
          <span>
            {time < card.due ? `${leftText(card.due - time)} left, until ${date(card.due)}` : `End date passed ${date(card.due)}`}
          </span>
          {earned}
        </p>
      </div>
    )
  }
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
        {earned}
      </p>
    </div>
  )
}

const leftText = (secs: number) =>
  secs >= 172_800
    ? `${Math.floor(secs / 86_400)} days`
    : secs >= 7_200
      ? `${Math.floor(secs / 3600)} hours`
      : secs >= 120
        ? `${Math.floor(secs / 60)} minutes`
        : `${Math.max(1, Math.floor(secs))} seconds`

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
    note: 'The tokens are locked for you. If the card is unpaid at the end date, you get the key. The fund then takes a short while to pay out.',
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
    note: 'The fund turns just enough tokens into dollars and pays you shortly after.',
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
  const desk = useDesk()
  const { rules, busy } = desk
  const steps = role ? actionsFor(card, role, desk.holder(card), rules, time) : []
  const move = desk.live ? nextMove(card, rules, time) : null
  if (desk.gate) {
    return (
      <section className="do" aria-label="What you can do">
        {desk.gate}
      </section>
    )
  }
  return (
    <section className="do" aria-label="What you can do">
      {role && <h2>{desk.you(role)}</h2>}
      {steps.length === 0 && !move && <Nothing {...props} />}
      {move && role && (
        <div className="step">
          <button
            className="button"
            disabled={busy !== null}
            onClick={() =>
              void desk.act(role, 'Moving the card on', move, (key) => app!.advance(key, card.id), card.id)
            }
          >
            Finish the payout
          </button>
          <p>The fund’s cash or a deadline is waiting. Anyone on the card may press this.</p>
        </div>
      )}
      {role && steps.map((step) => {
        const plain = PLAIN[step]
        if (plain) {
          return (
            <div className="step" key={step}>
              <button
                className={plain.quiet ? 'button quiet' : 'button'}
                disabled={busy !== null}
                onClick={() =>
                  void desk.act(role, plain.busy, plain.done, (key) => app![plain.run](key, card.id), card.id)
                }
              >
                {plain.label}
              </button>
              <p>
                {plain.note}
                {step === 'sign' && desk.live && ` ${desk.referee(card)}`}
              </p>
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
  const desk = useDesk()
  const holder = desk.holder(card)
  const others: Role[] = ['supplier', 'payer', 'buyer', 'referee']
  const other =
    onRole &&
    others.find((who) => who !== role && actionsFor(card, who, holder, desk.rules, time).length > 0)
  const words = isOver(card)
    ? 'This card is closed.'
    : !role
      ? `Your connected wallet has no part in this card. It was drafted for the supplier ${card.supplier}. If that is you, switch to that account in Freighter.`
      : card.order !== null || card.state === State.Settling
        ? 'The fund is paying out. This takes a short while.'
        : card.state === State.Signed && role === 'supplier' && time < card.due
          ? card.goodsOk
            ? 'Wait to be paid. If the end date passes unpaid, you get the key.'
            : `Deliver the goods, and ask ${desk.payer} to confirm. After that nothing can stop the card.`
          : card.state === State.Issued && role === 'supplier'
            ? 'The end date passed before this card was signed, so it can no longer be signed.'
            : 'Nothing to do right now.'
  return (
    <div className="step">
      <p className="calm wrapany">{words}</p>
      {other && !isOver(card) && (
        <button className="button quiet" onClick={() => onRole(other)}>
          Switch to {desk.you(other)}
        </button>
      )}
    </div>
  )
}

function Pay({ card }: { card: Card }) {
  const desk = useDesk()
  const { busy } = desk
  const full = (Number(card.owed) / Number(DOLLAR)).toFixed(2)
  const [typed, setTyped] = useState<string | null>(null)
  const text = typed ?? full
  const value = parseDollars(text)
  const ok = value !== null && value > 0n && value <= card.owed
  const short = ok && value > desk.dollars
  const all = value === card.owed
  if (desk.dollars === 0n || short) {
    return (
      <div className="step">
        <button className="button" disabled={busy !== null} onClick={desk.getDollars.run}>
          {desk.getDollars.label}
        </button>
        <p>
          {desk.dollars === 0n
            ? desk.getDollars.none
            : `You have ${dollarsText(desk.dollars)}, which is less than that.`}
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
        void desk.act(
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
  const desk = useDesk()
  const { busy, rules } = desk
  const { days, fee } = card.extension
  const later = card.due + days * rules.daySecs
  return (
    <div className="step">
      <button
        className="button quiet"
        disabled={busy !== null}
        onClick={() =>
          void desk.act(
            'payer',
            'Asking for more time',
            `Asked for ${desk.span(days)} more`,
            (key) => app!.askDate(key, card.id, later),
            card.id,
          )
        }
      >
        Ask for {desk.span(days)} more
      </button>
      <p>
        It’s on the card you both signed. The date moves only if {desk.supplier} signs again.
        {fee > 0n && ` It adds ${dollarsText(fee)}.`}
      </p>
    </div>
  )
}

function AcceptDate({ card, role }: { card: Card; role: Role }) {
  const desk = useDesk()
  const { busy, rules } = desk
  const days = Math.round((card.newDue! - card.due) / rules.daySecs)
  return (
    <div className="step">
      <button
        className="button"
        disabled={busy !== null}
        onClick={() =>
          void desk.act(
            role,
            'Signing the extension',
            `Gave ${desk.span(days)} more`,
            (key) => app!.acceptDate(key, card.id, card.newDue!),
            card.id,
          )
        }
      >
        Sign for {desk.span(days)} more
      </button>
      <p>{capital(desk.payer)} asked for this. The tokens stay locked until the new date.</p>
    </div>
  )
}

function Buy({ card }: { card: Card }) {
  const desk = useDesk()
  const { busy } = desk
  const price = card.ask!
  return (
    <div className="step">
      <button
        className="button"
        disabled={busy !== null}
        onClick={() =>
          void desk.act(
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
  const desk = useDesk()
  const { busy } = desk
  const step = props.step as keyof typeof ASK
  const words = ASK[step]
  const [text, setText] = useState(() =>
    (Number(words.start(card)) / Number(DOLLAR)).toFixed(2),
  )
  const value = parseDollars(text)
  const least = step === 'offer' ? 1n : 0n
  const ok = value !== null && value >= least && value <= card.owed
  const theirs = step === 'agree' && card.splitBy !== null && desk.name(card.splitBy) !== 'You'
  const same = theirs && value === card.splitAmount
  return (
    <form
      className="step"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ok) return
        const amount = dollarsText(value)
        const done = same ? `Agreed on ${amount}` : words.done(amount)
        void desk.act(role, words.busy, done, (key) => app![step](key, card.id, value), card.id)
      }}
    >
      {step === 'agree' && card.splitBy !== null && (
        <p className="calm">
          {card.splitBy === card.payer ? capital(desk.payer) : capital(desk.supplier)} suggests {dollarsText(card.splitAmount)} for the supplier.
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
            : `The other ${dollarsText(card.owed - value)} goes back to ${desk.payer}.`}
      </p>
    </form>
  )
}

// ---- The record ----

function History({ card }: { card: Card }) {
  const { history } = useDesk()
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
  const desk = useDesk()
  const time = desk.now()
  const link = contractLink(network, deployment!.cards)
  return (
    <details>
      <summary>More about this card</summary>
      <dl>
        <Row name="Status">{statusOf(card, time)}</Row>
        <Row name="Holder">{desk.name(card.owner)}</Row>
        <Row name="Referee">{desk.referee(card)}</Row>
        <Row name="Delivery">{card.goodsOk ? 'Confirmed' : 'Not confirmed'}</Row>
        <Row name="More time left">{moreTime(card, desk.span)}</Row>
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


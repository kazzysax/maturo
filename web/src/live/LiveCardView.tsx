import { useEffect, useState } from 'react'
import { contractLink, txLink } from '../../../sdk/networks.ts'
import { DOLLAR, PRICE_ONE, dollarsText, parseDollars } from '../../../sdk/cards.ts'
import { LiveState, type LiveCard } from '../../../sdk/live.ts'
import { ContractCard, type CardFace } from '../ContractCard.tsx'
import { art } from '../bits.tsx'
import { priceText, tokensText } from './NewLiveCard.tsx'
import { isOver, keyIsOut, shortKey, stepsFor, takeFrom, whoIs, type Step } from './rules.ts'
import { act, connect, network, now, useLive, type Pile } from './store.ts'

const when = (secs: number) =>
  new Date(secs * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
const plain = (units: bigint) => (Number(units) / Number(DOLLAR)).toFixed(2)
const s = (n: number) => (n === 1 ? '' : 's')

interface Props {
  card: LiveCard
  pile: Pile
}

export function LiveCardView({ card, pile }: Props) {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  const me = useLive().me?.publicKey() ?? ''
  const time = now()
  return (
    <article className="deal">
      <Stage card={card} pile={pile} me={me} time={time} />
      <div className="side">
        <Steps card={card} pile={pile} me={me} time={time} />
        <Covered card={card} pile={pile} />
        <History card={card} pile={pile} />
        <Details card={card} pile={pile} me={me} />
      </div>
    </article>
  )
}

const STAMPS: Partial<Record<LiveState, CardFace['stamp']>> = {
  [LiveState.Paid]: { word: 'Paid', tone: 'good' },
  [LiveState.Split]: { word: 'Split', tone: 'plain' },
  [LiveState.Cancelled]: { word: 'Cancelled', tone: 'plain' },
  [LiveState.Disputed]: { word: 'Stopped', tone: 'bad' },
}

function Stage({ card, pile, me, time }: Props & { me: string; time: number }) {
  const out = keyIsOut(card, time)
  const over = isOver(card)
  const signed = card.state !== LiveState.Issued && card.state !== LiveState.Cancelled
  const name = (key: string) => (key === me ? 'You' : shortKey(key))
  const face: CardFace = {
    number: `No. ${String(card.id).padStart(4, '0')}`,
    amount: dollarsText(card.amount),
    line:
      card.state === LiveState.Paid
        ? 'Paid in full'
        : card.state === LiveState.Split
          ? `Settled at ${dollarsText(card.paid)}`
          : card.state === LiveState.Cancelled
            ? 'Cancelled'
            : `Pay by ${when(card.due)}`,
    rows: [
      ['Goods from', name(card.supplier)],
      ['Owed by', name(card.payer)],
      over
        ? ['Paid', dollarsText(card.paid)]
        : ['Behind it', `${tokensText(card.shares)} ${pile.at.code}`],
      card.paid > 0n && !over
        ? ['Still owed', dollarsText(card.owed)]
        : ['Lowest price', priceText(card.floor)],
    ],
    payer: card.payer === me ? 'You' : 'Payer',
    supplier: card.supplier === me && signed ? 'You' : 'Supplier',
    signed: { payer: true, supplier: signed },
    stamp: STAMPS[card.state] ?? null,
  }
  return (
    <div className={`stage ${over ? 'back' : 'locked'}`}>
      <div className="scene">
        <img className="coin c1" src={art('coin-indigo')} alt="" />
        <img className="coin c2" src={art('coin-honey')} alt="" />
        <img className="coin c3" src={art('coin-rose')} alt="" />
        <ContractCard face={face} />
        <img className={out ? 'key out' : 'key'} src={art('key-honey')} alt="" />
      </div>
      <div className="caption">
        <p aria-live="polite">{captionOf(card, out, me)}</p>
        {!over && card.state !== LiveState.Settling && <Days card={card} pile={pile} time={time} />}
      </div>
    </div>
  )
}

function captionOf(card: LiveCard, out: boolean, me: string) {
  const holder = whoIs(card, card.owner, me)
  const has = holder === 'You' ? 'have' : 'has'
  switch (card.state) {
    case LiveState.Issued:
      return 'The tokens are locked. The supplier has not signed yet.'
    case LiveState.Signed:
      if (out) return `The date passed unpaid. ${holder} ${has} the key.`
      return card.goodsOk
        ? 'Delivered. The tokens stay locked until the card is paid.'
        : 'Both sides have signed. The supplier can deliver.'
    case LiveState.Disputed:
      return 'The card is stopped until it is settled. The tokens stay where they are.'
    case LiveState.Settling:
      return `It is settled at ${dollarsText(card.owed)}, which is not paid yet.`
    case LiveState.Paid:
    case LiveState.Split:
      return card.shares > 0n
        ? 'Paid. Some tokens could not be sent back yet.'
        : 'Paid, and the tokens that were left are back with the payer.'
    default:
      return 'Cancelled. Every token is back with the payer.'
  }
}

function Days({ card, pile, time }: Props & { time: number }) {
  const total = Math.max(1, Math.round((card.due - card.created) / pile.rules.daySecs))
  const today = Math.min(total, Math.max(0, Math.floor((time - card.created) / pile.rules.daySecs)))
  const late = Math.floor((time - card.due) / pile.rules.daySecs)
  return (
    <div className="days">
      <div className="ticks" aria-hidden="true">
        {Array.from({ length: total }, (_, day) => (
          <i key={day} className={day < today ? 'past' : ''} />
        ))}
      </div>
      <p>
        <span>
          {late > 0 ? `${late} day${s(late)} past the end date` : `Day ${today} of ${total}`}
        </span>
      </p>
    </div>
  )
}

// ---- What this wallet can do now ----

interface Button {
  label: string
  busy: string
  done: string
  note: string
  run: 'sign' | 'withdraw' | 'confirmGoods' | 'dispute' | 'cashOut' | 'cancelOffer' | 'collect' | 'claimBack' | 'advance' | 'takeTokens'
  quiet?: boolean
}

function buttonFor(step: Step, card: LiveCard, pile: Pile): Button | null {
  const { code } = pile.at
  switch (step) {
    case 'sign':
      return {
        label: 'Sign the card',
        busy: 'Signing the card',
        done: 'Signed the card',
        note: `The tokens are locked for you. If the card is unpaid on ${when(card.due)}, you get the key.`,
        run: 'sign',
      }
    case 'withdraw':
      return {
        label: 'Take the card back',
        busy: 'Taking the card back',
        done: 'Took the card back',
        note: 'You can do this until the supplier signs.',
        run: 'withdraw',
        quiet: true,
      }
    case 'goods':
      return {
        label: 'I have the goods',
        busy: 'Confirming the delivery',
        done: 'Confirmed the delivery',
        note: 'After this, nothing can stop the card.',
        run: 'confirmGoods',
      }
    case 'dispute':
      return {
        label: 'Something is wrong',
        busy: 'Stopping the card',
        done: 'Stopped the card',
        note: 'Stops the card until the two of you, or the referee, settle it.',
        run: 'dispute',
        quiet: true,
      }
    case 'cash_out':
      return {
        label: `Use the key for ${dollarsText(card.owed)}`,
        busy: 'Using the key',
        done: 'Used the key',
        note: `Sells just enough ${code} for USDC and pays you in the same step. It never sells below ${priceText(card.floor)}.`,
        run: 'cashOut',
      }
    case 'take_tokens': {
      const tokens = (card.owed * PRICE_ONE + card.floor - 1n) / card.floor
      return {
        label: `Take ${tokensText(tokens)} ${code} instead`,
        busy: 'Taking the tokens',
        done: 'Took the tokens',
        note: 'Only works while the exchange won’t pay the lowest price. It closes the card.',
        run: 'takeTokens',
        quiet: true,
      }
    }
    case 'cancel_offer':
      return {
        label: 'Take it off sale',
        busy: 'Taking it off sale',
        done: 'Took the card off sale',
        note: 'You keep the card and its key.',
        run: 'cancelOffer',
        quiet: true,
      }
    case 'collect':
      return {
        label: `Collect ${dollarsText(card.held)}`,
        busy: 'Collecting your dollars',
        done: 'Collected the dollars',
        note: 'Your wallet couldn’t receive these when they were paid.',
        run: 'collect',
      }
    case 'claim_back':
      return {
        label: 'Collect your tokens',
        busy: 'Collecting your tokens',
        done: 'Collected the tokens',
        note: 'They could not be sent to you when the card closed.',
        run: 'claimBack',
      }
    case 'advance':
      return {
        label: card.state === LiveState.Settling ? 'Pay out what was settled' : 'Return the tokens',
        busy: 'Finishing the card',
        done: 'Finished the card',
        note:
          card.state === LiveState.Settling
            ? 'Anyone can press this. It only pays the people on the card.'
            : 'The referee took too long, so the tokens go back to the payer.',
        run: 'advance',
        quiet: true,
      }
    default:
      return null
  }
}

function Steps({ card, pile, me, time }: Props & { me: string; time: number }) {
  const { busy, connecting } = useLive()
  if (!me) {
    return (
      <section className="do">
        <h2>Is this card yours?</h2>
        <div className="step">
          <button className="button" disabled={connecting} onClick={() => void connect()}>
            Connect wallet
          </button>
          <p>Connect the wallet the card was made out to, and you’ll see what you can do.</p>
        </div>
      </section>
    )
  }
  const steps = stepsFor(card, me, pile.rules, time)
  const about = { code: pile.at.code, card: card.id }
  return (
    <section className="do" aria-label="What you can do">
      <h2>{titleOf(card, me)}</h2>
      {steps.length === 0 && <p className="calm wait">{waitingFor(card, me, time)}</p>}
      {steps.map((step) => {
        const b = buttonFor(step, card, pile)
        if (b) {
          return (
            <div className="step" key={step}>
              <button
                className={b.quiet ? 'button quiet' : 'button'}
                disabled={busy !== null}
                onClick={() => void act(b.busy, b.done, (who) => pile.app[b.run](who, card.id), about)}
              >
                {b.label}
              </button>
              <p>{b.note}</p>
            </div>
          )
        }
        return <More key={`${step}${card.owed}`} step={step} card={card} pile={pile} me={me} />
      })}
      {card.state === LiveState.Issued && me === card.payer && <Share pile={pile} card={card} />}
      {keyIsOut(card, time) && me === card.owner && time < takeFrom(card, pile.rules) && (
        <p className="calm wait">
          If the exchange won’t pay enough by {when(takeFrom(card, pile.rules))}, you can take the
          tokens themselves.
        </p>
      )}
    </section>
  )
}

const titleOf = (card: LiveCard, me: string) =>
  me === card.payer
    ? 'You owe this card'
    : me === card.owner
      ? card.state === LiveState.Issued
        ? 'This card is made out to you'
        : 'You hold this card'
      : me === card.referee
        ? 'You are the referee'
        : me === card.supplier
          ? 'You sold this card'
          : 'Someone else’s card'

function waitingFor(card: LiveCard, me: string, time: number) {
  if (isOver(card)) return 'This card is closed.'
  if (card.state === LiveState.Issued) return 'The supplier has to sign first.'
  if (card.state === LiveState.Signed && me === card.owner && time < card.due) {
    return card.goodsOk
      ? `Wait to be paid. If ${when(card.due)} passes unpaid, you get the key.`
      : 'Deliver the goods, and ask the payer to confirm. After that nothing can stop the card.'
  }
  return 'Nothing for you to do right now.'
}

function Share({ pile, card }: { pile: Pile; card: LiveCard }) {
  const [copied, setCopied] = useState(false)
  const link = `${location.origin}${location.pathname}#/live/${pile.at.code}/${card.id}`
  return (
    <div className="step">
      <button
        className="button quiet"
        onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => {})}
      >
        {copied ? 'Copied' : 'Copy the link for the supplier'}
      </button>
      <p>They open it, connect their wallet and sign.</p>
    </div>
  )
}

/** The steps that need an amount or a date. */
function More({ step, card, pile, me }: Props & { step: Step; me: string }) {
  const { busy, dollars } = useLive()
  const about = { code: pile.at.code, card: card.id }
  const [text, setText] = useState(() =>
    plain(
      step === 'pay'
        ? card.owed
        : step === 'offer'
          ? (card.owed * 99n) / 100n
          : card.splitBy
            ? card.splitAmount
            : card.owed / 2n,
    ),
  )
  const { days, fee } = card.extension

  if (step === 'ask_date' || step === 'accept_date') {
    const ask = step === 'ask_date'
    const later = ask ? card.due + days * pile.rules.daySecs : card.newDue!
    const extra = Math.round((later - card.due) / pile.rules.daySecs)
    return (
      <div className="step">
        <button
          className={ask ? 'button quiet' : 'button'}
          disabled={busy !== null}
          onClick={() =>
            void act(
              ask ? 'Asking for more time' : 'Signing for more time',
              ask ? `Asked for ${extra} more days` : `Gave ${extra} more days`,
              (who) => pile.app[ask ? 'askDate' : 'acceptDate'](who, card.id, later),
              about,
            )
          }
        >
          {ask ? `Ask for ${extra} more days` : `Sign for ${extra} more days`}
        </button>
        <p>
          {ask
            ? 'It’s on the card you both signed. The date moves only if the holder signs again.'
            : 'The payer asked for this. The tokens stay locked until the new date.'}
          {fee > 0n && ` It adds ${dollarsText(fee)}.`}
        </p>
      </div>
    )
  }

  if (step === 'buy') {
    const price = card.ask!
    return (
      <div className="step">
        <button
          className="button"
          disabled={busy !== null}
          onClick={() =>
            void act('Buying the card', `Bought the card for ${dollarsText(price)}`, (who) => pile.app.buy(who, card.id, price), about)
          }
        >
          Buy the card for {dollarsText(price)}
        </button>
        <p>
          You get the key to {dollarsText(card.owed)}, which is {dollarsText(card.owed - price)} more
          than you pay now.
        </p>
      </div>
    )
  }

  const value = parseDollars(text)
  const least = step === 'agree' || step === 'decide' ? 0n : 1n
  const ok = value !== null && value >= least && value <= card.owed
  const short = step === 'pay' && ok && value > (dollars ?? 0n)
  const theirs = step === 'agree' && card.splitBy !== null && card.splitBy !== me
  const same = theirs && value === card.splitAmount
  const words = {
    pay: ['Pay the card in USDC', 'Pay', 'Paying the card', 'Paid'],
    offer: ['Or sell the card for', 'Offer it', 'Putting the card up for sale', 'Offered the card for'],
    agree: ['The supplier should get', same ? 'Agree' : 'Suggest', 'Sending your answer', same ? 'Agreed on' : 'Suggested'],
    decide: ['The supplier gets', 'Decide', 'Recording the decision', 'Decided on'],
  }[step as 'pay' | 'offer' | 'agree' | 'decide']
  const note = !ok
    ? `Pick an amount up to ${dollarsText(card.owed)}.`
    : step === 'pay'
      ? short
        ? `This wallet has ${dollarsText(dollars ?? 0n)} in USDC.`
        : value === card.owed
          ? 'This closes the card, and every token comes back.'
          : `${dollarsText(card.owed - value)} will still be owed.`
      : step === 'offer'
        ? 'A buyer pays you at once and takes over the key.'
        : `The other ${dollarsText(card.owed - value)} stays with the payer.`
  return (
    <form
      className="step"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ok || short) return
        void act(words[2]!, `${words[3]} ${dollarsText(value)}`, (who) => pile.app[step as 'pay' | 'offer' | 'agree' | 'decide'](who, card.id, value), about)
      }}
    >
      {theirs && (
        <p className="calm">The other side suggests {dollarsText(card.splitAmount)} for the supplier.</p>
      )}
      <label htmlFor={`${step}-amount`}>{words[0]}</label>
      <div className="row">
        <input
          id={`${step}-amount`}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-invalid={!ok || short}
        />
        <button className={step === 'offer' ? 'button quiet' : 'button'} disabled={busy !== null || !ok || short}>
          {words[1]}
        </button>
      </div>
      <p className={short ? 'bad' : ''}>{note}</p>
    </form>
  )
}

// ---- Is it covered? ----

/** What the locked tokens would bring in today, so nobody signs on trust. */
function Covered({ card, pile }: Props) {
  if (isOver(card) || !pile.for500) return null
  const today = (500n * DOLLAR * PRICE_ONE) / pile.for500
  const worth = (card.shares * today) / PRICE_ONE
  const sells = today >= card.floor
  return (
    <section className="covered">
      <h2>Is it covered?</h2>
      <dl>
        <div>
          <dt>Still owed</dt>
          <dd>{dollarsText(card.owed)}</dd>
        </div>
        <div>
          <dt>Locked tokens, at today’s price</dt>
          <dd>{dollarsText(worth)}</dd>
        </div>
        <div>
          <dt>Price today, and the lowest signed</dt>
          <dd>
            {priceText(today)}, {priceText(card.floor)}
          </dd>
        </div>
      </dl>
      <p className={sells ? '' : 'bad'}>
        {sells
          ? 'Yes. The key would sell today.'
          : 'Not today. The price is below the lowest one signed, so the key would not sell.'}
      </p>
    </section>
  )
}

function History({ card, pile }: Props) {
  const mine = useLive().history.filter((e) => e.card === card.id && e.code === pile.at.code)
  if (mine.length === 0) return null
  return (
    <section className="history" aria-label="What you did">
      <h2>What you did</h2>
      <ol>
        {mine.map((entry) => {
          const link = txLink(network, entry.hash)
          return (
            <li key={entry.hash}>
              <span>{entry.what}</span>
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

function Details({ card, pile, me }: Props & { me: string }) {
  const link = contractLink(network, pile.at.cards)
  const rows: [string, React.ReactNode][] = [
    ['Payer', <Key key="p" value={card.payer} me={me} />],
    ['Supplier', <Key key="s" value={card.supplier} me={me} />],
    ['Holder', <Key key="o" value={card.owner} me={me} />],
    ['Referee', <Key key="r" value={card.referee} me={me} />],
    ['Delivery', card.goodsOk ? 'Confirmed' : 'Not confirmed'],
    [
      'More time left',
      card.extension.times === 0 ? 'None' : `${card.extension.days} days, ${card.extension.times === 1 ? 'once' : `${card.extension.times} times`}`,
    ],
    ['Invoice fingerprint', <code key="i" title={card.invoice}>{card.invoice.slice(0, 12)}…</code>],
  ]
  return (
    <details>
      <summary>More about this card</summary>
      <dl>
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        {link && (
          <div>
            <dt>Contract</dt>
            <dd>
              <a href={link} target="_blank" rel="noreferrer">
                Look it up
              </a>
            </dd>
          </div>
        )}
      </dl>
    </details>
  )
}

const Key = ({ value, me }: { value: string; me: string }) => (
  <code title={value}>{value === me ? 'You' : shortKey(value)}</code>
)

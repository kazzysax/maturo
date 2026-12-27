import { useEffect, useState } from 'react'
import { txLink } from '../../../sdk/networks.ts'
import { dollarsText } from '../../../sdk/cards.ts'
import { Name, art } from '../bits.tsx'
import { LiveCardView } from './LiveCardView.tsx'
import { NewLiveCard } from './NewLiveCard.tsx'
import { shortKey, statusOf, stepsFor, isOver } from './rules.ts'
import {
  connect,
  connectTest,
  deployment,
  disconnect,
  dismiss,
  network,
  now,
  useLive,
  watch,
  type Pile,
} from './store.ts'

const real = network.name === 'mainnet'

/** The live app. The address says which card is open: #/live/USTRY/12 */
export function Live({ path }: { path: string }) {
  const store = useLive()
  const [making, setMaking] = useState(false)
  useEffect(watch, [])

  if (!deployment) return <NotYet />
  const [code, number] = path.split('/')
  const pile = store.piles?.find((p) => p.at.code === code) ?? null
  const card = pile?.cards.find((c) => c.id === Number(number)) ?? null

  return (
    <div className="app live">
      <header className="appbar">
        <Name />
        <Account />
      </header>
      {store.me && <Money onNew={() => setMaking(true)} />}
      {!store.me && !card ? (
        <Welcome />
      ) : store.piles === null ? (
        <main className="empty">
          <p role="status">
            {store.offline ? `${network.label} isn’t answering. Trying again.` : 'Reading the network…'}
          </p>
        </main>
      ) : card && pile ? (
        <main>
          <a className="back" href="#/live">
            All cards
          </a>
          <LiveCardView key={`${code}${card.id}`} card={card} pile={pile} />
        </main>
      ) : (
        <Table piles={store.piles} missing={number !== undefined} onNew={() => setMaking(true)} />
      )}
      <footer className="foot">
        <Note />
        <a className="link" href="#/">
          About contract cards
        </a>
      </footer>
      <Messages />
      {making && store.piles && (
        <NewLiveCard
          piles={store.piles}
          onClose={() => setMaking(false)}
          onMade={(token, id) => {
            setMaking(false)
            location.hash = `#/live/${token}/${id}`
          }}
        />
      )}
    </div>
  )
}

function Note() {
  return (
    <span className="note">
      {real
        ? 'Stellar mainnet. Real money. Nobody outside has checked this code yet.'
        : `${network.label}. Test money only, with no real value.`}
    </span>
  )
}

function Account() {
  const { me, connecting } = useLive()
  if (!me) {
    return (
      <button className="button small" disabled={connecting} onClick={() => void connect()}>
        {connecting ? 'Connecting…' : 'Connect wallet'}
      </button>
    )
  }
  return (
    <div className="account">
      <span title={me.publicKey()}>{shortKey(me.publicKey())}</span>
      <button
        className="link"
        onClick={() => void navigator.clipboard.writeText(me.publicKey()).catch(() => {})}
      >
        Copy address
      </button>
      <button className="link" onClick={disconnect}>
        Disconnect
      </button>
    </div>
  )
}

function Money({ onNew }: { onNew: () => void }) {
  const { dollars, piles } = useLive()
  return (
    <div className="money">
      <p>
        <span>USDC</span>
        <b>{dollars === null ? 'None yet' : dollarsText(dollars)}</b>
      </p>
      {piles
        ?.filter((pile) => pile.mine !== null && pile.mine > 0n)
        .map((pile) => (
          <p key={pile.at.code}>
            <span>{pile.at.code} savings, at today’s price</span>
            <b>{pile.for500 ? dollarsText((pile.mine! * 5_000_000_000n) / pile.for500) : 'No price'}</b>
          </p>
        ))}
      <button className="button" onClick={onNew} disabled={!piles}>
        New card
      </button>
    </div>
  )
}

function Welcome() {
  const { connecting, piles } = useLive()
  const rules = piles?.[0]?.rules
  return (
    <main className="empty">
      <img src={art('lock')} alt="" width="840" height="840" />
      <div>
        <h1>{real ? 'Use the savings you already have' : 'Try the live app with test money'}</h1>
        <p>
          Lock {listOf(deployment!.tokens.map((t) => t.code))} behind a bill, get the goods today,
          and pay in USDC by the date you both sign.
        </p>
        <button className="button big" disabled={connecting} onClick={() => void connect()}>
          {connecting ? 'Connecting…' : 'Connect Freighter'}
        </button>
        {!real && (
          <button className="link under" disabled={connecting} onClick={() => void connectTest()}>
            Use a test wallet instead
          </button>
        )}
        {real && (
          <ul className="warn">
            <li>This is real money, and nobody outside has checked this code yet.</li>
            {rules && (
              <li>
                One card can be {dollarsText(rules.maxCard, 0)} at most, and all open cards together{' '}
                {dollarsText(rules.maxOpen, 0)} for each token.
              </li>
            )}
            <li>
              The companies behind these tokens can freeze them or take them back. The tokens are not
              for people in the United States.
            </li>
          </ul>
        )}
      </div>
    </main>
  )
}

const listOf = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`

function Table(props: { piles: Pile[]; missing: boolean; onNew: () => void }) {
  const me = useLive().me?.publicKey() ?? ''
  const rows = props.piles.flatMap((pile) => pile.cards.map((card) => ({ pile, card })))
  const mine = rows.filter(({ card }) =>
    [card.payer, card.supplier, card.owner, card.referee].includes(me),
  )
  const forSale = rows.filter(
    ({ card }) => !mine.some((m) => m.card === card) && card.ask !== null && now() >= card.due,
  )
  if (mine.length + forSale.length === 0) {
    return (
      <main className="empty">
        <img src={art('goods')} alt="" width="840" height="840" />
        <div>
          <h1>{props.missing ? 'There is no card with that number' : 'No cards yet'}</h1>
          <p>
            Issue a card to a supplier, and send them its link to sign. Cards made out to this wallet
            show up here by themselves.
          </p>
          <button className="button big" onClick={props.onNew}>
            Issue a card
          </button>
        </div>
      </main>
    )
  }
  return (
    <main className="cards">
      {mine.length > 0 && <Rows title="Your cards" rows={mine} me={me} />}
      {forSale.length > 0 && <Rows title="Unpaid cards for sale" rows={forSale} me={me} />}
    </main>
  )
}

function Rows(props: { title: string; rows: { pile: Pile; card: Pile['cards'][number] }[]; me: string }) {
  return (
    <section>
      <h2>{props.title}</h2>
      <ul>
        {props.rows.map(({ pile, card }) => {
          const waits = !isOver(card) && stepsFor(card, props.me, pile.rules, now())
          const press = waits && waits.some((s) => ['sign', 'goods', 'accept_date', 'cash_out', 'agree', 'decide', 'collect'].includes(s))
          return (
            <li key={`${pile.at.code}${card.id}`}>
              <a href={`#/live/${pile.at.code}/${card.id}`}>
                <b>{dollarsText(card.amount)}</b>
                <span>{statusOf(card, now())}</span>
                <span>
                  {card.payer === props.me
                    ? `You owe ${shortKey(card.owner)}`
                    : card.owner === props.me
                      ? `Owed to you by ${shortKey(card.payer)}`
                      : card.ask
                        ? `${dollarsText(card.ask)} to buy`
                        : `Owed by ${shortKey(card.payer)}`}
                </span>
                <span>{pile.at.code} behind it</span>
                {press && <em>Needs you</em>}
              </a>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Messages() {
  const { busy, problem, notice, offline, me } = useLive()
  const link = notice?.hash ? txLink(network, notice.hash) : null
  useEffect(() => {
    if (!notice || busy) return
    const timer = setTimeout(dismiss, 8000)
    return () => clearTimeout(timer)
  }, [notice, busy])
  return (
    <div className="messages" aria-live="polite">
      {busy ? (
        <p>
          <i className="spin" /> {busy}. {real ? 'Check Freighter to sign it.' : ''}
        </p>
      ) : problem ? (
        <p className="problem">
          {problem}
          <button className="link" onClick={dismiss}>
            Close
          </button>
        </p>
      ) : notice ? (
        <p>
          {notice.text}
          {link && (
            <a href={link} target="_blank" rel="noreferrer">
              Proof
            </a>
          )}
        </p>
      ) : offline && me ? (
        <p className="problem">{network.label} isn’t answering. Trying again by itself.</p>
      ) : null}
    </div>
  )
}

function NotYet() {
  return (
    <div className="app">
      <header className="appbar">
        <Name />
      </header>
      <main className="empty">
        <img src={art('lock')} alt="" width="840" height="840" />
        <div>
          <h1>Not live on {network.label.replace('Stellar ', '')} yet</h1>
          <p>
            The contract is written and tried on a copy of mainnet, but it hasn’t been put there. You
            can play every side of a card with test money today.
          </p>
          <a className="button big" href="#/app">
            Open the test app
          </a>
        </div>
      </main>
    </div>
  )
}

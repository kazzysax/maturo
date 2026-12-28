import { useEffect, useState } from 'react'
import { contractLink, txLink } from '../../../sdk/networks.ts'
import { dollarsText, fingerprint, worthOf, type Card } from '../../../sdk/cards.ts'
import { Name, art } from '../bits.tsx'
import { CardView } from '../app/CardView.tsx'
import { DeskContext, type Desk } from '../app/desk.ts'
import { isOver, statusOf, type Role } from '../app/rules.ts'
import { deployment, network } from '../app/shared.ts'
import { NewCard, noteKey } from './NewCard.tsx'
import {
  NO_REFEREE,
  act,
  connect,
  disconnect,
  dismiss,
  getDollars,
  getReady,
  getTestTokens,
  now,
  refresh,
  short,
  useSession,
  view,
  watch,
} from './session.ts'
import { onPhone } from './wallet.ts'

export type Route = { page: 'home' } | { page: 'new' } | { page: 'card'; id: number; number: string }

export function routeOf(hash: string): Route {
  const card = /^#\/card\/(\d{1,9})(?:\?n=(.*))?$/.exec(hash)
  if (card) {
    let number = ''
    try {
      number = decodeURIComponent(card[2] ?? '').slice(0, 40)
    } catch {
      // A mangled link still opens the card.
    }
    return { page: 'card', id: Number(card[1]), number }
  }
  return { page: hash === '#/new' ? 'new' : 'home' }
}

const cardHash = (id: number, number: string) =>
  `#/card/${id}${number ? `?n=${encodeURIComponent(number)}` : ''}`

export function Live({ route }: { route: Route }) {
  const session = useSession()
  const id = route.page === 'card' ? route.id : null
  useEffect(watch, [])
  useEffect(() => {
    view(id)
    dismiss()
  }, [id])

  const on = session.status === 'on'
  return (
    <div className="app">
      <header className="appbar">
        <Name />
        <span className="pill">Testnet: test money, no real value</span>
        {on ? (
          <div className="who">
            <a href={`${network.explorer}/account/${session.address}`} target="_blank" rel="noreferrer">
              {short(session.address)}
            </a>
            <button className="link" onClick={disconnect}>
              Disconnect
            </button>
          </div>
        ) : (
          <button className="button small" onClick={() => void connect()} disabled={session.status === 'connecting'}>
            {session.status === 'connecting' ? 'Connecting…' : 'Connect wallet'}
          </button>
        )}
      </header>

      {on && session.wrongNetwork && (
        <p className="banner" role="alert">
          Freighter is on another network. Switch it to Testnet to sign anything.
        </p>
      )}

      {!deployment ? (
        <main>
          <h1>Not available on {network.label} yet</h1>
        </main>
      ) : route.page === 'card' ? (
        <CardPage id={route.id} number={route.number} />
      ) : !on ? (
        <Welcome />
      ) : route.page === 'new' ? (
        <main className="narrow">
          <a href="#/app">← My cards</a>
          <NewCard onMade={(made, number) => (location.hash = cardHash(made, number))} />
        </main>
      ) : (
        <Home />
      )}

      <Messages />
    </div>
  )
}

function Welcome() {
  const { problem, status } = useSession()
  return (
    <main className="empty">
      <img src={art('goods')} alt="" width="840" height="840" />
      <div>
        <h1>Connect your wallet</h1>
        <p>
          Draft a card for your supplier, send them the link, and pay by the date you both signed.
          Your key stays in Freighter.
        </p>
        {problem && (
          <p className="bad" role="alert">
            {problem}
          </p>
        )}
        <button className="button big" onClick={() => void connect()} disabled={status === 'connecting'}>
          {status === 'connecting' ? 'Waiting for Freighter…' : 'Connect wallet'}
        </button>
        <p className="help">
          {onPhone() ? (
            'Connecting needs the Freighter browser extension, so use a computer. On a phone you can open and read a card link.'
          ) : (
            <>
              No wallet yet?{' '}
              <a href="https://www.freighter.app" target="_blank" rel="noreferrer">
                Install Freighter
              </a>{' '}
              and switch it to Testnet.
            </>
          )}
        </p>
        <p className="help">
          <a href="#/try">Try without a wallet</a>
        </p>
      </div>
    </main>
  )
}

function Tokens() {
  const { account, price, rules, busy, history } = useSession()
  if (!account || !price || !rules) return <p role="status">Reading your wallet…</p>
  const money = (units: bigint) => dollarsText(units)
  const setup = history.filter((entry) => entry.card === 0).slice(0, 6)
  return (
    <section className="tokens" aria-label="Your wallet">
      <div className="money">
        <p>
          <span>Test XLM, for fees</span>
          <b>{account.exists ? (Number(account.xlm) / 1e7).toLocaleString('en-US', { maximumFractionDigits: 2 }) : '0'}</b>
        </p>
        <p>
          <span>Test dollars</span>
          <b>{account.dollars === null ? 'Not set up' : money(account.dollars)}</b>
        </p>
        <p>
          <span>Fund savings</span>
          <b>{money(worthOf(account.tokens, price.value))}</b>
        </p>
        <button className="button" disabled={busy !== null} onClick={() => void getTestTokens()}>
          Get test tokens
        </button>
      </div>
      <p className="help">
        Freighter asks you to approve each step (up to five the first time). The fund is a test
        stand-in: its “day” lasts {rules.daySecs} seconds, so savings grow far faster than real ones.{' '}
        <a href={contractLink(network, deployment!.fund)!} target="_blank" rel="noreferrer">
          Fund
        </a>
        {' · '}
        <a href={contractLink(network, deployment!.dollar)!} target="_blank" rel="noreferrer">
          Test dollar
        </a>
        {' · '}
        <a href={contractLink(network, deployment!.cards)!} target="_blank" rel="noreferrer">
          Card contract
        </a>
      </p>
      {setup.length > 0 && (
        <p className="help">
          Latest:{' '}
          {setup.map((entry) => (
            <a key={entry.hash} href={txLink(network, entry.hash)!} title={entry.what} target="_blank" rel="noreferrer">
              {entry.hash.slice(0, 6)}{' '}
            </a>
          ))}
        </p>
      )}
    </section>
  )
}

function partOf(card: Card, me: string): string {
  if (card.payer === me) return 'You pay'
  if (card.owner === me) return 'You get paid'
  if (card.supplier === me) return 'You sold this card'
  return 'You are the referee'
}

function Home() {
  const { cards, address, offline, rules } = useSession()
  return (
    <main className="home">
      <Tokens />
      <div className="listhead">
        <h1>My cards</h1>
        <a className="button" href="#/new">
          Draft a card
        </a>
      </div>
      {cards === null || !rules ? (
        offline ? (
          <p className="bad">
            The test network isn’t answering.{' '}
            <button className="link" onClick={() => void refresh(true)}>
              Try again
            </button>
          </p>
        ) : (
          <p role="status">Reading your cards from the network…</p>
        )
      ) : cards.length === 0 ? (
        <p className="help">
          No cards name this address yet. Draft one, or open the link a buyer sent you.
        </p>
      ) : (
        <ul className="mycards">
          {cards.map((card) => (
            <li key={card.id}>
              <a href={cardHash(card.id, localStorage.getItem(noteKey(card.id)) ?? '')} className={isOver(card) ? 'over' : ''}>
                <b>{dollarsText(card.amount)}</b>
                <span>
                  No. {card.id} · {partOf(card, address)}
                </span>
                <em>{statusOf(card, now())}</em>
              </a>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}

function CardPage({ id, number }: { id: number; number: string }) {
  const session = useSession()
  const { viewing: card, viewingProblem, rules, price, account, address, status, busy, offline, problem } = session
  if (viewingProblem) {
    return (
      <main className="narrow">
        <h1>Card not found</h1>
        <p>{viewingProblem}</p>
        <a href="#/app">Go to my cards</a>
      </main>
    )
  }
  if (!card || card.id !== id || !rules || !price) {
    return (
      <main className="narrow">
        <p role="status">{offline ? 'The test network isn’t answering. Trying again…' : 'Reading the card from the network…'}</p>
      </main>
    )
  }

  const on = status === 'on'
  const role: Role | null = !on
    ? null
    : card.payer === address
      ? 'payer'
      : card.supplier === address
        ? 'supplier'
        : card.owner === address
          ? 'buyer'
          : card.referee === address
            ? 'referee'
            : card.ask !== null
              ? 'buyer'
              : null
  const name = (who: string) => (on && who === address ? 'You' : short(who))
  const needsSetup = on && role && role !== 'payer' && account && account.dollars === null

  const desk: Desk = {
    live: true,
    rules,
    price,
    busy,
    history: session.history,
    dollars: account?.dollars ?? 0n,
    getDollars: {
      label: 'Get $1,000 test dollars',
      none: 'You need test dollars to pay. This stands in for your income.',
      run: () => void getDollars(),
    },
    now,
    you: () => `You, ${short(address)}`,
    name,
    payer: 'the payer',
    supplier: 'the supplier',
    signers: { payer: name(card.payer), supplier: name(card.supplier) },
    holder: (c) => (c.owner === address ? role : c.owner === c.supplier ? 'supplier' : 'buyer'),
    referee: (c) =>
      c.referee === NO_REFEREE
        ? `No referee: if the payer stops the card before confirming delivery and you don’t agree a split within ${Math.round(rules.refereeSecs / 60)} minutes, the tokens go back to the payer.`
        : `Referee: ${name(c.referee)}.`,
    span: (days) => {
      const real = (days * rules.daySecs) / 86_400
      return real >= 1 ? `${Math.round(real)} days` : `${Math.round(real * 1440)} minutes`
    },
    date: (unix) =>
      new Date(unix * 1000).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
    act,
    gate: !on ? (
      <div className="step">
        <p className="calm wrapany">
          This card is for the supplier at {card.supplier}. Connect that wallet to sign it
          {card.state === 0 ? '' : ', or the payer’s wallet to manage it'}.
        </p>
        {problem && <p className="bad" role="alert">{problem}</p>}
        <button className="button" onClick={() => void connect()} disabled={status === 'connecting'}>
          Connect wallet
        </button>
        {onPhone() && <p>Phone browsers can’t run the Freighter extension. Open this link on a computer.</p>}
      </div>
    ) : needsSetup ? (
      <div className="step">
        <button className="button" disabled={busy !== null} onClick={() => void getReady()}>
          Set up my wallet to get paid
        </button>
        <p>
          Adds free test XLM for fees if your account is new, then asks you to allow test dollars in
          Freighter. You need this before signing.
        </p>
      </div>
    ) : undefined,
  }

  return (
    <main>
      <a href="#/app">← My cards</a>
      {card.state === 0 && role === 'payer' && <Share id={card.id} number={number} />}
      <DeskContext.Provider value={desk}>
        <CardView key={card.id} card={card} role={role} />
      </DeskContext.Provider>
      {number && <Invoice card={card} number={number} />}
    </main>
  )
}

function Share({ id, number }: { id: number; number: string }) {
  const [copied, setCopied] = useState(false)
  const link = `${location.origin}${location.pathname}${cardHash(id, number)}`
  return (
    <section className="share" aria-label="Share with your supplier">
      <label htmlFor="share">Send this link to your supplier so they can sign</label>
      <div className="row">
        <input id="share" readOnly value={link} onFocus={(e) => e.target.select()} />
        <button
          className="button"
          onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </section>
  )
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

/** The card holds only a fingerprint, so the invoice is checked against it here. */
function Invoice({ card, number }: { card: Card; number: string }) {
  const [byNumber, setByNumber] = useState(false)
  const [byFile, setByFile] = useState<boolean | null>(null)
  useEffect(() => {
    void fingerprint(`invoice ${number}`).then((print) => setByNumber(hex(print) === card.invoice))
  }, [number, card.invoice])
  return (
    <section className="invoice" aria-label="Invoice">
      <b>Invoice {number}</b>
      {byNumber ? (
        <p className="help">This number matches the fingerprint on the card.</p>
      ) : (
        <>
          <label htmlFor="check">
            The number comes from the link. To check the invoice, choose your copy of the file.
          </label>
          <input
            id="check"
            type="file"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void file.arrayBuffer().then(fingerprint).then((print) => setByFile(hex(print) === card.invoice))
            }}
          />
          {byFile !== null && (
            <p className={byFile ? 'help' : 'help bad'}>
              {byFile ? 'This file matches the card.' : 'This file does not match the card.'}
            </p>
          )}
        </>
      )}
    </section>
  )
}

function Messages() {
  const { busy, problem: found, notice, offline, status } = useSession()
  // Until a wallet is connected, the page itself says what went wrong, next to the button.
  const problem = status === 'on' ? found : null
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
          <i className="spin" /> {busy}…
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
      ) : offline ? (
        <p className="problem">{network.label} isn’t answering. Trying again by itself.</p>
      ) : null}
    </div>
  )
}

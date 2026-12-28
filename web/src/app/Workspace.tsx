import { useEffect, useState } from 'react'
import { txLink } from '../../../sdk/networks.ts'
import { dollarsText, worthOf } from '../../../sdk/cards.ts'
import { Name, NetworkNote, art } from '../bits.tsx'
import { CardView } from './CardView.tsx'
import { DeskContext, type Desk } from './desk.ts'
import { NewCard } from './NewCard.tsx'
import { PRESSING, actionsFor, isOver, statusOf } from './rules.ts'
import {
  PEOPLE,
  ROLES,
  deployment,
  dismiss,
  network,
  now,
  openWallets,
  act,
  nameOf,
  takeSales,
  roleOf,
  startOver,
  useStore,
  watch,
  type Role,
} from './store.ts'

export function Workspace() {
  const store = useStore()
  const [role, setRole] = useState<Role>('payer')
  const [picked, setPicked] = useState<number | null>(null)
  const [making, setMaking] = useState(false)
  useEffect(watch, [])

  if (!deployment) return <Closed />
  if (store.stage !== 'ready') return <Welcome />

  const card = store.cards.find((c) => c.id === picked) ?? store.cards[0] ?? null
  const waiting = (who: Role) =>
    store.rules !== null &&
    store.cards.some((c) =>
      actionsFor(c, who, roleOf(c.owner), store.rules!, now()).some((s) => PRESSING.includes(s)),
    )

  const desk = (): Desk => ({
    live: false,
    rules: store.rules!,
    price: store.price!,
    busy: store.busy,
    history: store.history,
    dollars: store.money.payer.dollars,
    getDollars: {
      label: 'Take in $1,000 of sales',
      none: 'You have no dollars yet, only savings. Press this when your own sales come in, then pay the card.',
      run: () => void takeSales(),
    },
    now,
    you: (who) => PEOPLE[who].name,
    name: nameOf,
    payer: PEOPLE.payer.short,
    supplier: PEOPLE.supplier.short,
    signers: { payer: PEOPLE.payer.short, supplier: PEOPLE.supplier.short },
    holder: (c) => roleOf(c.owner),
    referee: (c) => nameOf(c.referee),
    span: (days) => `${days} days`,
    date: (unix) => new Date(unix * 1000).toLocaleDateString('en-GB'),
    act,
  })

  return (
    <div className="app">
      <p className="walkthrough">
        <b>Try without a wallet.</b> A walkthrough with made-up people and throwaway keys kept in this
        browser. <a href="#/app">Use your own wallet</a>
      </p>
      <header className="appbar">
        <Name />
        <div className="people" role="group" aria-label="Whose side you are on">
          {ROLES.map((who) => (
            <button key={who} aria-pressed={who === role} onClick={() => setRole(who)}>
              <b>{PEOPLE[who].name}</b>
              <small>{PEOPLE[who].job}</small>
              {who !== role && waiting(who) && (
                <span className="dot">
                  <span className="hidden">Something to do here</span>
                </span>
              )}
            </button>
          ))}
        </div>
      </header>

      <Money role={role} onNew={() => setMaking(true)} />

      {card && store.rules && store.price ? (
        <main>
          {store.cards.length > 1 && (
            <nav className="hand" aria-label="Cards">
              {store.cards.map((c) => (
                <button
                  key={c.id}
                  aria-current={c.id === card.id}
                  onClick={() => setPicked(c.id)}
                  className={isOver(c) ? 'over' : ''}
                >
                  <b>{dollarsText(c.amount, 0)}</b>
                  <span>{statusOf(c, now())}</span>
                </button>
              ))}
            </nav>
          )}
          <DeskContext.Provider value={desk()}>
            <CardView key={card.id} card={card} role={role} onRole={setRole} />
          </DeskContext.Provider>
        </main>
      ) : (
        <main className="empty">
          {store.loaded ? (
            <>
              <img src={art('lock')} alt="" width="840" height="840" />
              <div>
                <h1>Ada needs $500 of medicine</h1>
                <p>
                  The pharmacy has $2,000 of savings in the fund and no dollars. Issue a contract
                  card, so the supplier can deliver today.
                </p>
                <button
                  className="button big"
                  onClick={() => {
                    setRole('payer')
                    setMaking(true)
                  }}
                >
                  Issue the first card
                </button>
              </div>
            </>
          ) : (
            <p role="status">Reading the network…</p>
          )}
        </main>
      )}

      <footer className="foot">
        <NetworkNote />
        <button className="link" onClick={startOver}>
          Start again with new wallets
        </button>
      </footer>

      <Messages />
      {making && (
        <NewCard
          onClose={() => setMaking(false)}
          onMade={(id) => {
            setMaking(false)
            setPicked(id)
          }}
        />
      )}
    </div>
  )
}

function Money({ role, onNew }: { role: Role; onNew: () => void }) {
  const { money, price } = useStore()
  const mine = money[role]
  return (
    <div className="money">
      <p>
        <span>Dollars</span>
        <b>{dollarsText(mine.dollars)}</b>
      </p>
      {role === 'payer' && price && (
        <p>
          <span>Free savings, earning {(price.rateBps / 100).toFixed(2)}% a year</span>
          <b>{dollarsText(worthOf(mine.tokens, price.value))}</b>
        </p>
      )}
      {role === 'payer' && (
        <button className="button" onClick={onNew} disabled={!price}>
          New card
        </button>
      )}
    </div>
  )
}

function Messages() {
  const { busy, problem, notice, offline } = useStore()
  const link = notice?.hash ? txLink(network, notice.hash) : null
  useEffect(() => {
    if (!notice || busy) return
    const timer = setTimeout(dismiss, 6000)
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

const SETUP = [
  ['wallets', 'Making four test wallets'],
  ['approved', 'Getting the pharmacy approved by the stand-in fund'],
  ['fund', 'Putting its $2,000 of savings in the fund'],
] as const

function Welcome() {
  const { stage, opened, problem } = useStore()
  const busy = stage === 'opening'
  return (
    <Shell picture="goods">
      <h1>{busy ? 'Getting everyone ready' : 'Play every side of one card'}</h1>
      {busy ? (
        <ol className="setup" aria-live="polite">
          {SETUP.map(([key, text], i) => (
            <li
              key={key}
              className={opened.includes(key) ? 'done' : i === opened.length ? 'doing' : ''}
            >
              {text}
            </li>
          ))}
        </ol>
      ) : (
        <>
          <p>
            You’ll be Ada, who needs goods and has only savings. You’ll also be her supplier, a
            buyer and a referee. Each one gets a test wallet, kept only in this browser.
          </p>
          {problem && <p className="bad">{problem}</p>}
          <button className="button big" onClick={() => void openWallets()}>
            Make the test wallets
          </button>
        </>
      )}
    </Shell>
  )
}

function Closed() {
  return (
    <Shell picture="lock">
      <h1>Not on {network.label} yet</h1>
      <p>
        Run <code>npm run deploy</code> to put the contracts there, then load this page again.
      </p>
    </Shell>
  )
}

function Shell(props: { picture: string; children: React.ReactNode }) {
  return (
    <div className="app">
      <header className="appbar">
        <Name />
      </header>
      <main className="empty">
        <img src={art(props.picture)} alt="" width="840" height="840" />
        <div>{props.children}</div>
      </main>
      <footer className="foot">
        <NetworkNote />
      </footer>
    </div>
  )
}

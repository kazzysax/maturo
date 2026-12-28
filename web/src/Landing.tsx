import brand from '../../brand.json'
import { ContractCard } from './ContractCard.tsx'
import { Name, NetworkNote, art } from './bits.tsx'
import { connect } from './live/session.ts'

const MOMENTS = [
  {
    picture: 'lock',
    title: 'Issue the card',
    text: 'You need goods or a service and have no dollars today. You issue a card and lock fund tokens behind it, worth 2% more than the amount.',
  },
  {
    picture: 'goods',
    title: 'Sign and deliver',
    text: 'The supplier can see the tokens are there, signs, and delivers. You keep your savings, and they keep earning.',
  },
  {
    picture: 'back',
    title: 'Pay by the date',
    text: 'Pay in dollars, at once or in parts. After the last one the card closes, and every token comes back with its interest.',
  },
  {
    picture: 'key',
    title: 'Or the key passes',
    text: 'If the date passes unpaid, your supplier gets the key. They cash out what is owed, or sell the card. The rest is yours.',
  },
]

const LINES = [
  ['The amount', 'What is owed, in dollars. Anyone may pay it for you.'],
  ['The end date', 'Until then nothing is sold, even if the fund’s price dips.'],
  ['What is behind it', 'Fund tokens, locked by the contract. Nobody can take them out early.'],
  ['More time', 'How long, and how often, is agreed on day one. Both sides sign to use it.'],
  ['Two signatures', 'Nothing on the card changes after that unless both sign again.'],
]

const KEY = [
  ['It works only after the end date.', 'Before that it does nothing, for anyone.'],
  ['It opens only what is owed.', 'If $300 of $500 is paid, it opens $200. The rest goes back.'],
  ['It pays dollars, never tokens.', 'Real fund tokens can only be held by approved wallets.'],
  ['It can be sold with the card.', 'A buyer pays the supplier at once, and waits for the fund.'],
]

const TROUBLE = [
  [
    'The goods never arrive',
    'You stop the card before the end date. You and the supplier agree on a split, or the referee named on the card decides.',
  ],
  [
    'You need more time',
    'You ask for the extension on the card. If the supplier signs, the date moves.',
  ],
  [
    'The fund’s price drops',
    'The extra 2% covers a small dip. After a bigger one the supplier gets all there is, and you still owe the rest.',
  ],
  [
    'The fund pays out late',
    'The card waits, and nobody can take the money out. It goes to the supplier when it lands.',
  ],
  ['The supplier never signs', 'You take everything back whenever you like.'],
]

export function Landing() {
  return (
    <>
      <div className="hero">
        <picture>
          <source media="(max-width: 760px)" srcSet={art('hero-phone')} />
          <img
            src={art('hero')}
            alt="A white contract card for $500, signed by both sides, held up by three glass coins"
            width="1920"
            height="1080"
          />
        </picture>
        <header className="bar">
          <Name />
          <nav aria-label="Main">
            <a href="#how" onClick={jump('how')}>
              How it works
            </a>
            <a href="#trouble" onClick={jump('trouble')}>
              If things go wrong
            </a>
            <a className="button small" href="#/app" onClick={() => void connect()}>
              Connect wallet
            </a>
          </nav>
        </header>
        <div className="pitch">
          <h1>
            {brand.line.map((sentence) => (
              <span key={sentence}>{sentence} </span>
            ))}
          </h1>
          <p>
            For a business with savings on Stellar and no dollars today. A contract card puts those
            savings behind your word, so your supplier can deliver.
          </p>
          <a className="button big" href="#/app" onClick={() => void connect()}>
            Connect wallet
          </a>
          <a className="try" href="#/try">
            Try without a wallet
          </a>
        </div>
      </div>

      <main>
        <section id="how" className="wrap">
          <h2>One card, from handshake to paid</h2>
          <ol className="moments">
            {MOMENTS.map((moment) => (
              <li key={moment.picture}>
                <img src={art(moment.picture)} alt="" width="840" height="840" loading="lazy" />
                <h3>{moment.title}</h3>
                <p>{moment.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="wrap anatomy">
          <div className="holder">
            <ContractCard
              face={{
                number: 'No. 0142',
                amount: '$500.00',
                line: 'Pay by 25 January',
                rows: [
                  ['Goods from', 'Your supplier'],
                  ['Owed by', 'You'],
                  ['Behind it', '510 fund tokens'],
                  ['More time', '15 days, once'],
                ],
                payer: 'You',
                supplier: 'Supplier',
                signed: { payer: true, supplier: true },
              }}
            />
          </div>
          <div>
            <h2>The whole deal is on the card</h2>
            <dl className="lines">
              {LINES.map(([name, text]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="keyhole">
          <div className="wrap">
            <img src={art('key-honey')} alt="" width="480" height="480" loading="lazy" />
            <div>
              <h2>What the key opens</h2>
              <ul>
                {KEY.map(([rule, why]) => (
                  <li key={rule}>
                    <b>{rule}</b> {why}
                  </li>
                ))}
              </ul>
              <p className="aside">
                Real funds take one to three working days to pay out, so a supplier who cashes out
                waits that long. The card says so before anyone signs.
              </p>
            </div>
          </div>
        </section>

        <section id="trouble" className="wrap">
          <h2>If things go wrong</h2>
          <dl className="trouble">
            {TROUBLE.map(([what, then]) => (
              <div key={what}>
                <dt>{what}</dt>
                <dd>{then}</dd>
              </div>
            ))}
          </dl>
          <p className="aside">
            No one at {brand.name} can move, pause or redirect locked tokens. The card contract has
            no admin key.
          </p>
        </section>

        <section className="wrap honest">
          <div>
            <h3>What is real here</h3>
            <p>
              The card contract, every signature and every payment. Each one is a
              transaction you can look up on the network.
            </p>
          </div>
          <div>
            <h3>What is a stand-in</h3>
            <p>
              The fund and the dollars. Real funds only accept investors they have approved, so ours
              copies their rules: approved wallets, a rising price and a payout delay. One day lasts
              ten seconds, so interest grows much faster than real.
            </p>
          </div>
          <a className="button big" href="#/app" onClick={() => void connect()}>
            Connect wallet
          </a>
        </section>
      </main>
      <footer className="wrap foot">
        <Name />
        <NetworkNote />
      </footer>
    </>
  )
}

/** The hash is the page address here, so in-page links scroll by hand. */
const jump = (id: string) => (event: React.MouseEvent) => {
  event.preventDefault()
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
}

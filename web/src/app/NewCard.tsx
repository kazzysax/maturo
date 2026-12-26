import { useState } from 'react'
import { dollarsText, fingerprint, parseDollars, tokensFor, worthOf } from '../../../sdk/cards.ts'
import { ContractCard } from '../ContractCard.tsx'
import { Dialog } from '../bits.tsx'
import { EXTENSIONS, TERMS, dateText } from './rules.ts'
import { PEOPLE, act, addressOf, app, now, useStore } from './store.ts'

const newNumber = () => `INV-${1000 + Math.floor(Math.random() * 9000)}`

export function NewCard(props: { onClose: () => void; onMade: (id: number) => void }) {
  const { price, rules, money, busy, problem } = useStore()
  const [text, setText] = useState('500')
  const [days, setDays] = useState(14)
  const [more, setMore] = useState(2)
  const [number, setNumber] = useState(newNumber)
  const [file, setFile] = useState<File | null>(null)

  const extension = EXTENSIONS[more]!
  const amount = parseDollars(text)
  const tokens = amount ? tokensFor(amount, price!.value) : 0n
  const locked = worthOf(tokens, price!.value)
  const trouble =
    amount === null || amount === 0n
      ? 'Type an amount, like 500 or 1,250.50.'
      : tokens > money.payer.tokens
        ? `That needs ${dollarsText(locked)} of savings. There is ${dollarsText(worthOf(money.payer.tokens, price!.value))} free.`
        : null

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (trouble || !amount) return
    const invoice = await fingerprint(file ? await file.arrayBuffer() : `invoice ${number}`)
    const id = await act('payer', 'Issuing the card', 'Issued the card and locked the tokens', (key) =>
      app!.createCard(
        key,
        {
          supplier: addressOf('supplier'),
          referee: addressOf('referee'),
          amount,
          // The card starts when the network confirms it, a ledger from now.
          due: Math.ceil(now()) + 4 + days * rules!.daySecs,
          invoice,
          extension: extension.value,
        },
        tokens,
      ),
    )
    if (typeof id === 'number') props.onMade(id)
  }

  return (
    <Dialog title="New contract card" onClose={props.onClose}>
      <div className="newcard">
        <form onSubmit={(e) => void submit(e)}>
          <label htmlFor="amount">Amount in dollars</label>
          <input
            id="amount"
            className="amount"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby="amount-help"
            aria-invalid={trouble !== null}
          />
          <p className={trouble ? 'help bad' : 'help'} id="amount-help">
            {trouble ?? `${dollarsText(locked)} of your savings goes behind it: the amount plus 2%.`}
          </p>
          <fieldset>
            <legend>End date</legend>
            <div className="choices">
              {TERMS.map((n) => (
                <label key={n}>
                  <input type="radio" name="days" checked={days === n} onChange={() => setDays(n)} />
                  <span>{n} days</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>More time, if both sign</legend>
            <div className="choices">
              {EXTENSIONS.map((option, i) => (
                <label key={option.label}>
                  <input type="radio" name="more" checked={more === i} onChange={() => setMore(i)} />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="half">
            <div>
              <label htmlFor="number">Invoice number</label>
              <input
                id="number"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="file">Invoice file (optional)</label>
              <input id="file" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </div>
          </div>
          <p className="help">Only a fingerprint of the invoice goes on the network.</p>
          {problem && <p className="bad">{problem}</p>}
          <button className="button big" disabled={trouble !== null || busy !== null}>
            {busy ? 'Waiting for the network…' : 'Sign and issue the card'}
          </button>
        </form>
        <div className="preview" aria-hidden="true">
          <ContractCard
            face={{
              number: number || 'No number',
              amount: dollarsText(amount ?? 0n),
              line: `Pay by ${dateText(now(), days)}`,
              rows: [
                ['Goods from', PEOPLE.supplier.name],
                ['Owed by', PEOPLE.payer.name],
                ['Behind it', `${dollarsText(locked, 0)} of fund tokens`],
                ['More time', extension.label],
              ],
              payer: PEOPLE.payer.short,
              supplier: PEOPLE.supplier.short,
              signed: { payer: busy !== null, supplier: false },
            }}
          />
          <p>One day takes {rules!.daySecs} seconds here, so {days} days take{' '}
            {duration(days * rules!.daySecs)}.</p>
        </div>
      </div>
    </Dialog>
  )
}

const duration = (secs: number) =>
  secs < 90 ? `${secs} seconds` : `about ${Math.round(secs / 30) / 2} minutes`

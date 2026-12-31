import { useState } from 'react'
import { StrKey } from '@stellar/stellar-sdk'
import { dollarsText, fingerprint, parseDollars, tokensFor, worthOf } from '../../../sdk/cards.ts'
import { app } from '../app/shared.ts'
import { act, now, short, useSession, NO_REFEREE } from './session.ts'

const DAY = 86_400
/** A card is kept on the network for 120 days after its last step. */
const LONGEST = 90 * DAY
const TERMS = [
  ['30 minutes', 1800],
  ['1 day', DAY],
  ['7 days', 7 * DAY],
  ['30 days', 30 * DAY],
  ['Pick a date', 0],
] as const
const MORE = [
  ['None', 0],
  ['7 days, once', 7],
  ['15 days, once', 15],
] as const

const local = (unix: number) => {
  const d = new Date(unix * 1000)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export const noteKey = (id: number) => `maturo:invoice:${app!.at.cards}:${id}`

export function NewCard(props: { onMade: (id: number, number: string) => void }) {
  const { account, price, rules, busy, address } = useSession()
  const [supplier, setSupplier] = useState('')
  const [text, setText] = useState('')
  const [term, setTerm] = useState(2)
  const [picked, setPicked] = useState(() => local(now() + 14 * DAY))
  const [more, setMore] = useState(1)
  const [number, setNumber] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [referee, setReferee] = useState('')
  const [tried, setTried] = useState(false)

  if (!account || !price || !rules) return <p role="status">Reading your wallet…</p>

  const amount = parseDollars(text)
  const tokens = amount ? tokensFor(amount, price.value) : 0n
  const locked = worthOf(tokens, price.value)
  const free = worthOf(account.tokens, price.value)
  const to = supplier.trim()
  const judge = referee.trim()
  const seconds = TERMS[term]![1]
  const due = () => (seconds ? Math.ceil(now()) + seconds : Math.floor(Date.parse(picked) / 1000))
  const ahead = due() - now()

  const wrong = {
    supplier: !StrKey.isValidEd25519PublicKey(to)
      ? 'Paste your supplier’s Stellar address. It starts with G and has 56 characters.'
      : to === address
        ? 'That is your own address. The supplier has to be someone else.'
        : null,
    amount:
      amount === null || amount === 0n
        ? 'Type an amount, like 500 or 1,250.50.'
        : tokens > account.tokens
          ? `That needs ${dollarsText(locked)} of savings. You have ${dollarsText(free)} free.`
          : null,
    due: !(ahead >= 300)
      ? 'Pick a time at least five minutes from now.'
      : ahead > LONGEST + 60
        ? 'Pick a date within 90 days.'
        : null,
    number: number.trim() ? null : 'Give the invoice a number or name.',
    file: file && file.size > 20_000_000 ? 'Choose a file under 20 MB.' : null,
    referee: !judge
      ? null
      : !StrKey.isValidEd25519PublicKey(judge)
        ? 'That is not a Stellar address.'
        : judge === address || judge === to
          ? 'The referee has to be a third person.'
          : null,
  }
  const show = (key: keyof typeof wrong, typed: unknown) =>
    (tried || typed) && wrong[key] ? <p className="help bad">{wrong[key]}</p> : null

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (!amount || Object.values(wrong).some(Boolean)) return
    const name = number.trim()
    const invoice = await fingerprint(file ? await file.arrayBuffer() : `invoice ${name}`)
    const days = MORE[more]![1]
    const id = await act('payer', 'Issuing the card', 'Issued the card and locked the tokens', (key) =>
      app!.createCard(
        key,
        {
          supplier: to,
          referee: judge || NO_REFEREE,
          amount,
          due: due(),
          invoice,
          extension: {
            times: days ? 1 : 0,
            // The contract counts in fund days, which are short on this network.
            days: Math.round((days * DAY) / rules.daySecs),
            fee: 0n,
          },
        },
        tokens,
      ),
    )
    if (typeof id === 'number') {
      localStorage.setItem(noteKey(id), name)
      props.onMade(id, name)
    }
  }

  return (
    <form className="draft" onSubmit={(e) => void submit(e)} noValidate>
      <h1>Draft a card</h1>
      <label htmlFor="supplier">Supplier’s wallet address</label>
      <input
        id="supplier"
        autoComplete="off"
        spellCheck={false}
        placeholder="G…"
        value={supplier}
        onChange={(e) => setSupplier(e.target.value)}
      />
      {show('supplier', supplier)}
      <label htmlFor="amount">Amount in stables</label>
      <input
        id="amount"
        inputMode="decimal"
        autoComplete="off"
        placeholder="500"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {show('amount', text) ?? (
        <p className="help">
          {amount
            ? `${dollarsText(locked)} of your savings is locked behind it: the amount plus 2%.`
            : `You have ${dollarsText(free)} of savings to lock.`}
        </p>
      )}
      <fieldset>
        <legend>Due in</legend>
        <div className="choices">
          {TERMS.map(([label], i) => (
            <label key={label}>
              <input type="radio" name="term" checked={term === i} onChange={() => setTerm(i)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {!seconds && (
        <input
          type="datetime-local"
          aria-label="Due date and time"
          value={picked}
          onChange={(e) => setPicked(e.target.value)}
        />
      )}
      {show('due', !seconds)}
      <p className="help">Your supplier has to sign before this time.</p>
      <fieldset>
        <legend>More time, if both sign</legend>
        <div className="choices">
          {MORE.map(([label], i) => (
            <label key={label}>
              <input type="radio" name="more" checked={more === i} onChange={() => setMore(i)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label htmlFor="number">Invoice number</label>
      <input id="number" maxLength={40} value={number} onChange={(e) => setNumber(e.target.value)} />
      {show('number', false)}
      <label htmlFor="file">Invoice file (optional)</label>
      <input id="file" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      {show('file', true)}
      <p className="help">The file stays on this device. Only its fingerprint goes on the network.</p>
      <details>
        <summary>Advanced: name a referee</summary>
        <label htmlFor="referee">Referee’s wallet address (optional)</label>
        <input
          id="referee"
          autoComplete="off"
          spellCheck={false}
          value={referee}
          onChange={(e) => setReferee(e.target.value)}
        />
        {show('referee', referee)}
        <p className="help">
          Without one, a card you stop before confirming delivery returns your tokens after{' '}
          {Math.round(rules.refereeSecs / 60)} minutes unless you and the supplier agree a split.
          A referee {judge ? `(${short(judge)}) ` : ''}can decide within that time.
        </p>
      </details>
      <button className="button big" disabled={busy !== null}>
        {busy ? 'Waiting…' : 'Sign and issue the card'}
      </button>
    </form>
  )
}

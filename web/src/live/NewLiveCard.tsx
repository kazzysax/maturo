import { useEffect, useState } from 'react'
import { StrKey } from '@stellar/stellar-sdk'
import { DOLLAR, dollarsText, fingerprint, parseDollars } from '../../../sdk/cards.ts'
import { guarantee } from '../../../sdk/live.ts'
import { ContractCard } from '../ContractCard.tsx'
import { Dialog } from '../bits.tsx'
import { dateText } from '../app/rules.ts'
import { shortKey } from './rules.ts'
import { act, now, useLive, type Pile } from './store.ts'

const TERMS = [7, 30, 60]
const MORE = [
  { label: 'None', times: 0, days: 0 },
  { label: '7 days, once', times: 1, days: 7 },
  { label: '15 days, once', times: 1, days: 15 },
]
/** Token amounts have seven decimals. Four are enough to read. */
export const tokensText = (units: bigint) =>
  (Number(units) / 1e7).toLocaleString('en-US', { maximumFractionDigits: 4 })
/** A price per token, from nine decimals. */
export const priceText = (price: bigint) => `$${(Number(price) / 1e9).toFixed(4)}`

export function NewLiveCard(props: {
  piles: Pile[]
  onClose: () => void
  onMade: (code: string, id: number) => void
}) {
  const { me, busy, problem } = useLive()
  const own = me!.publicKey()
  const [code, setCode] = useState(
    () => (props.piles.find((p) => p.mine) ?? props.piles[0]!).at.code,
  )
  const [text, setText] = useState('500')
  const [supplier, setSupplier] = useState('')
  const [referee, setReferee] = useState('')
  const [days, setDays] = useState(30)
  const [more, setMore] = useState(2)
  const [number, setNumber] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const pile = props.piles.find((p) => p.at.code === code)!
  const canReceive = useCanReceive(pile, supplier)

  const amount = parseDollars(text)
  const quoted = pile.for500 && { dollars: 500n * DOLLAR, tokens: pile.for500 }
  const deal = quoted && amount ? guarantee(amount, quoted, BigInt(pile.at.cushionBps)) : null
  const room = pile.rules.maxOpen - pile.open
  const most = room < pile.rules.maxCard ? room : pile.rules.maxCard

  const amountTrouble =
    !amount
      ? 'Type an amount, like 500 or 1,250.50.'
      : amount > most
        ? `The most a card can be right now is ${dollarsText(most)}.`
        : !deal
          ? 'The exchange isn’t giving a price right now. Try again in a minute.'
          : deal.shares > (pile.mine ?? 0n)
            ? `That needs ${tokensText(deal.shares)} ${code}. This wallet has ${tokensText(pile.mine ?? 0n)}.`
            : null
  const wrong = (key: string) => key !== '' && !StrKey.isValidEd25519PublicKey(key.trim())
  const people = [own, supplier.trim(), referee.trim()]
  const peopleTrouble =
    wrong(supplier) || wrong(referee)
      ? 'A Stellar address starts with G and has 56 characters.'
      : supplier && referee && new Set(people).size < 3
        ? 'You, the supplier and the referee must be three different wallets.'
        : canReceive === false
          ? 'This supplier’s wallet can’t receive USDC yet. They can sign once they add USDC to it.'
          : null
  const blocked = !supplier || !referee || (peopleTrouble !== null && canReceive !== false)
  const extension = MORE[more]!

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (amountTrouble || blocked || !amount || !deal) return
    const invoice = await fingerprint(file ? await file.arrayBuffer() : `invoice ${number}`)
    // Priced again now, because the form may have been open for a while.
    const tokens = await pile.app.quote(500n * DOLLAR).catch(() => null)
    const fresh = tokens
      ? guarantee(amount, { dollars: 500n * DOLLAR, tokens }, BigInt(pile.at.cushionBps))
      : deal
    const id = await act(
      'Issuing the card',
      'Issued the card and locked the tokens',
      (who) =>
        pile.app.create(
          who,
          {
            supplier: supplier.trim(),
            referee: referee.trim(),
            amount,
            due: Math.ceil(now()) + Math.min(60, pile.rules.daySecs) + days * pile.rules.daySecs,
            invoice,
            extension: { times: extension.times, days: extension.days, fee: 0n },
            floor: fresh.floor,
          },
          fresh.shares,
        ),
      { code },
    )
    if (typeof id === 'bigint' || typeof id === 'number') props.onMade(code, Number(id))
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
            aria-invalid={amountTrouble !== null}
          />
          <p className={amountTrouble ? 'help bad' : 'help'} id="amount-help">
            {amountTrouble ??
              `${tokensText(deal!.shares)} ${code} goes behind it: the amount plus ${pile.at.cushionBps / 100}%.`}
          </p>
          {props.piles.length > 1 && (
            <fieldset>
              <legend>What goes behind it</legend>
              <div className="choices">
                {props.piles.map((p) => (
                  <label key={p.at.code}>
                    <input
                      type="radio"
                      name="token"
                      checked={p.at.code === code}
                      onChange={() => setCode(p.at.code)}
                    />
                    <span>{p.at.code}</span>
                  </label>
                ))}
              </div>
              <p className="help">{pile.at.about}.</p>
            </fieldset>
          )}
          <label htmlFor="supplier">Supplier’s Stellar address</label>
          <input
            id="supplier"
            autoComplete="off"
            spellCheck={false}
            placeholder="G…"
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
          />
          <label htmlFor="referee">Referee’s Stellar address</label>
          <input
            id="referee"
            autoComplete="off"
            spellCheck={false}
            placeholder="G…"
            value={referee}
            onChange={(e) => setReferee(e.target.value)}
          />
          <p className={peopleTrouble ? 'help bad' : 'help'}>
            {peopleTrouble ??
              'The referee decides only if you stop the card. Pick someone you both trust.'}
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
              {MORE.map((option, i) => (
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
                required={!file}
              />
            </div>
            <div>
              <label htmlFor="file">Invoice file (optional)</label>
              <input id="file" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </div>
          </div>
          <p className="help">
            Only a fingerprint of the invoice goes on the network. The amount and the addresses are
            public.
          </p>
          {problem && <p className="bad">{problem}</p>}
          <button className="button big" disabled={amountTrouble !== null || blocked || busy !== null}>
            {busy ? 'Waiting for your signature…' : 'Sign and issue the card'}
          </button>
        </form>
        <div className="preview" aria-hidden="true">
          <ContractCard
            face={{
              number: number || 'No number',
              amount: dollarsText(amount ?? 0n),
              line: `Pay by ${dateText(now(), days)}`,
              rows: [
                ['Goods from', supplier ? shortKey(supplier.trim()) : 'Your supplier'],
                ['Owed by', 'You'],
                ['Behind it', deal ? `${tokensText(deal.shares)} ${code}` : code],
                ['Lowest price', deal ? priceText(deal.floor) : ''],
              ],
              payer: busy ? 'You' : 'Payer',
              supplier: 'Supplier',
              signed: { payer: busy !== null, supplier: false },
            }}
          />
          <p>
            If the card goes unpaid, the tokens can’t be sold for less than the lowest price. Today’s
            is {deal ? priceText(deal.today) : 'not known'}.
          </p>
        </div>
      </div>
    </Dialog>
  )
}

/** False when this address can't hold USDC. Null while it isn't known. */
function useCanReceive(pile: Pile, key: string) {
  const [answer, setAnswer] = useState<{ key: string; ok: boolean } | null>(null)
  const address = key.trim()
  useEffect(() => {
    if (!StrKey.isValidEd25519PublicKey(address)) return
    let current = true
    pile.app
      .dollars(address)
      .then((held) => current && setAnswer({ key: address, ok: held !== null }))
      .catch(() => {})
    return () => {
      current = false
    }
  }, [address, pile.app])
  return answer?.key === address ? answer.ok : null
}

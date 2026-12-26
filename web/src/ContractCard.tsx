import type { ReactNode } from 'react'

export interface CardFace {
  number: string
  amount: string
  /** The line under the amount, such as "Pay by 9 January". */
  line: string
  rows: [string, ReactNode][]
  payer: string
  supplier: string
  signed: { payer: boolean; supplier: boolean }
  stamp?: { word: string; tone: 'good' | 'plain' | 'bad' } | null
}

const STROKES = {
  payer:
    'M14 118C50 20 78 4 84 40s-38 96-20 92 38-62 54-60 0 44 22 40 26-50 44-46 4 42 26 38 34-48 66-52 60 12 116-16',
  supplier:
    'M20 34c-12 70 2 100 30 92s36-60 38-88c4 40 0 88 24 86s24-46 44-48 6 50 30 44 22-60 42-58 2 54 30 50 70-34 130-40',
}

/** The contract card itself. The same card is on the front page, in the form and live. */
export function ContractCard({ face }: { face: CardFace }) {
  const [whole, cents] = face.amount.split('.')
  return (
    <section className="card" aria-label={`Contract card ${face.number}`}>
      <header>
        <span>Contract card</span>
        <span>{face.number}</span>
      </header>
      <p className="sum">
        {whole}
        {cents && <small>.{cents}</small>}
      </p>
      <p className="by">{face.line}</p>
      <dl>
        {face.rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="signatures">
        <Signature who="payer" name={face.payer} on={face.signed.payer} />
        <Signature who="supplier" name={face.supplier} on={face.signed.supplier} />
      </div>
      {face.stamp && <span className={`stamp ${face.stamp.tone}`}>{face.stamp.word}</span>}
    </section>
  )
}

function Signature(props: { who: keyof typeof STROKES; name: string; on: boolean }) {
  return (
    <div className={props.on ? 'signature on' : 'signature'}>
      <svg viewBox="0 0 420 150" aria-hidden="true">
        <path d={STROKES[props.who]} pathLength={1} />
      </svg>
      <span>
        {props.name}
        <i>{props.on ? ' signed' : ' has not signed'}</i>
      </span>
    </div>
  )
}

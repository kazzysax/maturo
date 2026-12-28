import { useEffect, useRef, type ReactNode } from 'react'
import brand from '../../brand.json'
import { network } from './app/shared.ts'

/** A picture from web/public/art, made by art/scene.py. */
export const art = (name: string) => `${import.meta.env.BASE_URL}art/${name}.webp`

/** Name and mark. The coin stands in until the logo is chosen. */
export function Name() {
  return (
    <a className="name" href="#/" aria-label={`${brand.name}, home`}>
      <img src={art('coin-honey')} alt="" width="30" height="30" />
      {brand.name}
    </a>
  )
}

export function NetworkNote() {
  return <span className="note">{network.label}. Test money only, with no real value.</span>
}

export function Dialog(props: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog ref={ref} onCancel={props.onClose} aria-labelledby="dialog-title">
      <div className="dialoghead">
        <h2 id="dialog-title">{props.title}</h2>
        <button className="close" onClick={props.onClose} aria-label="Close">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        </button>
      </div>
      {props.children}
    </dialog>
  )
}

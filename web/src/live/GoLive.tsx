import { useCallback, useEffect, useState } from 'react'
import { StrKey, hash, xdr } from '@stellar/stellar-sdk'
import wasmUrl from '../../../contracts/wasm/live.wasm?url'
import { Chain, type Wallet } from '../../../sdk/chain.ts'
import { dollarsText } from '../../../sdk/cards.ts'
import {
  LiveCards,
  MAINNET_RULES,
  MAINNET_TOKENS,
  USDC_ISSUER,
  contractOf,
  createOp,
  explainLive,
  uploadOp,
  type LiveDeployment,
} from '../../../sdk/live.ts'
import { NETWORKS, contractLink, txLink } from '../../../sdk/networks.ts'
import { Name } from '../bits.tsx'
import { connectFreighter } from './wallet.ts'

// Only `npm run dev` has this page. The owner signs each step in their own wallet. No key
// or recovery phrase is ever asked for, and the wallet keeps no power over the contracts.

const net = NETWORKS.mainnet
const chain = new Chain(net)
const usdc = contractOf(net, 'USDC', USDC_ISSUER)
const SLOT = 'golive'
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
const xlm = (stroops: bigint) => `${(Number(stroops) / 1e7).toFixed(2)} XLM`

const start = (): LiveDeployment =>
  (JSON.parse(localStorage.getItem(SLOT) ?? 'null') as LiveDeployment | null) ?? {
    network: 'mainnet',
    deployedAt: '',
    dollar: { code: 'USDC', issuer: USDC_ISSUER, contract: usdc },
    wasm: '',
    tokens: [],
    transactions: [],
  }

export function GoLive() {
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [balance, setBalance] = useState<bigint | null>(null)
  const [wasm, setWasm] = useState<Uint8Array | null>(null)
  const [uploaded, setUploaded] = useState<boolean | null>(null)
  const [price, setPrice] = useState<Record<string, bigint>>({})
  const [made, setMade] = useState(start)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const code = wasm ? hex(hash(wasm)) : ''

  useEffect(() => {
    void fetch(wasmUrl)
      .then((r) => r.arrayBuffer())
      .then((bytes) => setWasm(new Uint8Array(bytes)))
  }, [])
  useEffect(() => localStorage.setItem(SLOT, JSON.stringify(made)), [made])

  /** Reads what is on mainnet and what the next step costs. It signs nothing. */
  const look = useCallback(async () => {
    if (!wallet || !wasm) return
    const address = wallet.publicKey()
    const entry = await chain.server.getAccountEntry(address)
    setBalance(BigInt(String(entry.balance)))
    const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: hash(wasm) }))
    const there = (await chain.server.getLedgerEntries(key)).entries.length > 0
    setUploaded(there)
    const costs: Record<string, bigint> = {}
    if (!there) costs.upload = await chain.cost(address, uploadOp(wasm))
    else {
      for (const token of MAINNET_TOKENS) {
        const at = { token: contractOf(net, token.code, token.issuer), pool: token.pool }
        costs[token.code] = await chain.cost(
          address,
          createOp(address, hex(hash(wasm)), at, usdc, MAINNET_RULES),
        )
      }
    }
    setPrice(costs)
  }, [wallet, wasm])

  const run = async (job: () => Promise<unknown>) => {
    setBusy(true)
    setProblem(null)
    try {
      await job()
    } catch (error) {
      setProblem(explainLive(error))
    }
    setBusy(false)
  }
  useEffect(() => {
    void look().catch((error: unknown) => setProblem(explainLive(error)))
  }, [look])

  const upload = () =>
    run(async () => {
      const done = await chain.send(wallet!, uploadOp(wasm!))
      const step = { what: 'Upload the card contract', hash: done.hash }
      setMade((m) => ({ ...m, wasm: code, transactions: [...m.transactions, step] }))
      await look()
    })

  const create = (token: (typeof MAINNET_TOKENS)[number]) =>
    run(async () => {
      const at = { token: contractOf(net, token.code, token.issuer), pool: token.pool }
      const op = createOp(wallet!.publicKey(), code, at, usdc, MAINNET_RULES)
      const done = await chain.send<string>(wallet!, op)
      if (!StrKey.isValidContract(done.value)) throw new Error('The contract has no address.')
      const entry = { ...token, ...at, cushionBps: Number(token.cushionBps), cards: done.value }
      // Reads the settings back from mainnet, so a wrong address can't be saved.
      const rules = await new LiveCards(chain, entry, usdc).rules()
      if (rules.maxCard !== MAINNET_RULES.maxCard || rules.daySecs !== MAINNET_RULES.daySecs) {
        throw new Error('The contract on mainnet has other settings than expected.')
      }
      setMade((m) => ({
        ...m,
        wasm: code,
        deployedAt: new Date().toISOString(),
        tokens: [...m.tokens.filter((t) => t.code !== token.code), entry],
        transactions: [
          ...m.transactions,
          { what: `Create the ${token.code} card contract`, hash: done.hash },
        ],
      }))
      await look()
    })

  const save = () => {
    const file = new Blob([`${JSON.stringify(made, null, 2)}\n`], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = 'live-mainnet.json'
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return (
    <div className="app">
      <header className="appbar">
        <Name />
      </header>
      <main className="golive">
        <h1>Put the contract on mainnet</h1>
        <p>
          This spends real XLM from your own wallet. Freighter shows each step before you sign it.
          Nothing here asks for a key or a recovery phrase.
        </p>
        {problem && <p className="bad">{problem}</p>}
        <section>
          <h2>1. Connect your wallet</h2>
          {wallet ? (
            <p>
              <code>{wallet.publicKey()}</code>
              <br />
              {balance === null ? 'Reading its balance…' : `It has ${xlm(balance)}.`}
            </p>
          ) : (
            <button
              className="button"
              disabled={busy}
              onClick={() => void run(async () => setWallet(await connectFreighter(net)))}
            >
              Connect Freighter
            </button>
          )}
        </section>
        <section>
          <h2>2. Upload the contract, once for all tokens</h2>
          <p>
            Fingerprint of the file: <code>{code || '…'}</code>
          </p>
          {uploaded ? (
            <p>It’s on mainnet.</p>
          ) : (
            <button className="button" disabled={busy || !price.upload} onClick={() => void upload()}>
              {price.upload ? `Upload for about ${xlm(price.upload)}` : 'Upload'}
            </button>
          )}
        </section>
        {MAINNET_TOKENS.map((token, i) => {
          const there = made.tokens.find((t) => t.code === token.code)
          const link = there && contractLink(net, there.cards)
          return (
            <section key={token.code}>
              <h2>
                {i + 3}. Create the {token.code} cards
              </h2>
              <p>
                {token.about}. One card can be {dollarsText(MAINNET_RULES.maxCard, 0)} at most, and all
                open cards {dollarsText(MAINNET_RULES.maxOpen, 0)}.
              </p>
              {there ? (
                <p>
                  <a href={link!} target="_blank" rel="noreferrer">
                    <code>{there.cards}</code>
                  </a>
                </p>
              ) : (
                <button
                  className="button"
                  disabled={busy || !price[token.code]}
                  onClick={() => void create(token)}
                >
                  {price[token.code] ? `Create for about ${xlm(price[token.code]!)}` : 'Create'}
                </button>
              )}
            </section>
          )
        })}
        <section>
          <h2>{MAINNET_TOKENS.length + 3}. Save the addresses</h2>
          <p>
            Put the file in <code>deployments/</code>. The live page then opens by itself.
          </p>
          <button className="button" disabled={made.tokens.length === 0} onClick={save}>
            Save live-mainnet.json
          </button>
          {made.transactions.map((t) => (
            <p key={t.hash}>
              <a href={txLink(net, t.hash)!} target="_blank" rel="noreferrer">
                {t.what}
              </a>
            </p>
          ))}
        </section>
      </main>
    </div>
  )
}

// Plays two cards on the built app, on testnet, with connected wallets: one is paid on time,
// and one passes its end date and is sold to a third wallet. Takes about ten minutes.
// The Freighter extension is stood in for by a shim that signs with throwaway keys. The shim is
// injected by this test only and is not part of the app.
// Needs `npm run build && npx vite preview --port 4173` running, and Chrome.
import { mkdirSync, writeFileSync } from 'node:fs'
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk'
import { chromium, type Browser, type Page } from 'playwright-core'
import { NETWORKS } from '../sdk/networks.ts'

const url = process.env.APP ?? 'http://localhost:4173/'
const out = 'evidence/wallet'
mkdirSync(out, { recursive: true })
const { passphrase } = NETWORKS.testnet
const chrome = process.env.CHROME
const browser: Browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: 'chrome' })
const shots: string[] = []
/** The pictures the README shows: one screen each, not the whole page. */
const docs = 'docs/screenshots'
mkdirSync(docs, { recursive: true })
const problems: string[] = []

interface Fake {
  key: Keypair
  network: string
  refuse: boolean
}

async function person(name: string, width: number, height: number, fake: Fake | null, ua?: string) {
  const context = await browser.newContext({ viewport: { width, height }, ...(ua ? { userAgent: ua } : {}) })
  if (fake) {
    await context.exposeFunction('__wallet', (type: string, xdr: string) => {
      const publicKey = fake.key.publicKey()
      if (type === 'REQUEST_CONNECTION_STATUS') return { isConnected: true }
      if (type === 'REQUEST_ACCESS' || type === 'REQUEST_PUBLIC_KEY') return { publicKey }
      if (type === 'REQUEST_NETWORK_DETAILS') {
        const networkDetails = { network: 'TESTNET', networkUrl: '', networkPassphrase: fake.network }
        return { networkDetails }
      }
      if (fake.refuse) return { apiError: { code: -4, message: 'The user rejected this request.' } }
      const tx = TransactionBuilder.fromXDR(xdr, passphrase)
      tx.sign(fake.key)
      return { signedTransaction: tx.toXDR(), signerAddress: publicKey }
    })
    // A string, so that no build helper of the test runner leaks into the page.
    await context.addInitScript(`
      addEventListener('message', async (event) => {
        const data = event.data
        if (event.source !== window || data?.source !== 'FREIGHTER_EXTERNAL_MSG_REQUEST') return
        const answer = await window.__wallet(data.type, data.transactionXdr ?? '')
        postMessage({ ...answer, source: 'FREIGHTER_EXTERNAL_MSG_RESPONSE', messagedId: data.messageId }, location.origin)
      })
    `)
  }
  const page = await context.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`))
  return page
}

const press = async (page: Page, label: string | RegExp) => {
  await page.getByRole('button', { name: label }).first().click()
  console.log(`pressed ${label}`)
}
const see = async (page: Page, words: string | RegExp) => {
  await page.getByText(words).first().waitFor()
  console.log(`saw ${words}`)
}
const picture = async (page: Page, file: string) => {
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${out}/${file}.png`, fullPage: true })
  shots.push(`${out}/${file}.png`)
  const wide = await page.evaluate('document.documentElement.scrollWidth - innerWidth')
  if (Number(wide) > 0) problems.push(`${file}: the page scrolls sideways by ${wide}px`)
}
const show = async (page: Page, file: string) => {
  await page.waitForTimeout(9000)
  await page.screenshot({ path: `${docs}/${file}.png` })
}
const history = async (page: Page) =>
  (await page.evaluate(
    `JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('maturo:history:'))) ?? '[]')`,
  )) as { what: string; hash: string; who: string; at: number }[]

const payerKey: Fake = { key: Keypair.random(), network: passphrase, refuse: false }
const supplierKey: Fake = { key: Keypair.random(), network: passphrase, refuse: false }
console.log('payer', payerKey.key.publicKey(), '\nsupplier', supplierKey.key.publicKey())

// What a stranger sees without the extension, on a computer and on a phone.
const bare = await person('bare', 1440, 900, null)
await bare.goto(url)
await picture(bare, 'desktop-front')
await show(bare, 'front-page')
await bare.getByRole('link', { name: 'Connect wallet' }).first().click()
await bare.goto(`${url}#/app`)
await press(bare, 'Connect wallet')
await see(bare, /Freighter isn’t in this browser/)
await picture(bare, 'desktop-no-extension')
const phoneUa = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
const barePhone = await person('barePhone', 390, 844, null, phoneUa)
await barePhone.goto(url)
await picture(barePhone, 'phone-front')
await barePhone.goto(`${url}#/app`)
await press(barePhone, 'Connect wallet')
await see(barePhone, /No wallet found/)
await picture(barePhone, 'phone-no-extension')

// The wrong network.
const wrong = await person('wrong', 1440, 900, { ...payerKey, network: 'Public Global Stellar Network ; September 2015' })
await wrong.goto(`${url}#/app`)
await press(wrong, 'Connect wallet')
await see(wrong, /Switch Freighter to testnet/)

// The payer, on a computer.
const payer = await person('payer', 1440, 900, payerKey)
await payer.goto(`${url}#/app`)
await press(payer, 'Connect wallet')
await see(payer, 'My cards')
await see(payer, 'No cards name this address yet')
await picture(payer, 'desktop-new-wallet')
payerKey.refuse = true
await press(payer, 'Get test tokens')
await see(payer, /wasn’t signed in Freighter/)
payerKey.refuse = false
await press(payer, 'Get test tokens')
await see(payer, 'Test tokens are in your wallet.')
await picture(payer, 'desktop-tokens')
await payer.reload()
await see(payer, 'Test dollars')
console.log('session survived a reload')
await payer.getByRole('link', { name: 'Draft a card' }).click()
await press(payer, 'Sign and issue the card')
await see(payer, /Paste your supplier’s Stellar address/)
await payer.getByLabel('Supplier’s wallet address').fill(payerKey.key.publicKey())
await see(payer, /That is your own address/)
await payer.getByLabel('Supplier’s wallet address').fill(supplierKey.key.publicKey())
await payer.getByLabel('Amount in dollars').fill('500')
await payer.getByText('30 minutes', { exact: true }).click()
const invoice = `INV-${Date.now() % 1_000_000}`
await payer.getByLabel('Invoice number').fill(invoice)
await picture(payer, 'desktop-draft')
await press(payer, 'Sign and issue the card')
await payer.getByLabel(/Send this link/).waitFor()
const link = await payer.getByLabel(/Send this link/).inputValue()
console.log('link', link)
await picture(payer, 'desktop-issued')

// The supplier, on a phone-sized screen with nothing stored: the link is all they have.
const supplier = await person('supplier', 390, 844, supplierKey)
await supplier.goto(link)
await see(supplier, /This card is for the supplier at/)
await see(supplier, 'This number matches the fingerprint on the card.')
await picture(supplier, 'phone-link-before-connect')
await press(supplier, 'Connect wallet')
await press(supplier, 'Set up my wallet to get paid')
await see(supplier, 'Your wallet is ready to be paid.')
await press(supplier, 'Sign the card')
await see(supplier, /Both sides have signed/)
await picture(supplier, 'phone-signed')
await show(supplier, 'phone')

await see(payer, /Both sides have signed/)
await press(payer, 'I have the goods')
await see(payer, /Delivered\./)
await press(payer, /^Pay$/)
await see(payer, 'Paid in full')
await picture(payer, 'desktop-paid')
await show(payer, 'paid')
await see(supplier, 'Paid in full')
await picture(supplier, 'phone-paid')

await payer.goto(`${url}#/app`)
await see(payer, 'You pay')
await picture(payer, 'desktop-my-cards')
await payer.setViewportSize({ width: 390, height: 844 })
await picture(payer, 'phone-my-cards')
await payer.getByRole('link', { name: 'Draft a card' }).click()
await payer.getByLabel('Amount in dollars').fill('100')
await picture(payer, 'phone-draft')

// The second card: it passes its end date unpaid, and the supplier sells it.
const sellerKey: Fake = { key: supplierKey.key, network: passphrase, refuse: false }
const buyerKey: Fake = { key: Keypair.random(), network: passphrase, refuse: false }
console.log('buyer', buyerKey.key.publicKey())
await payer.setViewportSize({ width: 1440, height: 900 })
await payer.goto(`${url}#/app`)
await payer.getByRole('link', { name: 'Draft a card' }).click()
await payer.getByLabel('Supplier’s wallet address').fill(sellerKey.key.publicKey())
await payer.getByLabel('Amount in dollars').fill('500')
await payer.getByText('Pick a date', { exact: true }).click()
const due = await payer.evaluate<string>(
  `(() => { const d = new Date(Date.now() + 7 * 60000); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) })()`,
)
await payer.getByLabel('Due date and time').fill(due)
await payer.getByLabel('Invoice number').fill(`${invoice}-2`)
await press(payer, 'Sign and issue the card')
await payer.getByLabel(/Send this link/).waitFor()
const second = await payer.getByLabel(/Send this link/).inputValue()
console.log('second link', second)

const seller = await person('seller', 1440, 900, sellerKey)
await seller.goto(second)
await press(seller, 'Connect wallet')
await press(seller, 'Sign the card')
await see(seller, /Both sides have signed/)
await see(payer, /Both sides have signed/)
await show(payer, 'card')
await seller.getByText(/You hold the key/).first().waitFor({ timeout: 600_000 })
console.log('the end date passed')
await show(seller, 'key')
await press(seller, 'Offer it')
await see(seller, 'Take it off sale')

const buyer = await person('buyer', 1440, 900, buyerKey)
await buyer.goto(second)
await press(buyer, 'Connect wallet')
await press(buyer, 'Set up my wallet to get paid')
await press(buyer, 'Get $1,000 test dollars')
await buyer.getByRole('button', { name: 'Buy the card for $495.00' }).waitFor()
await show(buyer, 'sale')
await press(buyer, 'Buy the card for $495.00')
await press(buyer, 'Use the key')
for (let tries = 0; ; tries++) {
  await buyer.waitForTimeout(20_000)
  const done = await buyer.getByText('Paid in full').count()
  if (done) break
  if (tries === 8) throw new Error('The fund did not pay out')
  const finish = buyer.getByRole('button', { name: 'Finish the payout' })
  if (await finish.isEnabled().catch(() => false)) await finish.click()
}
console.log('the buyer collected')
await picture(buyer, 'desktop-sold')

// Cards come from the network: a browser that has never seen this wallet still lists them.
const elsewhere = await person('elsewhere', 390, 844, supplierKey)
await elsewhere.goto(`${url}#/app`)
await press(elsewhere, 'Connect wallet')
await see(elsewhere, 'You get paid')
await picture(elsewhere, 'phone-fresh-device')
// Changing account in the wallet changes the page.
supplierKey.key = payerKey.key
await see(elsewhere, 'You pay')
console.log('account switch followed')

const record = {
  app: url,
  ran: new Date().toISOString(),
  wallet: 'Test shim for the Freighter API, not the real extension',
  payer: payerKey.key.publicKey(),
  buyer: buyerKey.key.publicKey(),
  link,
  soldCard: second,
  transactions: (await Promise.all([payer, supplier, seller, buyer].map(history))).flat().sort((a, b) => a.at - b.at),
  screenshots: shots,
  problems,
}
writeFileSync(`${out}/run.json`, `${JSON.stringify(record, null, 2)}\n`)
for (const tx of record.transactions) console.log(tx.hash, tx.who, tx.what)
console.log('problems:', problems)
await browser.close()
if (problems.length) process.exitCode = 1

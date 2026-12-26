// Plays cards by pressing the real buttons on the web page, and saves the pictures.
// Needs `npm run dev` running and Chrome installed. Set CHROME to use another browser.
import { mkdirSync } from 'node:fs'
import { chromium, type Page } from 'playwright-core'

const url = 'http://127.0.0.1:5173/'
const out = 'docs/screenshots'
mkdirSync(out, { recursive: true })

const chrome = process.env.CHROME
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: 'chrome' })

async function open(name: string, width: number, height: number) {
  const context = await browser.newContext({ viewport: { width, height } })
  const page = await context.newPage()
  page.setDefaultTimeout(150_000)
  page.on('pageerror', (error) => {
    console.log(`${name}: the page failed: ${error.message}`)
    process.exitCode = 1
  })
  const press = async (label: string | RegExp) => {
    await page.getByRole('button', { name: label }).first().click()
    console.log(`${name}: pressed ${label}`)
  }
  const see = async (words: string) => {
    await page.getByText(words).first().waitFor()
    console.log(`${name}: saw "${words}"`)
  }
  await page.goto(`${url}#/app`)
  await press('Make the test wallets')
  await see('Ada needs $500')
  return { page, press, see }
}

/** Lets messages fade and coins settle, then takes the picture. */
async function picture(page: Page, file: string) {
  await page.waitForTimeout(6500)
  await page.screenshot({ path: `${out}/${file}.png`, fullPage: true })
}

async function issueAndSign(name: string, width: number, height: number, days: string) {
  const app = await open(name, width, height)
  await app.press('Issue the first card')
  await app.page.getByText(days, { exact: true }).first().click()
  await app.press('Sign and issue the card')
  await app.see('has not signed yet')
  await app.press(/Udi Medical Supply/)
  await app.press('Sign the card')
  await app.see('can deliver')
  return app
}

async function paid() {
  const { page, press, see } = await issueAndSign('paid', 1440, 900, '30 days')
  await picture(page, 'card')
  await press(/Ada’s Pharmacy/)
  await press('I have the goods')
  await see('Delivered.')
  await press('Ask for 15 more days')
  await press(/Udi Medical Supply/)
  await press('Sign for 15 more days')
  await press(/Ada’s Pharmacy/)
  await press(/Take in \$1,000/)
  await page.getByLabel('Pay the card').fill('200')
  await press(/^Pay$/)
  await see('Still owed')
  await press(/^Pay$/)
  await see('Paid in full')
  await picture(page, 'paid')
}

async function sold() {
  const { page, press, see } = await issueAndSign('sold', 1440, 900, '7 days')
  await press(/Ada’s Pharmacy/)
  await press('I have the goods')
  await see('The date passed unpaid')
  await press(/Udi Medical Supply/)
  await picture(page, 'key')
  await press('Offer it')
  await press(/Chidi/)
  await press(/Buy the card/)
  await press('Use the key')
  await see('Paid in full')
}

async function disputed() {
  const { page, press, see } = await issueAndSign('disputed', 390, 844, '14 days')
  await press(/Ada’s Pharmacy/)
  await press('Something is wrong')
  await see('is stopped until')
  await press(/Ngozi/)
  await press('Decide')
  await see('Settled at')
  await picture(page, 'phone-split')
}

await Promise.all([paid(), sold(), disputed()])
const front = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await front.goto(url)
await front.waitForTimeout(2000)
await front.screenshot({ path: `${out}/front-page.png` })
await browser.close()
console.log('\nEvery card played through on the web page.')

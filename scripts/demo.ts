// The whole story in one command. It makes its own contracts and test accounts, so
// nothing here depends on us, and every line it prints is a real transaction.
//   npm run demo            on Stellar testnet
//   npm run demo -- --local on a network on this computer
import { Keypair } from '@stellar/stellar-sdk'
import brand from '../brand.json' with { type: 'json' }
import { arg } from '../sdk/chain.ts'
import { DEMO, deploy } from '../sdk/deploy.ts'
import {
  DOLLAR,
  PRICE_ONE,
  State,
  CardApp,
  dollarsText,
  explain,
  fingerprint,
  tokensFor,
  worthOf,
} from '../sdk/cards.ts'
import { bold, dim, green, main, pickNetwork, readWasm, save, where } from './shared.ts'

const AMOUNT = 500n * DOLLAR
const DAYS = 14
const net = pickNetwork()
// Testnet confirms every five seconds or so, so its days have to be longer.
const PACE = { ...DEMO, daySecs: net.name === 'local' ? DEMO.daySecs : 2 * DEMO.daySecs }
const steps: { story: string; what: string; hash: string }[] = []
let checks = 0

function say(story: string, what: string, hash?: string) {
  if (hash) steps.push({ story, what, hash })
  console.log(`${green('✓')} ${bold(story.padEnd(10))} ${what}`)
  if (hash) console.log(`  ${dim(where(net, hash))}`)
}

function check(what: string, ok: boolean) {
  if (!ok) throw new Error(`A check failed: ${what}`)
  checks += 1
  console.log(`  ${green('checked')} ${what}`)
}

async function refused(what: string, job: Promise<unknown>) {
  const reason = await job.then(
    () => null,
    (error: unknown) => explain(error),
  )
  check(`${what} is refused: "${reason}"`, reason !== null)
}

const sleep = (secs: number) => new Promise((done) => setTimeout(done, secs * 1000))

await main(async () => {
  const started = Date.now()
  console.log(`\n${bold(brand.name)}  ${brand.line.join(' ')}`)
  console.log(
    dim(`${net.label}. Test money only. One fund day lasts ${PACE.daySecs} seconds here.\n`),
  )

  const admin = Keypair.random()
  const made = await deploy(net, admin, readWasm(), PACE, (what, hash) => say('Setup', what, hash))
  const app = new CardApp(net, made)
  const [ada, supplier, buyer, referee, helper] = Array.from({ length: 5 }, () => Keypair.random())
  const everyone = [ada!, supplier!, buyer!, referee!]
  await Promise.all(everyone.map((who) => app.openWallet(who)))
  await app.chain.fund(helper!.publicKey())

  await app.joinFund(ada!)
  for (let i = 0; i < 4; i += 1) await app.faucet(ada!)
  await app.faucet(buyer!)
  const bought = await app.buyFund(ada!, 4_000n * DOLLAR)
  say('Setup', 'Ada has $4,000 of savings, all of it in the fund. She has no dollars', bought.hash)

  // ---- Six cards, six endings ----

  const open = async (story: string, invoice: string, days = DAYS) => {
    const [{ value: price }, now] = await Promise.all([app.price(), app.now()])
    const terms = {
      supplier: supplier!.publicKey(),
      referee: referee!.publicKey(),
      amount: AMOUNT,
      due: now + days * PACE.daySecs,
      invoice: await fingerprint(`${invoice} ${made.cards}`),
      extension: { times: 1, days: 10, fee: 0n },
    }
    const locked = tokensFor(AMOUNT, price)
    const card = await app.createCard(ada!, terms, locked)
    say(story, `Ada issues a $500 card, due in ${days} days, with $510 of fund tokens behind it`, card.hash)
    const signed = await app.sign(supplier!, card.value)
    say(story, 'The supplier signs the card', signed.hash)
    return { id: card.value, locked }
  }

  const handOver = async (story: string, id: number) => {
    const goods = await app.confirmGoods(ada!, id)
    say(story, 'The supplier delivers, and Ada confirms it', goods.hash)
  }

  /** Waits until the end date, on the network's own clock. */
  const endDate = async (id: number) => {
    const { due } = await app.card(id)
    while ((await app.now()) < due) await sleep(2)
  }

  /** The holder turns the key, and anyone carries the cash over once the fund has paid. */
  const useKey = async (story: string, id: number, holder: Keypair) => {
    const turned = await app.cashOut(holder, id)
    say(story, 'The holder uses the key. The fund is asked for just enough cash', turned.hash)
    return collect(id)
  }

  const collect = async (id: number) => {
    for (let tries = 0; tries < 60; tries += 1) {
      await sleep(2)
      const moved = await app.advance(helper!, id)
      if (moved.value >= State.Paid) return moved
    }
    throw new Error(`Card ${id} did not finish in time.`)
  }

  const storyPaid = async () => {
    const { id, locked } = await open('Paid', 'INV-1')
    await handOver('Paid', id)
    await refused('Ada taking the tokens back unpaid', app.withdraw(ada!, id))
    await app.faucet(ada!)
    say('Paid', 'Some days later, Ada’s own sales bring in $1,000')
    const part = await app.pay(ada!, id, 200n * DOLLAR)
    say('Paid', 'Ada pays $200 of the card', part.hash)
    const rest = await app.pay(ada!, id, 300n * DOLLAR)
    say('Paid', 'Ada pays the last $300. The card closes and every token unlocks', rest.hash)
    const card = await app.card(id)
    check('the card is paid, and no token was sold', card.state === State.Paid && card.order === null)
    const { value: price } = await app.price()
    const grown = worthOf(locked, price) - worthOf(locked, PRICE_ONE)
    check(`the tokens earned interest while locked (${dollarsText(grown, 4)} so far)`, grown > 0n)
  }

  const storyExtension = async () => {
    const { id } = await open('More time', 'INV-2')
    await handOver('More time', id)
    const { due } = await app.card(id)
    await refused('asking for more time than the card allows', app.askDate(ada!, id, due + 11 * PACE.daySecs))
    const later = due + 10 * PACE.daySecs
    const ask = await app.askDate(ada!, id, later)
    say('More time', 'Ada asks for the 10 extra days written on the card', ask.hash)
    const yes = await app.acceptDate(supplier!, id, later)
    say('More time', 'The supplier signs the extension', yes.hash)
    await app.faucet(ada!)
    const paid = await app.pay(ada!, id, AMOUNT)
    say('More time', 'Ada pays $500, and every token unlocks', paid.hash)
    check('the card is paid', (await app.card(id)).state === State.Paid)
  }

  const storyUnpaid = async () => {
    const { id, locked } = await open('Unpaid', 'INV-3')
    await handOver('Unpaid', id)
    await refused('using the key before the end date', app.cashOut(supplier!, id))
    await endDate(id)
    await app.advance(helper!, id)
    check('nothing is sold until the holder uses the key', (await app.card(id)).shares === locked)
    const paid = await useKey('Unpaid', id, supplier!)
    say('Unpaid', 'The supplier gets the full $500, and Ada gets the rest back', paid.hash)
    const card = await app.card(id)
    check('nothing is owed and nothing is left behind', card.owed === 0n && card.shares === 0n)
  }

  const storySold = async () => {
    const { id } = await open('Sold', 'INV-4')
    await handOver('Sold', id)
    await refused('selling the card before the end date', app.offer(supplier!, id, AMOUNT))
    await endDate(id)
    const offer = await app.offer(supplier!, id, 495n * DOLLAR)
    say('Sold', 'The date passed unpaid. The supplier offers the card for $495', offer.hash)
    const sold = await app.buy(buyer!, id, 495n * DOLLAR)
    say('Sold', 'A buyer pays the supplier $495 at once, and now holds the key', sold.hash)
    const paid = await useKey('Sold', id, buyer!)
    say('Sold', 'The buyer gets $500', paid.hash)
    const cash = await app.dollars(buyer!.publicKey())
    check(`the buyer ends with ${dollarsText(cash)}, $5 up`, cash === 1_005n * DOLLAR)
  }

  const storyDispute = async () => {
    const { id } = await open('Dispute', 'INV-5')
    const stop = await app.dispute(ada!, id)
    say('Dispute', 'Part of the order never came, so Ada stops the card', stop.hash)
    const ruling = await app.decide(referee!, id, 300n * DOLLAR)
    say('Dispute', 'The referee gives the supplier $300', ruling.hash)
    const paid = await collect(id)
    say('Dispute', 'The supplier gets $300, and Ada gets the other tokens back', paid.hash)
    check('the card ends as split', (await app.card(id)).state === State.Split)
  }

  // Each account's transactions queue up behind each other, so the stories can overlap.
  await Promise.all([
    storyPaid(),
    storyExtension(),
    storyUnpaid(),
    storySold(),
    storyDispute(),
  ])

  // The dip comes last, because it changes the price for every card.
  const { id, locked } = await open('Dip', 'INV-6', 5)
  const drop = app.chain.call(admin, made.fund, 'mark_price', arg.i128((PRICE_ONE * 90n) / 100n))
  say('Dip', 'The fund loses 10%, far more than the 2% of cushion', (await drop).hash)
  await endDate(id)
  check('a dip sells nothing', (await app.card(id)).shares === locked)
  const short = await useKey('Dip', id, supplier!)
  const after = await app.card(id)
  say('Dip', `The tokens cover all they can. ${dollarsText(after.owed)} is still owed`, short.hash)
  check('the card is marked short', after.state === State.Short)
  await app.faucet(ada!)
  const rest = await app.pay(ada!, id, after.owed)
  say('Dip', 'Ada pays the rest, and the card closes', rest.hash)
  check('the card is now paid in full', (await app.card(id)).state === State.Paid)

  const cash = await app.dollars(supplier!.publicKey())
  check(`the supplier received ${dollarsText(cash)} in all`, cash === 2_795n * DOLLAR)

  const minutes = ((Date.now() - started) / 60_000).toFixed(1)
  save(`evidence/${net.name}-demo.json`, {
    network: net.label,
    finishedAt: new Date().toISOString(),
    contracts: { cards: made.cards, fund: made.fund, dollar: made.dollar },
    wasm: made.wasm,
    checks,
    transactions: steps,
  })
  console.log(
    `\n${bold(`${steps.length} transactions and ${checks} checks, in ${minutes} minutes.`)}`,
  )
  console.log(`Saved to evidence/${net.name}-demo.json. To press the buttons yourself: npm run dev\n`)
})

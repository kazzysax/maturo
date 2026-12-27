// Plays the live card with real transactions on a test network, before any real money.
// The token, the dollar and the exchange are stand-ins there. The card contract is the
// very file that goes to mainnet. Add --deploy to only put a copy up for the web page.
import { Address, Asset, Keypair, Operation, hash } from '@stellar/stellar-sdk'
import { Chain, arg } from '../sdk/chain.ts'
import { DOLLAR, dollarsText, fingerprint } from '../sdk/cards.ts'
import {
  LiveCards,
  LiveState,
  MAINNET_RULES,
  createOp,
  explainLive,
  guarantee,
  uploadOp,
  type LiveDeployment,
  type StartRules,
} from '../sdk/live.ts'
import { bold, dim, green, main, pickNetwork, readWasm, save, where } from './shared.ts'

const CUSHION = 300n
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex')

await main(async () => {
  const net = pickNetwork()
  const onlyDeploy = process.argv.includes('--deploy')
  const rules: StartRules = { ...MAINNET_RULES, daySecs: onlyDeploy ? 15 : 6 }
  const chain = new Chain(net)
  const transactions: LiveDeployment['transactions'] = []
  let checks = 0
  const step = async <T>(what: string, job: Promise<{ hash: string; value: T }>) => {
    const done = await job
    transactions.push({ what, hash: done.hash })
    console.log(`${green('✓')} ${what}  ${dim(where(net, done.hash))}`)
    return done.value
  }
  const check = (ok: boolean, what: string) => {
    if (!ok) throw new Error(`Wrong: ${what}`)
    checks += 1
    console.log(dim(`  checked ${what}`))
  }
  const refused = async (words: RegExp, job: Promise<unknown>) => {
    const said = await job.then(() => 'it went through', explainLive)
    check(words.test(said), `it is refused: "${said}"`)
  }

  // ---- The stand-ins and the real card contract ----
  const wasm = readWasm()
  const admin = Keypair.random()
  await chain.fund(admin.publicKey())
  const usdc = new Asset('USDC', admin.publicKey())
  const token = new Asset('USTRY', admin.publicKey())
  const id = (asset: Asset) => asset.contractId(net.passphrase)
  for (const asset of [usdc, token]) {
    const op = Operation.createStellarAssetContract({ asset })
    await step(`Create the stand-in ${asset.getCode()}`, chain.send(admin, op))
  }
  await step('Upload the stand-in exchange', chain.send(admin, uploadOp(wasm.pool)))
  const pool = await step(
    'Create the stand-in exchange',
    chain.send<string>(
      admin,
      Operation.createCustomContract({
        address: new Address(admin.publicKey()),
        wasmHash: hash(wasm.pool),
        salt: crypto.getRandomValues(new Uint8Array(32)),
        constructorArgs: [arg.list([arg.address(id(usdc)), arg.address(id(token))])],
      }),
    ),
  )
  const mint = (asset: Asset, to: string, units: bigint) =>
    chain.call(admin, id(asset), 'mint', arg.address(to), arg.i128(units))
  await step('Fill it with dollars', mint(usdc, pool, 1_080_000n * DOLLAR))
  await step('Fill it with tokens', mint(token, pool, 1_000_000n * DOLLAR))
  const upload = uploadOp(wasm.live)
  console.log(`  uploading the card contract costs ${await xlm(chain.cost(admin.publicKey(), upload))}`)
  await step('Upload the card contract', chain.send(admin, upload))
  const create = createOp(admin.publicKey(), hex(hash(wasm.live)), { token: id(token), pool }, id(usdc), rules)
  console.log(`  creating it costs ${await xlm(chain.cost(admin.publicKey(), create))}`)
  const cards = await step('Create the card contract', chain.send<string>(admin, create))

  const made: LiveDeployment = {
    network: net.name,
    deployedAt: new Date().toISOString(),
    dollar: { code: 'USDC', issuer: admin.publicKey(), contract: id(usdc) },
    wasm: hex(hash(wasm.live)),
    tokens: [
      {
        code: 'USTRY',
        about: 'A stand-in for US government debt',
        issuer: admin.publicKey(),
        pool,
        cushionBps: Number(CUSHION),
        token: id(token),
        cards,
      },
    ],
    transactions,
  }
  if (onlyDeploy) {
    save(`deployments/live-${net.name}.json`, made)
    console.log(bold(`\nSaved to deployments/live-${net.name}.json`))
    return
  }

  // ---- Four ordinary wallets, with trustlines like on mainnet ----
  const app = new LiveCards(chain, made.tokens[0]!, id(usdc))
  const [ada, udi, chidi, ngozi] = Array.from({ length: 4 }, () => Keypair.random()) as [
    Keypair,
    Keypair,
    Keypair,
    Keypair,
  ]
  await Promise.all([ada, udi, chidi, ngozi].map((who) => chain.fund(who.publicKey())))
  await Promise.all([ada, chidi, udi].map((who) => chain.trust(who, usdc)))
  await Promise.all([ada, udi].map((who) => chain.trust(who, token)))
  for (const who of [ada, chidi]) {
    await step('Give a wallet its dollars', mint(usdc, who.publicKey(), 2_000n * DOLLAR))
  }
  await step('Give Ada her savings', mint(token, ada.publicKey(), 2_000n * DOLLAR))
  const has = (who: Keypair) => app.dollars(who.publicKey()).then((n) => n ?? 0n)
  const saves = (who: Keypair) => app.tokens(who.publicKey()).then((n) => n ?? 0n)

  // This one never adds USDC to its wallet.
  const late = Keypair.random()
  await chain.fund(late.publicKey())

  const xlmOf = async (who: Keypair) =>
    Number(String((await chain.server.getAccountEntry(who.publicKey())).balance)) / 1e7

  let count = 0
  const issue = async (days: number, supplier = udi) => {
    const amount = 500n * DOLLAR
    const { floor, shares } = guarantee(
      amount,
      { dollars: amount, tokens: (await app.quote(amount))! },
      CUSHION,
    )
    const terms = {
      supplier: supplier.publicKey(),
      referee: ngozi.publicKey(),
      amount,
      due: Math.floor(Date.now() / 1000) + 8 + days * rules.daySecs,
      invoice: await fingerprint(`live ${(count += 1)}`),
      extension: { times: 1, days: 5, fee: 0n },
      floor,
    }
    const start = await xlmOf(ada)
    const id = await step('Ada issues a $500 card', app.create(ada, terms, shares))
    if (count === 1) console.log(`  issuing it cost ${(start - (await xlmOf(ada))).toFixed(3)} XLM`)
    return id
  }
  const until = async (secs: number) => {
    const wait = secs * 1000 - Date.now() + 6_000
    if (wait > 0) await new Promise((done) => setTimeout(done, wait))
  }

  console.log(bold('\n1. She pays in time'))
  let card = await issue(10)
  await step('The supplier signs', app.sign(udi, card))
  await refused(/too early/, app.cashOut(udi, card))
  await step('Ada confirms the goods', app.confirmGoods(ada, card))
  await step('Ada pays $500', app.pay(ada, card, 500n * DOLLAR))
  check((await saves(ada)) === 2_000n * DOLLAR, 'every token is back')
  check((await has(udi)) === 500n * DOLLAR, 'the supplier has $500')

  console.log(bold('\n2. She does not pay, and the supplier sells the card'))
  card = await issue(5)
  await step('The supplier signs', app.sign(udi, card))
  await until((await app.card(card)).due)
  await step('The supplier offers the card for $495', app.offer(udi, card, 495n * DOLLAR))
  await step('A buyer pays $495 and holds the key', app.buy(chidi, card, 495n * DOLLAR))
  await step('The buyer turns the key', app.cashOut(chidi, card))
  const chidiHas = await has(chidi)
  check(chidiHas >= 2_005n * DOLLAR && chidiHas < 2_006n * DOLLAR, `the buyer is $5 up: ${dollarsText(chidiHas)}`)
  check((await app.card(card)).state === LiveState.Paid, 'the card is paid')
  const sold = 2_000n * DOLLAR - (await saves(ada))
  check(sold > 460n * DOLLAR && sold < 468n * DOLLAR, `only ${Number(sold) / 1e7} tokens were sold`)

  console.log(bold('\n3. The exchange closes on the day'))
  card = await issue(5)
  await step('The supplier signs', app.sign(udi, card))
  await step('The exchange stops selling', chain.call(admin, pool, 'pause', arg.bool(true)))
  const { due } = await app.card(card)
  await until(due)
  await refused(/nothing was sold/, app.cashOut(udi, card))
  await until(due + rules.waitDays * rules.daySecs)
  await step('The supplier takes the tokens instead', app.takeTokens(udi, card))
  check((await saves(udi)) > 460n * DOLLAR, 'the supplier has tokens worth the card')
  await step('The exchange opens again', chain.call(admin, pool, 'pause', arg.bool(false)))

  console.log(bold('\n4. They disagree, and the referee splits it'))
  card = await issue(10)
  await step('The supplier signs', app.sign(udi, card))
  await step('Ada stops the card', app.dispute(ada, card))
  const before = await has(udi)
  await step('The referee gives the supplier $200', app.decide(ngozi, card, 200n * DOLLAR))
  check((await has(udi)) - before >= 200n * DOLLAR, 'the supplier was paid in the same step')
  check((await app.card(card)).state === LiveState.Split, 'the card is split')

  console.log(bold('\n5. A supplier whose wallet cannot take USDC'))
  card = await issue(10, late)
  await refused(/can’t receive USDC/, app.sign(late, card))
  await step('Ada takes the card back', app.withdraw(ada, card))
  check((await app.openTotal()) === 0n, 'nothing is left open')

  save(`evidence/live-${net.name}.json`, { ...made, checks })
  console.log(bold(`\n${transactions.length} transactions and ${checks} checks.`))
})

async function xlm(cost: Promise<bigint>) {
  return `${(Number(await cost) / 1e7).toFixed(2)} XLM`
}

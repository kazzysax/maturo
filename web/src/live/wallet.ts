import {
  WatchWalletChanges,
  getNetworkDetails,
  isConnected,
  requestAccess,
  signTransaction,
} from '@stellar/freighter-api'
import { Keypair } from '@stellar/stellar-sdk'
import { type Chain, type Signer, type Wallet } from '../../../sdk/chain.ts'
import type { Network } from '../../../sdk/networks.ts'

/** Asks Freighter for this person's address. Their key never leaves Freighter. */
export async function connectFreighter(net: Network): Promise<Wallet> {
  const found = await isConnected()
  if (found.error || !found.isConnected) {
    throw new Error('Freighter isn’t in this browser. Add it from freighter.app, then try again.')
  }
  const access = await requestAccess()
  if (access.error || !access.address) throw new Error('Freighter did not share an address.')
  await checkNetwork(net)
  const { address } = access
  return {
    publicKey: () => address,
    signXdr: async (xdr, networkPassphrase) => {
      await checkNetwork(net)
      const signed = await signTransaction(xdr, { networkPassphrase, address })
      if (signed.error) throw new Error('It wasn’t signed in Freighter, so nothing was sent.')
      if (signed.signerAddress && signed.signerAddress !== address) {
        throw new Error('Freighter is on another account now. Connect again.')
      }
      return signed.signedTxXdr
    },
  }
}

async function checkNetwork(net: Network) {
  const at = await getNetworkDetails()
  if (at.networkPassphrase !== net.passphrase) {
    throw new Error(`Switch Freighter to ${net.label.replace('Stellar ', '')}, then try again.`)
  }
}

/** Calls back when the person changes account or network in Freighter. */
export function watchFreighter(address: string, changed: () => void) {
  const watcher = new WatchWalletChanges(3000)
  watcher.watch((now) => {
    if (now.address && now.address !== address) changed()
  })
  return () => watcher.stop()
}

// ---- Test networks only ----

const SLOT = 'live-test-wallet'

/** A throwaway wallet for test money, kept in this browser. Mainnet never uses it. */
export async function testWallet(chain: Chain, setUp: (who: Keypair) => Promise<unknown>) {
  if (chain.net.name === 'mainnet') throw new Error('Test wallets do not work on mainnet.')
  const saved = localStorage.getItem(SLOT)
  if (saved) return Keypair.fromSecret(saved) as Signer
  const made = Keypair.random()
  await setUp(made)
  localStorage.setItem(SLOT, made.secret())
  return made as Signer
}
export const hasTestWallet = () => localStorage.getItem(SLOT) !== null

import {
  WatchWalletChanges,
  getAddress,
  getNetworkDetails,
  isConnected,
  requestAccess,
  signTransaction,
} from '@stellar/freighter-api'
import { type Wallet } from '../../../sdk/chain.ts'
import type { Network } from '../../../sdk/networks.ts'

export const onPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)

async function present() {
  const found = await isConnected()
  if (found.error || !found.isConnected) {
    throw new Error(
      onPhone()
        ? 'No wallet found. Maturo connects through the Freighter browser extension, which phone browsers can’t run. Open this link on a computer. You can still read cards here.'
        : 'Freighter isn’t in this browser. Install it from freighter.app, reload the page, then connect.',
    )
  }
}

/** Asks Freighter for this person's address. Their key never leaves Freighter. */
export async function connectFreighter(net: Network): Promise<Wallet> {
  await present()
  const access = await requestAccess()
  if (access.error || !access.address) throw new Error('Freighter did not share an address.')
  await checkNetwork(net)
  return walletFor(net, access.address)
}

/** After a reload: the address Freighter already shares with this page, without asking again. */
export async function restoreFreighter(net: Network): Promise<Wallet | null> {
  await present()
  const found = await getAddress()
  return found.error || !found.address ? null : walletFor(net, found.address)
}

export function walletFor(net: Network, address: string): Wallet {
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

export async function checkNetwork(net: Network) {
  const at = await getNetworkDetails()
  if (at.networkPassphrase !== net.passphrase) {
    throw new Error(`Switch Freighter to ${net.label.replace('Stellar ', '')}, then try again.`)
  }
}

/** Calls back when the person changes account or network in Freighter. */
export function watchFreighter(changed: (address: string, passphrase: string) => void) {
  const watcher = new WatchWalletChanges(3000)
  watcher.watch((now) => {
    if (!now.error) changed(now.address, now.networkPassphrase)
  })
  return () => watcher.stop()
}

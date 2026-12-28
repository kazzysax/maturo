import { NETWORKS, type Deployment, type NetworkName } from '../../../sdk/networks.ts'
import { CardApp } from '../../../sdk/cards.ts'

const chosen = (import.meta.env.VITE_NETWORK ?? 'testnet') as NetworkName
export const network = NETWORKS[chosen] ?? NETWORKS.testnet
const files = import.meta.glob<Deployment>('../../../deployments/*.json', {
  eager: true,
  import: 'default',
})
export const deployment = files[`../../../deployments/${network.name}.json`] ?? null
export const app = deployment ? new CardApp(network, deployment) : null

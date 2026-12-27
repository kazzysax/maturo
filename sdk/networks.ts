export type NetworkName = 'mainnet' | 'testnet' | 'local'

export interface Network {
  name: NetworkName
  label: string
  rpc: string
  /** Where test accounts get test XLM. Null on mainnet, where nothing is free. */
  friendbot: string | null
  passphrase: string
  /** Where to look up a transaction, or null when there is no public explorer. */
  explorer: string | null
}

export const NETWORKS: Record<NetworkName, Network> = {
  mainnet: {
    name: 'mainnet',
    label: 'Stellar mainnet',
    rpc: 'https://mainnet.sorobanrpc.com',
    friendbot: null,
    passphrase: 'Public Global Stellar Network ; September 2015',
    explorer: 'https://stellar.expert/explorer/public',
  },
  testnet: {
    name: 'testnet',
    label: 'Stellar testnet',
    rpc: 'https://soroban-testnet.stellar.org',
    friendbot: 'https://friendbot.stellar.org',
    passphrase: 'Test SDF Network ; September 2015',
    explorer: 'https://stellar.expert/explorer/testnet',
  },
  local: {
    name: 'local',
    label: 'Local Stellar network',
    rpc: 'http://localhost:8000/rpc',
    friendbot: 'http://localhost:8000/friendbot',
    passphrase: 'Standalone Network ; February 2017',
    explorer: null,
  },
}

/** The addresses one deployment writes to deployments/<network>.json. */
export interface Deployment {
  network: NetworkName
  deployedAt: string
  issuer: string
  dollar: string
  fund: string
  cards: string
  daySecs: number
  wasm: { fund: string; cards: string }
  /** What each transaction did, and its hash. */
  transactions: { what: string; hash: string }[]
}

export const txLink = (net: Network, hash: string) =>
  net.explorer ? `${net.explorer}/tx/${hash}` : null

export const contractLink = (net: Network, id: string) =>
  net.explorer ? `${net.explorer}/contract/${id}` : null

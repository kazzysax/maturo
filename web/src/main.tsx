import '@fontsource-variable/schibsted-grotesk/wght.css'
import './styles.css'
import { StrictMode, Suspense, lazy, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import brand from '../../brand.json'
import { Landing } from './Landing.tsx'
import { Workspace } from './app/Workspace.tsx'

// The live app talks to a wallet, so its code only loads when it is opened.
const Live = lazy(() => import('./live/Live.tsx').then((m) => ({ default: m.Live })))
// Putting the contract on mainnet is for the owner, on their own computer.
const GoLive = import.meta.env.DEV
  ? lazy(() => import('./live/GoLive.tsx').then((m) => ({ default: m.GoLive })))
  : null

function useHash() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const update = () => setHash(location.hash)
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  return hash
}

function App() {
  const hash = useHash()
  const inApp = hash.startsWith('#/app')
  const live = hash.startsWith('#/live')
  useEffect(() => {
    document.title = inApp || live ? `${brand.name}: contract cards` : `${brand.name}. ${brand.about}`
    scrollTo(0, 0)
  }, [inApp, live, hash])
  if (live) {
    return (
      <Suspense>
        <Live path={hash.replace(/^#\/live\/?/, '')} />
      </Suspense>
    )
  }
  if (GoLive && hash === '#/golive') {
    return (
      <Suspense>
        <GoLive />
      </Suspense>
    )
  }
  return inApp ? <Workspace /> : <Landing />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

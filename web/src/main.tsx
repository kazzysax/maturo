import '@fontsource-variable/schibsted-grotesk/wght.css'
import './styles.css'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import brand from '../../brand.json'
import { Landing } from './Landing.tsx'
import { Workspace } from './app/Workspace.tsx'
import { Live, routeOf } from './live/Live.tsx'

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
  const walkthrough = hash.startsWith('#/try')
  const inApp = walkthrough || /^#\/(app|new|card\/)/.test(hash)
  useEffect(() => {
    document.title = inApp ? `${brand.name}: contract cards` : `${brand.name}. ${brand.about}`
    scrollTo(0, 0)
  }, [inApp, hash])
  if (walkthrough) return <Workspace />
  return inApp ? <Live route={routeOf(hash)} /> : <Landing />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

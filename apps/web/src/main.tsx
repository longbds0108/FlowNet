import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist/wght.css'
import '@fontsource-variable/geist-mono/wght.css'
import '@fontsource-variable/manrope/wght.css'
import './styles/tokens.css'
import './styles/typography.css'
import './styles/animations.css'
import './styles/base.css'
import App from './App'
import { stripBase } from './lib/base'

// The landing stylesheet is loaded only on "/". The Testnet app (every other route) never downloads it.
const isLanding = ['/', '/index.html'].includes(stripBase(window.location.pathname))

async function start() {
  if (isLanding) await import('./styles/landing.css')
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

void start()

import './polyfill'
import './app.css'

import { lazy, Suspense, useEffect, type ComponentType } from 'react'

import { AppShell } from './AppShell'
import { Link, match, usePath } from './router'
import { ChainProvider, WalletProvider } from './state'
import { TxProvider } from './tx'
import { ChainGate } from './ChainGate'
import { Empty, PageHead } from './ui'

const Overview = lazy(() => import('./pages/Overview'))
const Invoices = lazy(() => import('./pages/Invoices'))
const NetworkPage = lazy(() => import('./pages/Network'))
const Simulator = lazy(() => import('./pages/Simulator'))
const VaultPage = lazy(() => import('./pages/Vault'))
const Settlements = lazy(() => import('./pages/Settlements'))
const PlanDetail = lazy(() => import('./pages/PlanDetail'))
const Benchmark = lazy(() => import('./pages/Benchmark'))
const Evidence = lazy(() => import('./pages/Evidence'))
const Verify = lazy(() => import('./pages/Verify'))
const Judge = lazy(() => import('./pages/Judge'))
const Planner = lazy(() => import('./pages/Planner'))
const Pilot = lazy(() => import('./pages/Pilot'))
const GroupInvite = lazy(() => import('./pages/GroupInvite'))

const ROUTES: [string, ComponentType, string][] = [
  ['/overview', Overview, 'Overview'],
  ['/invoices', Invoices, 'Invoices'],
  ['/network', NetworkPage, 'Network'],
  ['/simulator', Simulator, 'Simulator'],
  ['/planner', Planner, 'Planner'],
  ['/pilot', Pilot, 'Pilot'],
  ['/vault', VaultPage, 'Vault'],
  ['/settlements', Settlements, 'Settlements'],
  ['/benchmark', Benchmark, 'Benchmark'],
  ['/evidence', Evidence, 'Evidence'],
  ['/verify', Verify, 'Verify'],
  ['/judge', Judge, 'For judges'],
  ['/group', GroupInvite, 'Group invite'],
]

const NEEDS_CHAIN = new Set(['/overview', '/invoices', '/network', '/vault', '/settlements', '/group'])

function Page() {
  const path = usePath().replace(/\/+$/, '') || '/'
  const detail = match('/settlements/:hash', path) ?? match('/plan/:hash', path)
  const route = ROUTES.find(([p]) => p === path)
  const title = detail ? 'Settlement plan' : (route?.[2] ?? 'Not found')

  useEffect(() => {
    document.title = `${title} · FlowNet Testnet`
    document.getElementById('app-main')?.focus({ preventScroll: true })
  }, [title])

  // Pages that read the contract wait for the first snapshot (skeleton, retry or error).
  if (detail)
    return (
      <ChainGate>
        <PlanDetail hash={detail.hash.toLowerCase()} />
      </ChainGate>
    )
  if (route) {
    const C = route[1]
    return NEEDS_CHAIN.has(path) ? (
      <ChainGate>
        <C />
      </ChainGate>
    ) : (
      <C />
    )
  }
  return (
    <>
      <PageHead title="Page not found" />
      <Empty
        title={`Nothing lives at ${path}.`}
        action={
          <Link to="/overview" className="btn btn--primary">
            Go to overview
          </Link>
        }
      />
    </>
  )
}

export default function AppRoot() {
  return (
    <WalletProvider>
      <ChainProvider>
        <TxProvider>
          <AppShell>
            <Suspense fallback={<p className="muted">Loading…</p>}>
              <Page />
            </Suspense>
          </AppShell>
        </TxProvider>
      </ChainProvider>
    </WalletProvider>
  )
}

import './polyfill'
import './app.css'

import { lazy, Suspense, useEffect, type ComponentType } from 'react'

import { stripBase } from '../lib/base'
import { AppShell } from './AppShell'
import { loadArchive } from './chain'
import { Link, match, usePath } from './router'
import { ChainProvider, WalletProvider } from './state'
import { TxProvider } from './tx'
import { ChainGate, type SkeletonShape } from './ChainGate'
import { Empty, PageHead } from './ui'

const PAGES = {
  overview: () => import('./pages/Overview'),
  invoices: () => import('./pages/Invoices'),
  network: () => import('./pages/Network'),
  simulator: () => import('./pages/Simulator'),
  vault: () => import('./pages/Vault'),
  settlements: () => import('./pages/Settlements'),
  plan: () => import('./pages/PlanDetail'),
  benchmark: () => import('./pages/Benchmark'),
  evidence: () => import('./pages/Evidence'),
  verify: () => import('./pages/Verify'),
  judge: () => import('./pages/Judge'),
  planner: () => import('./pages/Planner'),
  pilot: () => import('./pages/Pilot'),
  group: () => import('./pages/GroupInvite'),
}

// Start the first sync and the current page's code at once, instead of one
// after the other: the page chunk would otherwise wait behind ChainGate.
void loadArchive()
{
  const first = stripBase(window.location.pathname).split('/')[1] as keyof typeof PAGES | 'settlements'
  const key = first === 'settlements' && stripBase(window.location.pathname).split('/')[2] ? 'plan' : first
  void PAGES[key as keyof typeof PAGES]?.()
}

const Overview = lazy(PAGES.overview)
const Invoices = lazy(PAGES.invoices)
const NetworkPage = lazy(PAGES.network)
const Simulator = lazy(PAGES.simulator)
const VaultPage = lazy(PAGES.vault)
const Settlements = lazy(PAGES.settlements)
const PlanDetail = lazy(PAGES.plan)
const Benchmark = lazy(PAGES.benchmark)
const Evidence = lazy(PAGES.evidence)
const Verify = lazy(PAGES.verify)
const Judge = lazy(PAGES.judge)
const Planner = lazy(PAGES.planner)
const Pilot = lazy(PAGES.pilot)
const GroupInvite = lazy(PAGES.group)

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

/** Pages that read the contract, with the shape of their loading skeleton. */
const NEEDS_CHAIN = new Map<string, SkeletonShape>([
  ['/overview', 'overview'],
  ['/invoices', 'list'],
  ['/network', 'stats'],
  ['/vault', 'stats'],
  ['/settlements', 'list'],
  ['/group', 'list'],
])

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
      <ChainGate shape="detail">
        <PlanDetail hash={detail.hash.toLowerCase()} />
      </ChainGate>
    )
  if (route) {
    const C = route[1]
    return NEEDS_CHAIN.has(path) ? (
      <ChainGate shape={NEEDS_CHAIN.get(path)}>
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

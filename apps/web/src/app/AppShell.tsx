import { useState, type ReactNode } from 'react'
import {
  BarChart3,
  FileCheck2,
  FileText,
  FlaskConical,
  Gauge,
  LayoutDashboard,
  Menu,
  Network,
  RefreshCw,
  ShieldCheck,
  Vault,
  Wallet,
  Waypoints,
  X,
} from 'lucide-react'

import { FlowNetLogo } from '../components/ui/Logo'
import { DEPLOYMENT, explorerContract } from './config'
import { Link, usePath } from './router'
import { useChain, useWallet } from './state'
import { Short } from './ui'

const NAV = [
  { to: '/overview', label: 'Overview', icon: LayoutDashboard },
  { to: '/invoices', label: 'Invoices', icon: FileText },
  { to: '/network', label: 'Network', icon: Network },
  { to: '/simulator', label: 'Simulator', icon: FlaskConical },
  { to: '/vault', label: 'Vault', icon: Vault },
  { to: '/settlements', label: 'Settlements', icon: Waypoints },
  { to: '/benchmark', label: 'Benchmark', icon: BarChart3 },
  { to: '/evidence', label: 'Evidence', icon: FileCheck2 },
  { to: '/verify', label: 'Verify', icon: ShieldCheck },
]

function WalletPanel() {
  const w = useWallet()
  const [watching, setWatching] = useState(false)
  const [addr, setAddr] = useState('')
  const [bad, setBad] = useState(false)

  if (w.status === 'connected' || w.status === 'watch') {
    return (
      <div className="wallet-panel">
        <span className={`wallet-dot ${w.canSign ? 'is-ok' : 'is-warn'}`} aria-hidden="true" />
        <div className="wallet-panel__body">
          <span className="wallet-panel__label">{w.status === 'watch' ? 'Watching (read-only)' : w.canSign ? `${w.walletName ?? 'Wallet'}${w.networkPassphrase ? ' · Testnet' : ''}` : 'Wrong network'}</span>
          {w.address && <Short value={w.address} head={5} tail={4} />}
        </div>
        <button className="link-btn" onClick={w.disconnect}>
          Disconnect
        </button>
        {w.problem && <p className="wallet-panel__problem">{w.problem}</p>}
        {w.note && <p className="wallet-panel__note">{w.note}</p>}
      </div>
    )
  }
  return (
    <div className="wallet-panel wallet-panel--column">
      <button className="btn btn--primary btn--block" onClick={w.connect} disabled={w.status === 'connecting'}>
        <Wallet size={16} /> {w.status === 'connecting' ? 'Connecting…' : 'Connect wallet'}
      </button>
      {!watching ? (
        <button className="link-btn" onClick={() => setWatching(true)}>
          View an address without a wallet
        </button>
      ) : (
        <form
          className="watch-form"
          onSubmit={(e) => {
            e.preventDefault()
            setBad(!w.watch(addr))
          }}
        >
          <label className="sr-only" htmlFor="watch-addr">
            Stellar address (G…)
          </label>
          <input id="watch-addr" className="input input--sm mono" placeholder="G…" value={addr} onChange={(e) => setAddr(e.target.value)} aria-invalid={bad} />
          <button className="btn btn--ghost btn--sm">View</button>
          {bad && <span className="field-error">Not a valid G address.</span>}
        </form>
      )}
      {w.problem && <p className="wallet-panel__problem">{w.problem}</p>}
    </div>
  )
}

function SyncStatus() {
  const c = useChain()
  const at = c.data?.syncedAt ? new Date(c.data.syncedAt).toLocaleTimeString() : null
  return (
    <div className={`sync ${c.error ? 'sync--error' : ''}`} role="status">
      <Gauge size={14} aria-hidden="true" />
      <span>
        {c.error ? `RPC unreachable · showing ${at ? `copy from ${at}` : 'no data'} · writes off` : c.data ? `Ledger ${c.data.latestLedger} · synced ${at}` : 'Syncing…'}
      </span>
      <button className="icon-btn icon-btn--sm" onClick={c.refresh} aria-label="Refresh from chain" disabled={c.loading}>
        <RefreshCw size={13} className={c.loading ? 'spin' : ''} />
      </button>
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePath()
  const [open, setOpen] = useState(false)
  return (
    <div className="app">
      <a className="skip-link" href="#app-main">
        Skip to content
      </a>
      <aside className={`app-side ${open ? 'is-open' : ''}`} aria-label="App navigation">
        <div className="app-side__top">
          <Link to="/" className="app-brand" aria-label="FlowNet home">
            <FlowNetLogo />
          </Link>
          <button className="icon-btn app-side__close" onClick={() => setOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>
        <span className="env-badge" title={DEPLOYMENT.asset.label}>
          Testnet · {DEPLOYMENT.asset.code} simulated asset
        </span>
        <nav>
          <ul className="app-nav">
            {NAV.map(({ to, label, icon: Icon }) => {
              const active = path === to || path.startsWith(`${to}/`)
              return (
                <li key={to}>
                  <Link to={to} className={`app-nav__link ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => setOpen(false)}>
                    <Icon size={17} aria-hidden="true" />
                    {label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>
        <div className="app-side__foot">
          <WalletPanel />
          <a className="app-side__contract" href={explorerContract(DEPLOYMENT.flownet_contract_id)} target="_blank" rel="noreferrer">
            Contract <span className="mono">{DEPLOYMENT.flownet_contract_id.slice(0, 6)}…{DEPLOYMENT.flownet_contract_id.slice(-4)}</span>
          </a>
        </div>
      </aside>
      <div className="app-main-wrap">
        <header className="app-top">
          <button className="icon-btn app-top__menu" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu size={18} />
          </button>
          <SyncStatus />
        </header>
        <main id="app-main" className="app-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  )
}

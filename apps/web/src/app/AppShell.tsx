import { useCallback, useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { ChevronDown, ExternalLink, Menu, Moon, RefreshCw, Search, Sun, Wallet, X } from 'lucide-react'

import { FlowNetLogo } from '../components/ui/Logo'
import { DEPLOYMENT, explorerContract } from './config'
import { HistoryNotices, ReconnectNotice } from './ChainGate'
import { CommandMenu } from './CommandMenu'
import { GROUPS, IS_MAC, PRIMARY, activeFor, type NavGroup, type NavItem } from './nav'
import { Link, usePath } from './router'
import { withBase } from '../lib/base'
import { useChain, useWallet } from './state'
import { toggleTheme, useTheme, useThemeAttribute } from './theme'
import { ViewDemoA } from './WalletActions'
import { Short, Toaster } from './ui'

const EASE = [0.22, 1, 0.36, 1] as const
const POP = {
  initial: { opacity: 0, scale: 0.96, y: -6 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.97, y: -4 },
  transition: { duration: 0.2, ease: EASE },
}

/** Closes a popover on Escape (focus goes back to its button) or on a press outside it. */
function useDismiss(open: boolean, close: () => void, root: RefObject<HTMLElement | null>, trigger: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close()
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close, root, trigger])
}

// ---------------------------------------------------------------- wallet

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
          <span className="wallet-panel__label">
            {w.status === 'watch'
              ? 'Watching (read-only)'
              : w.canSign
                ? `${w.walletName ?? 'Wallet'}${w.networkPassphrase ? ' · Testnet' : ''}`
                : 'Wrong network'}
          </span>
          {w.address && <Short value={w.address} head={5} tail={4} />}
        </div>
        <button className="btn btn--ghost btn--sm btn--block" onClick={w.disconnect}>
          Disconnect
        </button>
        {w.problem && <p className="wallet-panel__problem">{w.problem}</p>}
      </div>
    )
  }
  return (
    <div className="wallet-panel wallet-panel--column">
      <button className="btn btn--primary btn--block" onClick={w.connect} disabled={w.status === 'connecting'}>
        <Wallet size={16} /> {w.status === 'connecting' ? 'Connecting…' : 'Connect wallet'}
      </button>
      <ViewDemoA className="btn btn--ghost btn--block" label="View demo wallet A" />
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

function ContractLink() {
  return (
    <a className="contract-link" href={explorerContract(DEPLOYMENT.flownet_contract_id)} target="_blank" rel="noreferrer">
      <span className="muted">Contract</span>
      <span className="mono">
        {DEPLOYMENT.flownet_contract_id.slice(0, 6)}…{DEPLOYMENT.flownet_contract_id.slice(-4)}
      </span>
      <ExternalLink size={13} aria-hidden="true" />
    </a>
  )
}

function WalletMenu() {
  const w = useWallet()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, close, root, trigger)

  // A connected wallet or a watched address closes the chooser.
  const known = w.status === 'connected' || w.status === 'watch'
  const [wasKnown, setWasKnown] = useState(known)
  if (known !== wasKnown) {
    setWasKnown(known)
    if (known) setOpen(false)
  }

  const label =
    w.status === 'watch' ? 'Watching (read-only)' : w.canSign ? `${w.walletName ?? 'Wallet'}${w.networkPassphrase ? ' · Testnet' : ''}` : 'Wrong network'

  return (
    <div className="pop" ref={root}>
      {known && w.address ? (
        <button
          ref={trigger}
          className={`wallet-chip ${w.problem ? 'has-problem' : ''}`}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`Wallet: ${label}`}
          onClick={() => setOpen((o) => !o)}
        >
          <span className={`wallet-dot ${w.canSign ? 'is-ok' : 'is-warn'}`} aria-hidden="true" />
          <Wallet size={17} className="wallet-chip__icon" aria-hidden="true" />
          <span className="wallet-chip__text">
            <span className="wallet-chip__label">{label}</span>
            <Short value={w.address} head={4} tail={4} copy={false} />
          </span>
          <ChevronDown size={14} className="wallet-chip__chev" aria-hidden="true" />
        </button>
      ) : (
        <button
          ref={trigger}
          className="btn btn--primary btn--sm wallet-trigger"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
        >
          <Wallet size={16} aria-hidden="true" />
          <span className="wallet-trigger__text">{w.status === 'connecting' ? 'Connecting…' : 'Connect wallet'}</span>
        </button>
      )}
      <AnimatePresence>
        {open && (
          <motion.div id={panelId} className="pop__panel pop__panel--wallet" {...POP}>
            <p className="pop__title">{known ? 'Wallet' : 'Choose how to continue'}</p>
            <WalletPanel />
            <ContractLink />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ---------------------------------------------------------------- chain status

function SyncStatus() {
  const c = useChain()
  const at = c.data?.syncedAt ? new Date(c.data.syncedAt).toLocaleTimeString() : null
  const text =
    c.health === 'reconnecting'
      ? 'Reconnecting…'
      : c.health === 'unreachable'
        ? `Testnet RPC unreachable · retrying every 15 s · ${at ? `copy from ${at}` : 'no data yet'} · writes off`
        : c.data
          ? `Ledger ${c.data.latestLedger} · synced ${at}`
          : 'Syncing…'
  const short =
    c.health === 'reconnecting' ? 'Reconnecting' : c.health === 'unreachable' ? 'RPC unreachable' : c.data ? `Ledger ${c.data.latestLedger}` : 'Syncing'
  const tone = c.health === 'unreachable' ? 'is-error' : c.health === 'reconnecting' ? 'is-warn' : c.data ? 'is-ok' : 'is-wait'
  return (
    <div className={`sync ${tone}`} role="status" title={text}>
      <span className="sync__dot" aria-hidden="true" />
      <span className="sync__short" aria-hidden="true">
        {short}
      </span>
      <span className="sr-only">{text}</span>
      <button className="sync__refresh" onClick={c.refresh} aria-label="Refresh from chain" title="Refresh from chain" disabled={c.loading}>
        <RefreshCw size={14} className={c.loading ? 'spin' : ''} aria-hidden="true" />
      </button>
    </div>
  )
}

// ---------------------------------------------------------------- theme

function ThemeToggle({ withLabel = false }: { withLabel?: boolean }) {
  const theme = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  const onClick = (e: ReactMouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    // A keyboard press has no pointer position: grow from the button's centre.
    const fromPointer = e.clientX !== 0 || e.clientY !== 0
    toggleTheme({ x: fromPointer ? e.clientX : r.left + r.width / 2, y: fromPointer ? e.clientY : r.top + r.height / 2 })
  }
  return (
    <button
      className={withLabel ? 'btn btn--ghost btn--block theme-btn' : 'tool-btn theme-btn'}
      onClick={onClick}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={theme}
          className="theme-btn__icon"
          initial={{ opacity: 0, rotate: -60, scale: 0.6 }}
          animate={{ opacity: 1, rotate: 0, scale: 1 }}
          exit={{ opacity: 0, rotate: 60, scale: 0.6 }}
          transition={{ duration: 0.25, ease: EASE }}
          aria-hidden="true"
        >
          {theme === 'dark' ? <Moon size={17} /> : <Sun size={17} />}
        </motion.span>
      </AnimatePresence>
      {withLabel && <span>{theme === 'dark' ? 'Dark theme' : 'Light theme'}</span>}
    </button>
  )
}

// ---------------------------------------------------------------- navigation

function Indicator() {
  return <motion.span layoutId="nav-indicator" className="nav-link__bg" transition={{ duration: 0.35, ease: EASE }} aria-hidden="true" />
}

function NavTab({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon
  return (
    <li>
      <Link to={item.to} className={`nav-link ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined} title={item.label}>
        {active && <Indicator />}
        <Icon size={16} aria-hidden="true" className="nav-link__icon" />
        <span className="nav-link__text">{item.label}</span>
      </Link>
    </li>
  )
}

function NavMenu({ group, current }: { group: NavGroup; current: string | null }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLLIElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, close, root, trigger)
  const activeItem = group.items.find((i) => i.to === current)
  const Icon = activeItem?.icon ?? group.icon
  return (
    <li className="pop" ref={root}>
      <button
        ref={trigger}
        className={`nav-link nav-link--menu ${activeItem ? 'is-active' : ''}`}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={activeItem ? `${group.label}: ${activeItem.label}` : group.label}
        title={group.label}
        onClick={() => setOpen((o) => !o)}
      >
        {activeItem && <Indicator />}
        <Icon size={16} aria-hidden="true" className="nav-link__icon" />
        <span className="nav-link__text">{activeItem?.label ?? group.label}</span>
        <ChevronDown size={14} aria-hidden="true" className={`nav-link__chev ${open ? 'is-open' : ''}`} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div id={panelId} className="pop__panel pop__panel--menu" {...POP}>
            <p className="pop__title">{group.label}</p>
            <ul className="menu-list">
              {group.items.map((it) => {
                const ItIcon = it.icon
                const on = it.to === current
                return (
                  <li key={it.to}>
                    <Link to={it.to} className={`menu-item ${on ? 'is-active' : ''}`} aria-current={on ? 'page' : undefined} onClick={close}>
                      <span className="menu-item__icon" aria-hidden="true">
                        <ItIcon size={16} />
                      </span>
                      <span className="menu-item__text">
                        <span className="menu-item__label">{it.label}</span>
                        <span className="menu-item__hint">{it.hint}</span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}

function MobileMenu({ open, onClose, current }: { open: boolean; onClose: () => void; current: string | null }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.current?.querySelector<HTMLElement>('a, button')?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])
  const groups: { label: string; items: NavItem[] }[] = [{ label: 'Workspace', items: PRIMARY }, ...GROUPS]
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="sheet-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
        >
          <motion.div
            ref={panel}
            id="app-menu"
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-label="App navigation"
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.26, ease: EASE }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet__head">
              <span className="pop__title">Menu</span>
              <button className="tool-btn" onClick={onClose} aria-label="Close menu">
                <X size={18} />
              </button>
            </div>
            <nav aria-label="App pages">
              {groups.map((g) => (
                <div key={g.label} className="sheet__group">
                  <p className="sheet__label">{g.label}</p>
                  <ul className="sheet__list">
                    {g.items.map((it) => {
                      const Icon = it.icon
                      const on = it.to === current
                      return (
                        <li key={it.to}>
                          <Link to={it.to} className={`sheet__link ${on ? 'is-active' : ''}`} aria-current={on ? 'page' : undefined} onClick={onClose}>
                            <Icon size={17} aria-hidden="true" />
                            {it.label}
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </nav>
            <div className="sheet__foot">
              <ThemeToggle withLabel />
              <ContractLink />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// ---------------------------------------------------------------- shell

export function AppShell({ children }: { children: ReactNode }) {
  useThemeAttribute()
  const theme = useTheme()
  const path = usePath()
  const current = activeFor(path)
  const [menu, setMenu] = useState(false)
  const [search, setSearch] = useState(false)
  const closeMenu = useCallback(() => setMenu(false), [])
  const closeSearch = useCallback(() => setSearch(false), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearch((s) => !s)
      } else if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        setSearch(true)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="app">
      <a className="skip-link" href="#app-main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="topbar__inner">
          {/* A full page load, not a client-side route: the landing stylesheet only loads on a fresh "/" visit. */}
          <a href={withBase('/')} className="topbar__brand" aria-label="FlowNet home">
            <FlowNetLogo tone={theme === 'dark' ? 'light' : 'brand'} />
          </a>
          <nav className="topnav" aria-label="App navigation">
            <LayoutGroup id="topnav">
              <ul className="topnav__track">
                {PRIMARY.map((it) => (
                  <NavTab key={it.to} item={it} active={it.to === current} />
                ))}
                <li className="topnav__sep" aria-hidden="true" />
                {GROUPS.map((g) => (
                  <NavMenu key={g.id} group={g} current={current} />
                ))}
              </ul>
            </LayoutGroup>
          </nav>
          <div className="topbar__tools">
            <button
              className="tool-btn search-btn"
              onClick={() => setSearch(true)}
              aria-label="Search pages"
              aria-keyshortcuts={IS_MAC ? 'Meta+K' : 'Control+K'}
            >
              <Search size={17} aria-hidden="true" />
              <span className="search-btn__text">Search</span>
              <kbd className="kbd search-btn__kbd">{IS_MAC ? '⌘K' : 'Ctrl K'}</kbd>
            </button>
            <SyncStatus />
            <span className="topbar__theme">
              <ThemeToggle />
            </span>
            <WalletMenu />
            <button className="tool-btn topbar__menu" onClick={() => setMenu(true)} aria-label="Open menu" aria-expanded={menu} aria-controls="app-menu">
              <Menu size={18} />
            </button>
          </div>
        </div>
      </header>
      <MobileMenu open={menu} onClose={closeMenu} current={current} />
      <CommandMenu open={search} onClose={closeSearch} />
      <main id="app-main" className="app-main" tabIndex={-1}>
        <ReconnectNotice />
        <HistoryNotices />
        <div className="page" key={path}>
          {children}
        </div>
      </main>
      <Toaster />
    </div>
  )
}

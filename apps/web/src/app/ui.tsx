/** Small presentational helpers for the app routes. */
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { formatAmount, formatAmountShort, type InvoiceStatusName, type PlanStatusName } from '@flownet/schema'

import { DEPLOYMENT } from './config'

const ALIASES = new Map(Object.entries(DEPLOYMENT.demo_wallets).map(([k, v]) => [v, `Demo\u00a0${k}`]))

export function alias(address: string): string | null {
  return ALIASES.get(address) ?? null
}

/** Locale display with the full 7-decimal value on hover/focus (spec §8). */
export function Amount({ units, code = true, full = false, className }: { units: bigint; code?: boolean; full?: boolean; className?: string }) {
  const exact = formatAmount(units)
  return (
    <span className={`amount mono ${className ?? ''}`} title={`${exact} ${DEPLOYMENT.asset.code}`}>
      {full ? exact : formatAmountShort(units)}
      {code && <span className="amount__code"> {DEPLOYMENT.asset.code}</span>}
    </span>
  )
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className="icon-btn icon-btn--sm"
      aria-label={done ? 'Copied' : `${label}: ${text}`}
      title={done ? 'Copied' : label}
      onClick={() => {
        navigator.clipboard.writeText(text).then(() => {
          setDone(true)
          showToast('Copied')
          window.setTimeout(() => setDone(false), 1400)
        })
      }}
    >
      {done ? <Check size={13} /> : <Copy size={13} />}
    </button>
  )
}

/** Shortened hash/address for tables; copy always gives the full value. Long values are cut in the middle. */
export function Short({ value, head = 6, tail = 4, copy = true }: { value: string; head?: number; tail?: number; copy?: boolean }) {
  const name = alias(value)
  return (
    <span className="short">
      {name && <span className="short__alias">{name}</span>}
      <span className="mono nowrap" title={value}>
        {value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value}
      </span>
      {copy && <CopyButton text={value} />}
    </span>
  )
}

export function Full({ value }: { value: string }) {
  return (
    <span className="full-hash">
      <span className="mono break">{value}</span>
      <CopyButton text={value} />
    </span>
  )
}

const INV_TONE: Record<InvoiceStatusName, string> = {
  Pending: 'warn',
  Open: 'info',
  Partial: 'info',
  Paid: 'ok',
  Rejected: 'muted',
  Voided: 'muted',
  Disputed: 'error',
}

const PLAN_TONE: Record<PlanStatusName, string> = {
  Proposed: 'info',
  Approving: 'warn',
  Ready: 'ok',
  Settled: 'ok',
  Cancelled: 'muted',
  Expired: 'error',
}

export function StatusBadge({ status }: { status: InvoiceStatusName | PlanStatusName | 'Unknown' }) {
  const tone = status === 'Unknown' ? 'muted' : ((INV_TONE as Record<string, string>)[status] ?? PLAN_TONE[status as PlanStatusName])
  return <span className={`status status--${tone}`}>{status}</span>
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className ?? ''}`}>
      {(title || actions) && (
        <header className="card__head">
          {title && <h2 className="card__title">{title}</h2>}
          {actions && <div className="card__actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

/** One metric. `hero` marks the single key number on a page (contrast tile). */
export function Stat({ label, children, hint, hero = false }: { label: string; children: ReactNode; hint?: ReactNode; hero?: boolean }) {
  return (
    <div className={hero ? 'stat stat--hero' : 'stat'}>
      <dt className="stat__label">{label}</dt>
      <dd className="stat__value">{children}</dd>
      {hint && <dd className="stat__hint">{hint}</dd>}
    </div>
  )
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty__title">{title}</p>
      {children && <p className="empty__body">{children}</p>}
      {action}
    </div>
  )
}

export function PageHead({ title, lead, actions }: { title: string; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1 className="page-head__title">{title}</h1>
        {lead && <p className="page-head__lead">{lead}</p>}
      </div>
      {actions && <div className="page-head__actions">{actions}</div>}
    </header>
  )
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode }) {
  return (
    <div className={`notice notice--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  )
}

export function time(sec: bigint | number): string {
  return new Date(Number(sec) * 1000)
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d+Z$/, ' UTC')
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "15 Dec 15:41" in UTC; the year is added when it is not the current one. */
export function shortTime(sec: bigint | number): string {
  const d = new Date(Number(sec) * 1000)
  const hm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
  const year = d.getUTCFullYear() === new Date().getUTCFullYear() ? '' : ` ${d.getUTCFullYear()}`
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year} ${hm}`
}

/** Date cell: short text that never wraps; the full UTC time is in the tooltip. */
export function DateTime({ sec }: { sec: bigint | number }) {
  return (
    <time className="nowrap" dateTime={new Date(Number(sec) * 1000).toISOString()} title={time(sec)}>
      {shortTime(sec)}
    </time>
  )
}

// ---------------------------------------------------------------- toast

let toastText: string | null = null
let toastTimer: number | undefined
const toastListeners = new Set<() => void>()

/** Short confirmation, e.g. "Copied". Shown by Toaster in the app shell. */
export function showToast(message: string) {
  toastText = message
  toastListeners.forEach((l) => l())
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toastText = null
    toastListeners.forEach((l) => l())
  }, 1800)
}

export function Toaster() {
  const text = useSyncExternalStore(
    (cb) => {
      toastListeners.add(cb)
      return () => toastListeners.delete(cb)
    },
    () => toastText,
    () => null,
  )
  return text ? (
    <div className="toast" role="status" aria-live="polite">
      {text}
    </div>
  ) : null
}

export function relative(sec: bigint | number): string {
  const d = Number(sec) - Date.now() / 1000
  const abs = Math.abs(d)
  const s =
    abs < 90
      ? `${Math.round(abs)} s`
      : abs < 5400
        ? `${Math.round(abs / 60)} min`
        : abs < 172800
          ? `${Math.round(abs / 3600)} h`
          : `${Math.round(abs / 86400)} d`
  return d >= 0 ? `in ${s}` : `${s} ago`
}

/**
 * One place for the four states of any page that reads the contract:
 *  - loading: no snapshot yet → skeleton bars, never zeros or "Nothing here yet";
 *  - reconnecting (first failure, retried in 3 s) → skeleton, or a note over the cached copy;
 *  - error (RPC still failing after the retries) → message and a Retry button;
 *  - ready → the page, with its own empty states.
 */
import { RefreshCw, WifiOff } from 'lucide-react'
import type { ReactNode } from 'react'

import { useChain } from './state'
import { Notice } from './ui'

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton" aria-busy="true" aria-label="Loading from Testnet">
      <span className="skeleton__bar skeleton__bar--title" />
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="skeleton__bar" style={{ width: `${88 - i * 14}%` }} />
      ))}
      <span className="sr-only">Loading from Testnet…</span>
    </div>
  )
}

/** Shown over a page whose data is stale or being refreshed. */
export function ReconnectNotice() {
  const c = useChain()
  if (c.health !== 'reconnecting' || !c.data) return null
  return <Notice tone="info">Reconnecting to Testnet… Showing the last copy from {new Date(c.data.syncedAt).toLocaleTimeString()}. Writes are paused.</Notice>
}

export function ChainGate({ children }: { children: ReactNode }) {
  const c = useChain()
  if (c.data) return <>{children}</>
  if (c.health === 'unreachable') {
    return (
      <div className="chain-error" role="alert">
        <WifiOff size={20} aria-hidden="true" />
        <div>
          <p className="chain-error__title">Testnet RPC did not answer</p>
          <p className="muted">
            The app retried each request three times with backoff, then retries again every 15 seconds. Nothing is shown as zero while the data is unknown.
          </p>
          {c.error && <p className="mono muted break">{c.error}</p>}
        </div>
        <button className="btn btn--primary btn--sm" onClick={c.refresh} disabled={c.loading}>
          <RefreshCw size={14} className={c.loading ? 'spin' : ''} aria-hidden="true" /> Retry
        </button>
      </div>
    )
  }
  return (
    <>
      <p className="muted">{c.health === 'reconnecting' ? 'Reconnecting to Testnet…' : 'Connecting to Testnet…'}</p>
      <Skeleton />
    </>
  )
}

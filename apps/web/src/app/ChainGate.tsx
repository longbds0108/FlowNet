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
  if (c.fromCache && c.data && c.health === 'ok')
    return (
      <Notice tone="info">
        Data at ledger {c.data.latestLedger.toLocaleString('en-US')}, saved on this device at {new Date(c.data.syncedAt).toLocaleString()}. Syncing with
        Testnet… Writes are paused until it is current.
      </Notice>
    )
  if (c.health !== 'reconnecting' || !c.data) return null
  return <Notice tone="info">Reconnecting to Testnet… Showing the last copy from {new Date(c.data.syncedAt).toLocaleTimeString()}. Writes are paused.</Notice>
}

/**
 * History checks, shown on every page: the archive failed its integrity check,
 * some ledgers are in neither the archive nor RPC, or the archive and contract
 * storage disagree (DATA_MISMATCH). Silent when everything is covered and agrees.
 */
export function HistoryNotices() {
  const d = useChain().data
  if (!d) return null
  return (
    <>
      {d.mismatches.length > 0 && (
        <Notice tone="error">
          <strong>DATA_MISMATCH.</strong> The event archive and contract storage disagree: {d.mismatches.slice(0, 3).join('; ')}
          {d.mismatches.length > 3 ? ` and ${d.mismatches.length - 3} more` : ''}. Balances and statuses shown are read from storage.
        </Notice>
      )}
      {d.archive.state === 'invalid' && <Notice tone="warn">The event archive was ignored because it failed its check ({d.archive.error}).</Notice>}
      {d.historyGap && (
        <Notice tone="warn">
          Some contract history is older than the RPC retention window and not in the event archive. Lists may be incomplete; balances are still read live.
        </Notice>
      )}
    </>
  )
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

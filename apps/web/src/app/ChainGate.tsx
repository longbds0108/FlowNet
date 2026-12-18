/**
 * One place for the four states of any page that reads the contract:
 *  - loading: no snapshot yet → skeleton bars, never zeros or "Nothing here yet";
 *  - reconnecting (first failure, retried in 3 s) → skeleton, or a note over the cached copy;
 *  - error (RPC still failing after the retries) → message and a Retry button;
 *  - ready → the page, with its own empty states.
 */
import { RefreshCw, WifiOff } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'

import { onSyncLedger, syncLedger } from './chain'
import { useChain } from './state'
import { Notice } from './ui'

export type SkeletonShape = 'overview' | 'list' | 'stats' | 'detail'

const Bar = ({ w, cls = '' }: { w: string; cls?: string }) => <span className={`skeleton__bar ${cls}`} style={{ width: w }} />

/** A grey copy of the page that is loading, with the same blocks in the same places. Never numbers. */
export function Skeleton({ shape = 'list', rows = 5 }: { shape?: SkeletonShape; rows?: number }) {
  const tiles = shape === 'overview' ? 4 : shape === 'stats' ? 3 : 0
  return (
    <div className={`sk sk--${shape}`} aria-busy="true">
      <span className="sr-only">Loading from Testnet…</span>
      <div className="sk__head" aria-hidden="true">
        <Bar w="34%" cls="skeleton__bar--title" />
        <Bar w="62%" />
      </div>
      {tiles > 0 && (
        <div className="sk__tiles" aria-hidden="true">
          {Array.from({ length: tiles }, (_, i) => (
            <div key={i} className="sk__tile">
              <Bar w="45%" />
              <Bar w="70%" cls="sk__num" />
            </div>
          ))}
        </div>
      )}
      {shape === 'list' && (
        <div className="sk__tabs" aria-hidden="true">
          {[64, 84, 64, 70, 40].map((w, i) => (
            <span key={i} className="skeleton__bar sk__tab" style={{ width: w }} />
          ))}
        </div>
      )}
      <div className="sk__card" aria-hidden="true">
        <Bar w="28%" cls="skeleton__bar--title" />
        {Array.from({ length: shape === 'detail' ? 6 : rows }, (_, i) =>
          shape === 'detail' ? (
            <div key={i} className="sk__kv">
              <Bar w="22%" />
              <Bar w={`${40 + ((i * 17) % 30)}%`} />
            </div>
          ) : (
            <div key={i} className="sk__row">
              <div className="sk__row-line">
                <Bar w="38%" />
                <span className="skeleton__bar sk__badge" />
              </div>
              <Bar w={`${52 - ((i * 9) % 20)}%`} />
            </div>
          ),
        )}
      </div>
    </div>
  )
}

/** "Reading Testnet… (ledger X)", only once a first load has taken more than 3 seconds. */
function SlowSync() {
  const [slow, setSlow] = useState(false)
  const ledger = useSyncExternalStore(onSyncLedger, syncLedger)
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), 3_000)
    return () => window.clearTimeout(t)
  }, [])
  if (!slow) return null
  return (
    <p className="muted sync-note">
      Reading Testnet…{ledger ? ` (ledger ${ledger.toLocaleString('en-US')})` : ''}
    </p>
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

export function ChainGate({ children, shape = 'list' }: { children: ReactNode; shape?: SkeletonShape }) {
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
      {c.health === 'reconnecting' ? <p className="muted sync-note">Reconnecting to Testnet…</p> : <SlowSync />}
      <Skeleton shape={shape} />
    </>
  )
}

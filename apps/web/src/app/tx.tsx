/**
 * One review-sign-submit flow for every write (spec §10, §8.2):
 * simulate first (no wallet on error) → show network, contract, call, fee and
 * a shortened XDR → wallet signs that exact envelope → hash saved before
 * sending → success only after the network confirms.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Check, Copy, ExternalLink, Loader2, ShieldAlert, X } from 'lucide-react'
import type { xdr } from '@stellar/stellar-sdk'
import { prepare, prepareClassic, submit, SimulationFailed, waitFor, type Prepared, type Submitted } from '@flownet/schema'

import { CHAIN, DEPLOYMENT, explorerTx, WRITES_CONFIGURED } from './config'
import { useChain, useWallet } from './state'

export interface TxRequest {
  title: string
  /** Contract method; or, with `operation`, a label for the classic operation. */
  method: string
  args: xdr.ScVal[]
  /** A classic Stellar operation (e.g. changeTrust) instead of a FlowNet contract call. */
  operation?: xdr.Operation
  /** Plain-language rows shown before signing. */
  summary: [string, ReactNode][]
  /** Extra text that must be read before signing (e.g. spec §8.1 wording). */
  statement?: ReactNode
  onConfirmed?: (r: Submitted) => void
}

type Phase =
  | { k: 'preparing' }
  | { k: 'blocked'; message: string; hint?: string }
  | { k: 'review'; prepared: Prepared }
  | { k: 'signing'; prepared: Prepared }
  | { k: 'submitted'; hash: string }
  | { k: 'done'; result: Submitted }
  | { k: 'unconfirmed'; hash: string; envelope: string }
  | { k: 'failed'; message: string; hash?: string }

const TxCtx = createContext<((r: TxRequest) => void) | null>(null)
const PENDING_KEY = 'flownet:pending'

function remember(hash: string, title: string) {
  try {
    const all = JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]') as { hash: string; title: string; at: string }[]
    all.unshift({ hash, title, at: new Date().toISOString() })
    localStorage.setItem(PENDING_KEY, JSON.stringify(all.slice(0, 50)))
  } catch {
    /* ignore */
  }
}

export function recentTransactions(): { hash: string; title: string; at: string }[] {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]')
  } catch {
    return []
  }
}

const stroopsToXlm = (s: string | number) => (Number(s) / 1e7).toFixed(7)

export function TxProvider({ children }: { children: ReactNode }) {
  const wallet = useWallet()
  const chain = useChain()
  const [req, setReq] = useState<TxRequest | null>(null)
  const [phase, setPhase] = useState<Phase>({ k: 'preparing' })
  const live = useRef(0)

  const run = useCallback(
    (r: TxRequest) => {
      const id = ++live.current
      setReq(r)
      if (!WRITES_CONFIGURED) return setPhase({ k: 'blocked', message: 'Contract or SAC ID is not configured: Testnet writes are locked.' })
      if (!wallet.address || !wallet.canSign) return setPhase({ k: 'blocked', message: wallet.problem ?? 'Connect a Stellar wallet on Testnet to sign.' })
      if (chain.error) return setPhase({ k: 'blocked', message: 'RPC is not reachable. Writes are disabled until the data is current again.' })
      if (chain.fromCache)
        return setPhase({ k: 'blocked', message: 'Showing the copy saved on this device. Writes resume once the Testnet sync has finished.' })
      setPhase({ k: 'preparing' })
      const prepared = r.operation ? prepareClassic(CHAIN, wallet.address, r.operation) : prepare(CHAIN, wallet.address, r.method, r.args)
      prepared
        .then((prepared) => id === live.current && setPhase({ k: 'review', prepared }))
        .catch((e) => {
          if (id !== live.current) return
          if (e instanceof SimulationFailed) setPhase({ k: 'blocked', message: e.message })
          else setPhase({ k: 'blocked', message: e instanceof Error ? e.message : String(e) })
        })
    },
    [wallet, chain.error, chain.fromCache],
  )

  const sign = async (prepared: Prepared) => {
    if (!req) return
    setPhase({ k: 'signing', prepared })
    try {
      const res = await submit(CHAIN, prepared, wallet.sign, (hash) => {
        remember(hash, req.title)
        setPhase({ k: 'submitted', hash })
      })
      if (res.status === 'SUCCESS') {
        setPhase({ k: 'done', result: res })
        req.onConfirmed?.(res)
        chain.refresh()
      } else if (res.status === 'UNCONFIRMED') setPhase({ k: 'unconfirmed', hash: res.hash, envelope: res.envelopeXdr })
      else
        setPhase({ k: 'failed', message: 'The network recorded the transaction as FAILED. Balances were not changed by FlowNet; check fees.', hash: res.hash })
    } catch (e) {
      setPhase({ k: 'failed', message: e instanceof Error ? e.message : String(e) })
    }
  }

  const lookAgain = async (hash: string, envelope: string) => {
    setPhase({ k: 'submitted', hash })
    const res = await waitFor(CHAIN, hash, envelope)
    if (res.status === 'SUCCESS') {
      setPhase({ k: 'done', result: res })
      req?.onConfirmed?.(res)
      chain.refresh()
    } else if (res.status === 'FAILED') setPhase({ k: 'failed', message: 'Recorded as FAILED.', hash })
    else setPhase({ k: 'unconfirmed', hash, envelope })
  }

  const close = () => {
    live.current++
    setReq(null)
  }
  const value = useMemo(() => run, [run])

  // Focus moves into the dialog when it opens and returns to the control that opened it.
  const dialog = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const isOpen = req !== null
  useEffect(() => {
    if (!isOpen) return
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const first = dialog.current?.querySelector<HTMLElement>(FOCUSABLE)
    ;(first ?? dialog.current)?.focus()
    const back = opener.current
    return () => back?.focus?.()
  }, [isOpen])

  /** Escape closes (unless a signature is pending); Tab and Shift+Tab stay inside the dialog. */
  const onDialogKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && phase.k !== 'signing') {
      e.stopPropagation()
      close()
      return
    }
    if (e.key !== 'Tab' || !dialog.current) return
    const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hasAttribute('disabled'))
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    <TxCtx.Provider value={value}>
      {children}
      {req && (
        <div className="tx-backdrop" role="presentation" onClick={(e) => e.target === e.currentTarget && phase.k !== 'signing' && close()}>
          <div ref={dialog} className="tx-dialog" role="dialog" aria-modal="true" aria-labelledby="tx-title" tabIndex={-1} onKeyDown={onDialogKey}>
            <header className="tx-dialog__head">
              <h2 id="tx-title">{req.title}</h2>
              <button className="icon-btn" onClick={close} aria-label="Close" disabled={phase.k === 'signing'}>
                <X size={18} />
              </button>
            </header>

            <dl className="kv">
              <div>
                <dt>Network</dt>
                <dd>Stellar Testnet</dd>
              </div>
              <div>
                <dt>Wallet</dt>
                <dd className="mono break">{wallet.address ?? '—'}</dd>
              </div>
              <div>
                <dt>Contract</dt>
                <dd className="mono break">{req.operation ? 'None (classic Stellar operation)' : DEPLOYMENT.flownet_contract_id}</dd>
              </div>
              <div>
                <dt>Asset</dt>
                <dd>
                  {DEPLOYMENT.asset.code} · issuer <span className="mono break">{DEPLOYMENT.asset.issuer}</span>
                  {DEPLOYMENT.asset.simulated && <span className="tag tag--warn">simulated asset</span>}
                </dd>
              </div>
              <div>
                <dt>{req.operation ? 'Operation' : 'Call'}</dt>
                <dd className="mono">{req.method}</dd>
              </div>
              {req.summary.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            {req.statement && <div className="tx-statement">{req.statement}</div>}

            {phase.k === 'preparing' && (
              <p className="tx-status">
                <Loader2 className="spin" size={16} />{' '}
                {req.operation ? 'Building the transaction.' : 'Simulating on Testnet. Only an estimate until the network confirms.'}
              </p>
            )}
            {phase.k === 'blocked' && (
              <p className="tx-status tx-status--error" role="alert">
                <ShieldAlert size={16} /> {phase.message} Nothing was sent and the wallet was not opened.
              </p>
            )}
            {(phase.k === 'review' || phase.k === 'signing') && (
              <>
                <dl className="kv kv--compact">
                  <div>
                    <dt>Estimated fee</dt>
                    <dd>
                      {stroopsToXlm(phase.prepared.fee)} XLM{' '}
                      <span className="muted">
                        (resource fee {stroopsToXlm(phase.prepared.minResourceFee)} XLM, paid in XLM, separate from {DEPLOYMENT.asset.code})
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt>Envelope</dt>
                    <dd className="mono break">
                      {phase.prepared.tx.toXDR().slice(0, 28)}…{phase.prepared.tx.toXDR().slice(-20)}{' '}
                      <button className="link-btn" onClick={() => navigator.clipboard.writeText(phase.prepared.tx.toXDR())}>
                        <Copy size={13} /> Copy full XDR
                      </button>
                    </dd>
                  </div>
                </dl>
                <div className="tx-actions">
                  <button className="btn btn--ghost" onClick={close} disabled={phase.k === 'signing'}>
                    Cancel
                  </button>
                  <button className="btn btn--primary" onClick={() => sign(phase.prepared)} disabled={phase.k === 'signing'}>
                    {phase.k === 'signing' ? (
                      <>
                        <Loader2 className="spin" size={16} /> Waiting for {wallet.walletName ?? 'your wallet'}…
                      </>
                    ) : (
                      `Sign in ${wallet.walletName ?? 'wallet'}`
                    )}
                  </button>
                </div>
              </>
            )}
            {phase.k === 'submitted' && (
              <p className="tx-status">
                <Loader2 className="spin" size={16} /> Sent. Waiting for the network to confirm <span className="mono">{phase.hash.slice(0, 12)}…</span>. The
                hash is saved; you can close this window.
              </p>
            )}
            {phase.k === 'done' && (
              <p className="tx-status tx-status--ok" role="status">
                <Check size={16} /> Confirmed in ledger {phase.result.ledger}.{' '}
                <a href={explorerTx(phase.result.hash)} target="_blank" rel="noreferrer">
                  View transaction <ExternalLink size={13} />
                </a>
              </p>
            )}
            {phase.k === 'unconfirmed' && (
              <div className="tx-status tx-status--warn" role="status">
                Unconfirmed after 60 s. Do not resend a payment: look the same hash up again.{' '}
                <button className="link-btn" onClick={() => lookAgain(phase.hash, phase.envelope)}>
                  Look up {phase.hash.slice(0, 10)}…
                </button>
              </div>
            )}
            {phase.k === 'failed' && (
              <p className="tx-status tx-status--error" role="alert">
                <ShieldAlert size={16} /> {phase.message}
                {phase.hash && (
                  <>
                    {' '}
                    <a href={explorerTx(phase.hash)} target="_blank" rel="noreferrer">
                      Transaction
                    </a>
                  </>
                )}
              </p>
            )}
          </div>
        </div>
      )}
    </TxCtx.Provider>
  )
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function useTx(): { run: (r: TxRequest) => void } {
  const run = useContext(TxCtx)
  if (!run) throw new Error('TxProvider missing')
  return useMemo(() => ({ run }), [run])
}

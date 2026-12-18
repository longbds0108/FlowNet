/**
 * "Get test FUSD": one button for Vault, /judge and the Guided demo.
 *
 * Calls POST /api/faucet. The server asks Friendbot for XLM when the account is
 * new, and the FUSD test issuer tops the account up to 50 FUSD once a trustline
 * exists. The trustline itself is signed here, by the user's own wallet; the
 * site never holds a key for the user.
 */
import { Wallet } from 'lucide-react'
import { useState } from 'react'

import { api, type FaucetReply } from './api'
import { DEPLOYMENT, explorerTx } from './config'
import { useChain, useWallet } from './state'
import { trustlineRequest } from './trustline'
import { useTx } from './tx'

const code = DEPLOYMENT.asset.code

type View = { k: 'idle' } | { k: 'busy' } | { k: 'reply'; reply: FaucetReply } | { k: 'error'; message: string; unavailable: boolean }

export function FaucetButton({ onFunded, className = '' }: { onFunded?: () => void; className?: string }) {
  const w = useWallet()
  const chain = useChain()
  const tx = useTx()
  const [view, setView] = useState<View>({ k: 'idle' })

  const ask = async () => {
    if (!w.address) return
    setView({ k: 'busy' })
    const r = await api<FaucetReply>('faucet', { method: 'POST', body: { address: w.address } })
    if (!r.ok) return setView({ k: 'error', message: r.error, unavailable: r.unavailable })
    setView({ k: 'reply', reply: r.body })
    if (r.body.status === 'sent' || r.body.status === 'funded_xlm') {
      onFunded?.()
      void chain.refresh()
    }
  }

  const addTrustline = () => tx.run(trustlineRequest(() => void ask()))

  if (!w.address) {
    return (
      <div className={`faucet ${className}`}>
        <button className="btn btn--secondary btn--sm is-locked" onClick={() => void w.connect()}>
          <Wallet size={14} aria-hidden="true" /> Get test {code}
        </button>
        <p className="field-help">Connect a Testnet wallet first. The faucet sends Testnet XLM and up to 50 {code} (simulated test asset).</p>
      </div>
    )
  }

  const reply = view.k === 'reply' ? view.reply : null
  const needsTrust = reply?.status === 'funded_xlm' || reply?.status === 'needs_trustline'

  return (
    <div className={`faucet ${className}`}>
      <div className="faucet__row">
        <button className="btn btn--primary btn--sm" onClick={() => void ask()} disabled={view.k === 'busy'} aria-describedby="faucet-out">
          {view.k === 'busy' ? 'Asking the faucet…' : `Get test ${code}`}
        </button>
        {needsTrust && (
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => (w.canSign ? addTrustline() : void w.connect())}
            title={w.canSign ? undefined : 'Connect a Stellar wallet on Testnet to sign.'}
          >
            Add {code} trustline
          </button>
        )}
      </div>
      <div id="faucet-out" className="faucet__out" aria-live="polite">
        {view.k === 'idle' && (
          <p className="field-help">
            Testnet only. Tops this wallet up to 50 {code}, a simulated test asset. One top-up per address and per network each hour.
          </p>
        )}
        {view.k === 'error' && (
          <p className={view.unavailable ? 'field-help' : 'field-error'}>
            {view.unavailable
              ? `The faucet is not available on this deployment (${view.message}). Ask the maintainer for test ${code}, or run the app locally with the issuer key set.`
              : view.message}
          </p>
        )}
        {reply && (
          <p className={reply.status === 'not_authorized' ? 'field-error' : 'field-help'}>
            {reply.message}{' '}
            {reply.status === 'sent' && (
              <a href={explorerTx(reply.tx_hash)} target="_blank" rel="noreferrer">
                View transaction <span className="mono">{reply.tx_hash.slice(0, 10)}…</span>
              </a>
            )}
            {reply.status === 'funded_xlm' && reply.friendbot_tx && (
              <a href={explorerTx(reply.friendbot_tx)} target="_blank" rel="noreferrer">
                Friendbot transaction
              </a>
            )}
          </p>
        )}
      </div>
    </div>
  )
}

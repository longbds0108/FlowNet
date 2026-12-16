/**
 * Wallet-related controls shared by the pages. Nothing here signs or stores a
 * key: "View as demo wallet A" only watches a public G-address, read-only.
 */
import type { ReactNode } from 'react'
import { Wallet } from 'lucide-react'

import { DEPLOYMENT } from './config'
import { useWallet } from './state'

export const DEMO_A: string = DEPLOYMENT.demo_wallets.A

/** Read-only view of demo wallet A: the reviewer can see balances and invoices without a wallet. */
export function ViewDemoA({ className = 'btn btn--ghost', label = 'View as demo wallet A (read-only)' }: { className?: string; label?: string }) {
  const w = useWallet()
  if (w.status === 'watch' && w.address === DEMO_A) return null
  return (
    <button type="button" className={className} onClick={() => w.watch(DEMO_A)}>
      {label}
    </button>
  )
}

/**
 * A control that needs a Testnet wallet. Without one it stays clickable: the
 * line under it says what the wallet is for, and the click opens Connect wallet.
 */
export function WalletRequired({
  children,
  purpose,
  onReady,
  className = 'btn btn--primary',
}: {
  children: ReactNode
  /** Finishes the sentence "Connect a Testnet wallet to …". */
  purpose: string
  onReady: () => void
  className?: string
}) {
  const w = useWallet()
  if (w.canSign)
    return (
      <button type="button" className={className} onClick={onReady}>
        {children}
      </button>
    )
  return (
    <span className="wallet-required">
      <button type="button" className={`${className} is-locked`} aria-describedby="wallet-required-hint" onClick={() => void w.connect()}>
        <Wallet size={14} aria-hidden="true" /> {children}
      </button>
      <span id="wallet-required-hint" className="wallet-required__hint">
        Connect a Testnet wallet to {purpose}.
      </span>
    </span>
  )
}

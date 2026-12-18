/**
 * Wallet-related controls shared by the pages. Nothing here signs or stores a
 * key: "View as demo wallet A" only watches a public G-address, read-only.
 */
import { useId, type ReactNode } from 'react'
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
 * The page's main action when no wallet can sign: view demo wallet A read-only,
 * or, once already viewing it, connect a wallet. Renders nothing with a wallet.
 */
export function NoWalletPrimary({ className = 'btn btn--primary' }: { className?: string }) {
  const w = useWallet()
  if (w.canSign) return null
  if (w.status === 'watch' && w.address === DEMO_A)
    return (
      <button type="button" className={className} onClick={() => void w.connect()}>
        <Wallet size={14} aria-hidden="true" /> Connect wallet
      </button>
    )
  return (
    <button type="button" className={className} onClick={() => w.watch(DEMO_A)}>
      View as demo wallet A (read-only)
    </button>
  )
}

/**
 * A button that signs. With a wallet it is the primary button. Without one it
 * is secondary, a line under it says what the wallet is for, and a click opens
 * Connect wallet instead of the action.
 */
export function WriteButton({
  children,
  purpose,
  onClick,
  type = 'button',
  disabled = false,
  title,
  size,
  hint = true,
  unavailable = false,
}: {
  children: ReactNode
  /** Finishes the sentence "Connect a wallet to …". */
  purpose: string
  onClick?: () => void
  type?: 'button' | 'submit'
  /** Applies only with a wallet: without one the button always opens Connect. */
  disabled?: boolean
  title?: string
  size?: 'sm'
  /** Show the "Connect a wallet to …" line under the button (else it is the tooltip). */
  hint?: boolean
  /** The action cannot happen here at all (for example sample data): disabled with or without a wallet. */
  unavailable?: boolean
}) {
  const w = useWallet()
  const id = useId()
  const sm = size === 'sm' ? ' btn--sm' : ''
  if (unavailable)
    return (
      <button type="button" className={`btn btn--secondary${sm}`} disabled title={title}>
        {children}
      </button>
    )
  if (w.canSign)
    return (
      <button type={type} className={`btn btn--primary${sm}`} disabled={disabled} title={title} onClick={onClick}>
        {children}
      </button>
    )
  const text = `Connect a wallet to ${purpose}.`
  const button = (
    <button
      type="button"
      className={`btn btn--secondary is-locked${sm}`}
      aria-describedby={hint ? id : undefined}
      title={hint ? undefined : text}
      onClick={() => void w.connect()}
    >
      <Wallet size={14} aria-hidden="true" /> {children}
    </button>
  )
  if (!hint) return button
  return (
    <span className="wallet-required">
      {button}
      <span id={id} className="wallet-required__hint">
        {text}
      </span>
    </span>
  )
}

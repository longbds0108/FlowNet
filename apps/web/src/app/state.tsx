/** App-wide state: wallet (Freighter or watch-only) and the chain snapshot. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import freighter from '@stellar/freighter-api'
import { StrKey } from '@stellar/stellar-sdk'
import type { Signer } from '@flownet/schema'

import { snapshot, type Snapshot } from './chain'
import { CHAIN } from './config'

// ---------------------------------------------------------------- wallet

export type WalletStatus = 'disconnected' | 'connecting' | 'connected' | 'watch' | 'unavailable'

export interface Wallet {
  status: WalletStatus
  address: string | null
  networkPassphrase: string | null
  /** True only for a Freighter wallet on the configured network. */
  canSign: boolean
  problem: string | null
  connect: () => Promise<void>
  watch: (address: string) => boolean
  disconnect: () => void
  sign: Signer
}

const WalletCtx = createContext<Wallet | null>(null)
const WATCH_KEY = 'flownet:watch'

export function WalletProvider({ children }: { children: ReactNode }) {
  // A watch-only address chosen earlier is restored on first render (no effect needed).
  const [saved] = useState(() => {
    const v = localStorage.getItem(WATCH_KEY)
    return v && StrKey.isValidEd25519PublicKey(v) ? v : null
  })
  const [status, setStatus] = useState<WalletStatus>(saved ? 'watch' : 'disconnected')
  const [address, setAddress] = useState<string | null>(saved)
  const [passphrase, setPassphrase] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const readNetwork = useCallback(async () => {
    const net = await freighter.getNetworkDetails()
    if (net.error) throw new Error(String(net.error.message ?? net.error))
    setPassphrase(net.networkPassphrase)
    setProblem(net.networkPassphrase === CHAIN.networkPassphrase ? null : `Freighter is on "${net.network}". Switch it to Testnet, then reconnect.`)
  }, [])

  const connect = useCallback(async () => {
    setStatus('connecting')
    setProblem(null)
    try {
      const c = await freighter.isConnected()
      if (!c.isConnected) {
        setStatus('unavailable')
        setProblem('Freighter is not installed or is locked. You can still use the simulator and the read-only views.')
        return
      }
      const acc = await freighter.requestAccess()
      if (acc.error || !acc.address) {
        setStatus('disconnected')
        setProblem(acc.error ? String(acc.error.message ?? acc.error) : 'Access was not granted.')
        return
      }
      setAddress(acc.address)
      await readNetwork()
      setStatus('connected')
      localStorage.removeItem(WATCH_KEY)
    } catch (e) {
      setStatus('unavailable')
      setProblem(e instanceof Error ? e.message : String(e))
    }
  }, [readNetwork])

  const watch = useCallback((a: string) => {
    const v = a.trim()
    if (!StrKey.isValidEd25519PublicKey(v)) return false
    setAddress(v)
    setPassphrase(null)
    setStatus('watch')
    setProblem(null)
    localStorage.setItem(WATCH_KEY, v)
    return true
  }, [])

  const disconnect = useCallback(() => {
    setAddress(null)
    setStatus('disconnected')
    setPassphrase(null)
    setProblem(null)
    localStorage.removeItem(WATCH_KEY)
  }, [])

  useEffect(() => {
    if (saved) return
    // Reconnect silently if the site is already allowed.
    freighter
      .isAllowed()
      .then(async (a) => {
        if (!a.isAllowed) return
        const r = await freighter.getAddress()
        if (r.address) {
          setAddress(r.address)
          await readNetwork()
          setStatus('connected')
        }
      })
      .catch(() => {})
  }, [saved, readNetwork])

  const sign: Signer = useCallback(
    async (xdr, networkPassphrase) => {
      if (!address) throw new Error('No wallet connected')
      const r = await freighter.signTransaction(xdr, { networkPassphrase, address })
      if (r.error) throw new Error(`Wallet refused: ${String(r.error.message ?? r.error)}`)
      return r.signedTxXdr
    },
    [address],
  )

  const value = useMemo<Wallet>(
    () => ({
      status,
      address,
      networkPassphrase: passphrase,
      canSign: status === 'connected' && passphrase === CHAIN.networkPassphrase,
      problem,
      connect,
      watch,
      disconnect,
      sign,
    }),
    [status, address, passphrase, problem, connect, watch, disconnect, sign],
  )
  return <WalletCtx.Provider value={value}>{children}</WalletCtx.Provider>
}

export function useWallet(): Wallet {
  const w = useContext(WalletCtx)
  if (!w) throw new Error('WalletProvider missing')
  return w
}

// ---------------------------------------------------------------- chain snapshot

export interface ChainState {
  data: Snapshot | null
  loading: boolean
  /** Last refresh failed: show the cached copy with its time and lock writes. */
  error: string | null
  refresh: () => Promise<void>
}

const ChainCtx = createContext<ChainState | null>(null)

export function ChainProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Snapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)

  const refresh = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    setLoading(true)
    try {
      setData(await snapshot())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      busy.current = false
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const first = window.setTimeout(refresh, 0)
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh()
    }, 30_000)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(t)
    }
  }, [refresh])

  const value = useMemo(() => ({ data, loading, error, refresh }), [data, loading, error, refresh])
  return <ChainCtx.Provider value={value}>{children}</ChainCtx.Provider>
}

export function useChain(): ChainState {
  const c = useContext(ChainCtx)
  if (!c) throw new Error('ChainProvider missing')
  return c
}

// ---------------------------------------------------------------- local labels

/** Off-chain references the user typed or imported in this browser (never sent on-chain). */
const LABEL_KEY = 'flownet:labels'

export function getLabels(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(LABEL_KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

export function setLabel(id: string, reference: string) {
  const all = getLabels()
  all[id] = reference
  localStorage.setItem(LABEL_KEY, JSON.stringify(all))
}

/** App-wide state: wallet (any Stellar wallet via Stellar Wallets Kit, or watch-only) and the chain snapshot. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { StrKey } from '@stellar/stellar-sdk'
import type { Signer } from '@flownet/schema'

import { snapshot, type Snapshot } from './chain'
import { CHAIN } from './config'
import { readCachedSnapshot, saveSnapshot } from './snapshotCache'
import { checkSigned } from './signCheck'

/** The wallet kit (all adapters) is fetched only when a wallet is actually used. */
const walletKit = () => import('./walletKit')

function errorText(e: unknown): string {
  if (e instanceof Error) return e.message
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message)
  return String(e)
}

// ---------------------------------------------------------------- wallet

export type WalletStatus = 'disconnected' | 'connecting' | 'connected' | 'watch' | 'unavailable'

export interface Wallet {
  status: WalletStatus
  address: string | null
  /** Product name of the connected wallet, e.g. "Varial" or "xBull". */
  walletName: string | null
  /** null when the wallet cannot report its network (Albedo, Lobstr, …). */
  networkPassphrase: string | null
  /** Connected, and not known to be on another network. Every signature is still checked against Testnet. */
  canSign: boolean
  problem: string | null
  connect: () => Promise<void>
  watch: (address: string) => boolean
  disconnect: () => void
  sign: Signer
}

const WalletCtx = createContext<Wallet | null>(null)
const WATCH_KEY = 'flownet:watch'
const KIT_ADDRESS_KEY = '@StellarWalletsKit/activeAddress'

function networkProblem(passphrase: string | null): string | null {
  if (passphrase === null || passphrase === CHAIN.networkPassphrase) return null
  return `The wallet is on "${passphrase}". Switch it to Testnet, then reconnect.`
}

export function WalletProvider({ children }: { children: ReactNode }) {
  // Restored on first render without an effect: a watch-only address, or the
  // session the kit keeps in localStorage (no wallet prompt on reload).
  const [saved] = useState(() => {
    const watch = localStorage.getItem(WATCH_KEY)
    if (watch && StrKey.isValidEd25519PublicKey(watch)) return { kind: 'watch' as const, address: watch }
    const kitAddress = localStorage.getItem(KIT_ADDRESS_KEY)
    if (kitAddress && StrKey.isValidEd25519PublicKey(kitAddress)) return { kind: 'kit' as const, address: kitAddress }
    return null
  })
  const [status, setStatus] = useState<WalletStatus>(saved?.kind === 'watch' ? 'watch' : saved ? 'connected' : 'disconnected')
  const [address, setAddress] = useState<string | null>(saved?.address ?? null)
  const [name, setName] = useState<string | null>(null)
  const [passphrase, setPassphrase] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const readWallet = useCallback(async () => {
    const m = await walletKit()
    setName(m.walletName())
    const net = await m.walletNetwork()
    setPassphrase(net)
    setProblem(networkProblem(net))
  }, [])

  const connect = useCallback(async () => {
    setStatus('connecting')
    setProblem(null)
    try {
      const { address: a } = await (await walletKit()).kit().authModal()
      if (!StrKey.isValidEd25519PublicKey(a)) throw new Error(`The wallet returned "${a}", which is not a Stellar account address.`)
      setAddress(a)
      localStorage.removeItem(WATCH_KEY)
      await readWallet()
      setStatus('connected')
    } catch (e) {
      setStatus('disconnected')
      // Closing the wallet picker is a choice, not an error.
      setProblem(/closed the modal/i.test(errorText(e)) ? null : errorText(e))
    }
  }, [readWallet])

  const watch = useCallback((a: string) => {
    const v = a.trim()
    if (!StrKey.isValidEd25519PublicKey(v)) return false
    if (localStorage.getItem(KIT_ADDRESS_KEY))
      walletKit()
        .then((m) => m.kit().disconnect())
        .catch(() => {})
    setAddress(v)
    setName(null)
    setPassphrase(null)
    setStatus('watch')
    setProblem(null)
    localStorage.setItem(WATCH_KEY, v)
    return true
  }, [])

  const disconnect = useCallback(() => {
    if (localStorage.getItem(KIT_ADDRESS_KEY))
      walletKit()
        .then((m) => m.kit().disconnect())
        .catch(() => {})
    setAddress(null)
    setName(null)
    setStatus('disconnected')
    setPassphrase(null)
    setProblem(null)
    localStorage.removeItem(WATCH_KEY)
  }, [])

  // A restored kit session: read the wallet's name and network once, then follow
  // account switches made inside the wallet.
  useEffect(() => {
    if (saved?.kind !== 'kit') return
    let live = true
    const t = window.setTimeout(() => readWallet().catch((e) => live && setProblem(errorText(e))), 0)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [saved, readWallet])

  useEffect(() => {
    if (status !== 'connected') return
    let unsubscribe: (() => void) | null = null
    let live = true
    walletKit().then((m) => {
      if (!live) return
      unsubscribe = m.kit().on(m.KitEventType.STATE_UPDATED, (ev) => {
        if (ev.payload.address && ev.payload.address !== address) setAddress(ev.payload.address)
      })
    })
    return () => {
      live = false
      unsubscribe?.()
    }
  }, [status, address])

  const sign: Signer = useCallback(
    async (xdr, networkPassphrase) => {
      if (!address) throw new Error('No wallet connected')
      let signed: string
      try {
        signed = (await (await walletKit()).kit().signTransaction(xdr, { networkPassphrase, address })).signedTxXdr
      } catch (e) {
        throw new Error(`Wallet refused: ${errorText(e)}`, { cause: e })
      }
      checkSigned(xdr, signed, address, CHAIN.networkPassphrase)
      return signed
    },
    [address],
  )

  const value = useMemo<Wallet>(
    () => ({
      status,
      address,
      walletName: name,
      networkPassphrase: passphrase,
      canSign: status === 'connected' && !!address && networkProblem(passphrase) === null,
      problem,
      connect,
      watch,
      disconnect,
      sign,
    }),
    [status, address, name, passphrase, problem, connect, watch, disconnect, sign],
  )
  return <WalletCtx.Provider value={value}>{children}</WalletCtx.Provider>
}

export function useWallet(): Wallet {
  const w = useContext(WalletCtx)
  if (!w) throw new Error('WalletProvider missing')
  return w
}

// ---------------------------------------------------------------- chain snapshot

/**
 * ok: last refresh worked. reconnecting: the first failure, retried in 3 s.
 * unreachable: a second failure in a row, retried every 15 s and on demand.
 */
export type ChainHealth = 'ok' | 'reconnecting' | 'unreachable'

export interface ChainState {
  data: Snapshot | null
  loading: boolean
  /** Last refresh failed: show the cached copy with its time and lock writes. */
  error: string | null
  health: ChainHealth
  /** data is the copy saved on this device, shown until the first live sync ends. Writes are paused. */
  fromCache: boolean
  refresh: () => Promise<void>
}

const RECONNECT_MS = [3_000, 15_000]

const ChainCtx = createContext<ChainState | null>(null)

export function ChainProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Snapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [health, setHealth] = useState<ChainHealth>('ok')
  const [fromCache, setFromCache] = useState(false)
  const live = useRef(false)
  const busy = useRef(false)
  const failures = useRef(0)
  const retryTimer = useRef<number | undefined>(undefined)
  const mounted = useRef(true)
  const [retryTick, setRetryTick] = useState(0)

  const refresh = useCallback(async () => {
    if (busy.current) return
    window.clearTimeout(retryTimer.current)
    busy.current = true
    setLoading(true)
    try {
      const snap = await snapshot()
      if (!mounted.current) return
      failures.current = 0
      live.current = true
      setData(snap)
      setFromCache(false)
      void saveSnapshot(snap)
      setError(null)
      setHealth('ok')
    } catch (e) {
      if (!mounted.current) return
      failures.current += 1
      setError(e instanceof Error ? e.message : String(e))
      const step = Math.min(failures.current, RECONNECT_MS.length) - 1
      setHealth(failures.current === 1 ? 'reconnecting' : 'unreachable')
      // Retry on its own; the snapshot itself already retried each RPC call.
      retryTimer.current = window.setTimeout(() => setRetryTick((t) => t + 1), RECONNECT_MS[step])
    } finally {
      busy.current = false
      if (mounted.current) setLoading(false)
    }
  }, [])

  // A scheduled retry bumps retryTick; this effect then runs refresh once.
  useEffect(() => {
    if (retryTick === 0) return
    const t = window.setTimeout(() => void refresh(), 0)
    return () => window.clearTimeout(t)
  }, [retryTick, refresh])

  useEffect(() => {
    mounted.current = true
    // The copy saved on this device, shown at once unless the live sync was faster.
    void readCachedSnapshot().then((cached) => {
      if (cached && mounted.current && !live.current) {
        setData(cached)
        setFromCache(true)
      }
    })
    const first = window.setTimeout(refresh, 0)
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh()
    }, 30_000)
    return () => {
      mounted.current = false
      window.clearTimeout(first)
      window.clearTimeout(retryTimer.current)
      window.clearInterval(t)
    }
  }, [refresh])

  const value = useMemo(() => ({ data, loading, error, health, fromCache, refresh }), [data, loading, error, health, fromCache, refresh])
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

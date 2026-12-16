/**
 * Browser-side read model. Contract events (getEvents) tell us which invoices
 * and plans exist; their current state is read from the contract itself by
 * simulation. A small local cache keeps the last good copy with its timestamp
 * so the UI can stay readable (write-locked) when RPC is down (spec §8.2).
 */
import type { rpc } from '@stellar/stellar-sdk'
import {
  decode,
  fetchJson,
  invoiceFromNative,
  planFromNative,
  read,
  readRpc,
  withRetry,
  receiptFromNative,
  sc,
  SimulationFailed,
  toHex,
  vaultFromNative,
  type InvoiceView,
  type PlanView,
  type ReceiptView,
  type VaultView,
} from '@flownet/schema'

import { CHAIN, DEPLOYMENT, READER, SAC } from './config'

export interface EventRow {
  id: string
  ledger: number
  closedAt: string
  txHash: string
  type: string
  key: string
  data: Record<string, unknown> | null
}

export interface Snapshot {
  invoices: Map<string, InvoiceView | 'unknown'>
  plans: Map<string, PlanView | 'unknown'>
  receipts: Map<string, ReceiptView>
  events: EventRow[]
  latestLedger: number
  oldestLedger: number
  /** true when the deployment is older than the RPC retention window */
  historyGap: boolean
  syncedAt: string
}

const CACHE_KEY = `flownet:events:${DEPLOYMENT.flownet_contract_id}`

interface EventCache {
  cursor: string | null
  events: EventRow[]
}

function loadCache(): EventCache {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (raw) return JSON.parse(raw) as EventCache
  } catch {
    /* ignore */
  }
  return { cursor: null, events: [] }
}

function saveCache(c: EventCache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(c))
  } catch {
    /* quota: the next sync rebuilds */
  }
}

function plain(v: unknown): unknown {
  if (typeof v === 'bigint') return v.toString()
  if (v instanceof Uint8Array) return toHex(v)
  if (Array.isArray(v)) return v.map(plain)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
  return v
}

/** Incremental getEvents sync with a cursor; re-reading a page never duplicates (keyed by event id). */
export async function syncEvents(): Promise<{ events: EventRow[]; latest: number; oldest: number; gap: boolean }> {
  const health = await readRpc(CHAIN, (s) => s.getHealth())
  const cache = loadCache()
  const byId = new Map(cache.events.map((e) => [e.id, e]))
  const gap = DEPLOYMENT.start_ledger < health.oldestLedger
  let cursor = cache.cursor
  const filters: rpc.Api.EventFilter[] = [{ type: 'contract', contractIds: [CHAIN.contractId] }]
  for (let page = 0; page < 40; page++) {
    let res: rpc.Api.GetEventsResponse
    try {
      res = await readRpc(CHAIN, (s) =>
        cursor
          ? s.getEvents({ filters, cursor, limit: 200 })
          : s.getEvents({ filters, startLedger: Math.max(DEPLOYMENT.start_ledger, health.oldestLedger), limit: 200 }),
      )
    } catch (e) {
      // cursor outside the window: restart from the oldest readable ledger
      if (cursor) {
        cursor = null
        continue
      }
      throw e
    }
    for (const ev of res.events) {
      const topic = ev.topic.map((t) => decode(t))
      byId.set(ev.id, {
        id: ev.id,
        ledger: ev.ledger,
        closedAt: ev.ledgerClosedAt,
        txHash: ev.txHash,
        type: String(topic[0]),
        key: topic[1] instanceof Uint8Array ? toHex(topic[1]) : String(topic[1]),
        data: plain(decode(ev.value)) as Record<string, unknown>,
      })
    }
    cursor = res.cursor ?? cursor
    if (res.events.length < 200) break
  }
  const events = [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1))
  saveCache({ cursor, events })
  return { events, latest: health.latestLedger, oldest: health.oldestLedger, gap }
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++
        out[k] = await fn(items[k])
      }
    }),
  )
  return out
}

async function view(method: string, args: Parameters<typeof read>[3], cfg = CHAIN): Promise<unknown> {
  return decode(await read(cfg, READER, method, args))
}

export async function getInvoice(id: string): Promise<InvoiceView | 'unknown' | null> {
  try {
    const n = await view('get_invoice', [sc.bytes32(id)])
    return n == null ? null : invoiceFromNative(id, n as Record<string, unknown>)
  } catch (e) {
    if (e instanceof SimulationFailed) return 'unknown' // archived or unreadable: never assume zero
    throw e
  }
}

export async function getPlan(hash: string): Promise<PlanView | 'unknown' | null> {
  try {
    const n = await view('get_plan', [sc.bytes32(hash)])
    return n == null ? null : planFromNative(hash, n as Record<string, unknown>)
  } catch (e) {
    if (e instanceof SimulationFailed) return 'unknown'
    throw e
  }
}

export async function getReceipt(hash: string): Promise<ReceiptView | null> {
  const n = await view('get_receipt', [sc.bytes32(hash)])
  return n == null ? null : receiptFromNative(n as Record<string, unknown>)
}

export async function getVault(owner: string): Promise<VaultView> {
  return vaultFromNative((await view('get_vault', [sc.address(owner)])) as Record<string, unknown>)
}

export async function getLiability(): Promise<{ liability: bigint; surplus: bigint }> {
  const [l, s] = await Promise.all([view('get_liability', []), view('get_surplus', [])])
  return { liability: BigInt(l as bigint), surplus: BigInt(s as bigint) }
}

export async function tokenBalance(owner: string): Promise<bigint | null> {
  try {
    return BigInt((await view('balance', [sc.address(owner)], SAC)) as bigint)
  } catch {
    return null
  }
}

export async function snapshot(): Promise<Snapshot> {
  const { events, latest, oldest, gap } = await syncEvents()
  const invoiceIds = [...new Set(events.filter((e) => e.type === 'inv_created').map((e) => e.key))]
  const planHashes = [...new Set(events.filter((e) => e.type === 'proposed').map((e) => e.key))]
  const [invs, plans] = await Promise.all([pool(invoiceIds, 6, getInvoice), pool(planHashes, 6, getPlan)])
  const invoices = new Map<string, InvoiceView | 'unknown'>()
  invoiceIds.forEach((id, i) => {
    const v = invs[i]
    if (v) invoices.set(id, v)
  })
  const planMap = new Map<string, PlanView | 'unknown'>()
  planHashes.forEach((h, i) => {
    const v = plans[i]
    if (v) planMap.set(h, v)
  })
  const settled = [...planMap.values()].filter((p): p is PlanView => p !== 'unknown' && p.status === 'Settled')
  const receipts = new Map<string, ReceiptView>()
  const rs = await pool(settled, 6, (p) => getReceipt(p.hash))
  settled.forEach((p, i) => {
    const r = rs[i]
    if (r) receipts.set(p.hash, r)
  })
  return { invoices, plans: planMap, receipts, events, latestLedger: latest, oldestLedger: oldest, historyGap: gap, syncedAt: new Date().toISOString() }
}

/** Horizon account: XLM available, trustline to the configured asset. */
export interface AccountInfo {
  exists: boolean
  xlm: string | null
  trustline: { balance: string; limit: string; authorized: boolean } | null
  subentries: number
}

export async function accountInfo(address: string): Promise<AccountInfo> {
  const { status, body } = await withRetry(() =>
    fetchJson<{
      balances: { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string; limit?: string; is_authorized?: boolean }[]
      subentry_count: number
    }>(`${DEPLOYMENT.horizon_url}/accounts/${address}`),
  )
  if (status === 404 || !body) return { exists: false, xlm: null, trustline: null, subentries: 0 }
  const a = body
  const native = a.balances.find((b) => b.asset_type === 'native')
  const tl = a.balances.find((b) => b.asset_code === DEPLOYMENT.asset.code && b.asset_issuer === DEPLOYMENT.asset.issuer)
  return {
    exists: true,
    xlm: native?.balance ?? null,
    trustline: tl ? { balance: tl.balance, limit: tl.limit ?? '0', authorized: tl.is_authorized !== false } : null,
    subentries: a.subentry_count,
  }
}

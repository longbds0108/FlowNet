/**
 * Browser-side read model. Contract events tell us which invoices and plans
 * exist: first from the committed event archive (public/archive, the history
 * RPC no longer keeps), then from getEvents for everything newer. Their current
 * state is always read from contract storage, never from the archive. A small
 * local cache keeps the last good copy with its timestamp so the UI can stay
 * readable (write-locked) when RPC is down (spec §8.2).
 */
import type { rpc } from '@stellar/stellar-sdk'
import {
  ArchiveError,
  decode,
  fetchJson,
  historyGap,
  mergeEvents,
  parseArchive,
  plainValue,
  readAllEvents,
  type ArchiveManifest,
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

import { withBase } from '../lib/base'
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
  /** true only when some ledgers since start_ledger are in neither the archive nor RPC */
  historyGap: boolean
  archive: ArchiveStatus
  /** Archive and contract storage disagree (DATA_MISMATCH). Empty when they agree. */
  mismatches: string[]
  syncedAt: string
}

export type ArchiveStatus =
  { state: 'ok'; events: number; fromLedger: number; toLedger: number; generatedAt: string } | { state: 'missing' } | { state: 'invalid'; error: string }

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

export interface LoadedArchive {
  events: EventRow[]
  manifest: ArchiveManifest
}

let archivePromise: Promise<LoadedArchive | ArchiveStatus> | null = null

/** Fetches and checks the committed archive once per page load. Never throws: a bad archive is reported and ignored. */
export function loadArchive(): Promise<LoadedArchive | ArchiveStatus> {
  archivePromise ??= (async () => {
    try {
      const m = await fetch(withBase('/archive/manifest.json'))
      if (!m.ok || !(m.headers.get('content-type') ?? '').includes('json')) return { state: 'missing' } as const
      const manifest = (await m.json()) as ArchiveManifest
      const text = await (await fetch(withBase('/archive/events.jsonl'))).text()
      const events = parseArchive(text, manifest, { contract: DEPLOYMENT.flownet_contract_id, startLedger: DEPLOYMENT.start_ledger }).map((e): EventRow => ({
        id: e.id,
        ledger: e.ledger,
        closedAt: e.ledger_closed_at,
        txHash: e.tx_hash,
        type: e.type,
        key: e.key,
        data: e.value as Record<string, unknown> | null,
      }))
      return { events, manifest }
    } catch (e) {
      return { state: 'invalid', error: e instanceof ArchiveError ? e.message : `archive unreadable: ${e instanceof Error ? e.message : String(e)}` } as const
    }
  })()
  return archivePromise
}

const isLoaded = (a: LoadedArchive | ArchiveStatus): a is LoadedArchive => 'manifest' in a

/**
 * Archive, then getEvents from where the archive (or the local cache) ends.
 * Re-reading any page never duplicates: events are keyed by their RPC id.
 */
export async function syncEvents(): Promise<{ events: EventRow[]; latest: number; oldest: number; gap: boolean; archive: ArchiveStatus }> {
  const [health, loaded] = await Promise.all([readRpc(CHAIN, (s) => s.getHealth()), loadArchive()])
  const archive = isLoaded(loaded) ? loaded : null
  const cache = loadCache()
  const gap = historyGap(DEPLOYMENT.start_ledger, health.oldestLedger, archive?.manifest ?? null)
  const from = Math.max(archive ? archive.manifest.to_ledger : DEPLOYMENT.start_ledger, health.oldestLedger)
  const filters: rpc.Api.EventFilter[] = [{ type: 'contract', contractIds: [CHAIN.contractId] }]
  const page = (req: { startLedger: number } | { cursor: string }) => readRpc(CHAIN, (s) => s.getEvents({ filters, limit: 200, ...req }))
  let read: Awaited<ReturnType<typeof readAllEvents<rpc.Api.EventResponse>>>
  try {
    read = await readAllEvents(page, cache.cursor ? { cursor: cache.cursor } : from, 40)
  } catch (e) {
    // cursor outside the window: restart from where the archive ends
    if (!cache.cursor) throw e
    read = await readAllEvents(page, from, 40)
  }
  const live = read.events.map((ev): EventRow => {
    const topic = ev.topic.map((t) => decode(t))
    return {
      id: ev.id,
      ledger: ev.ledger,
      closedAt: ev.ledgerClosedAt,
      txHash: ev.txHash,
      type: String(topic[0]),
      key: topic[1] instanceof Uint8Array ? toHex(topic[1]) : String(topic[1]),
      data: plainValue(decode(ev.value)) as Record<string, unknown>,
    }
  })
  const fresh = mergeEvents(cache.events, live)
  saveCache({ cursor: read.cursor, events: fresh })
  const events = mergeEvents(archive?.events ?? [], fresh)
  const status: ArchiveStatus = archive
    ? {
        state: 'ok',
        events: archive.events.length,
        fromLedger: archive.manifest.from_ledger,
        toLedger: archive.manifest.to_ledger,
        generatedAt: archive.manifest.generated_at,
      }
    : (loaded as ArchiveStatus)
  return { events, latest: read.latestLedger, oldest: health.oldestLedger, gap, archive: status }
}

/**
 * DATA_MISMATCH: what the archive says happened must still be true in contract
 * storage. An archived invoice that storage does not know, or an archived
 * settlement whose plan is not Settled, means the two sources disagree.
 */
export function archiveMismatches(
  archived: readonly EventRow[],
  invoices: ReadonlyMap<string, InvoiceView | 'unknown' | null>,
  plans: ReadonlyMap<string, PlanView | 'unknown' | null>,
): string[] {
  const out: string[] = []
  for (const e of archived) {
    if (e.type === 'inv_created' && invoices.get(e.key) === null) out.push(`invoice ${e.key.slice(0, 8)}… is in the archive but not in contract storage`)
    if (e.type === 'settled') {
      const p = plans.get(e.key)
      if (p === null || (p && p !== 'unknown' && p.status !== 'Settled'))
        out.push(`plan ${e.key.slice(0, 8)}… is settled in the archive but not in contract storage`)
    }
  }
  return out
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
  const { events, latest, oldest, gap, archive } = await syncEvents()
  const invoiceIds = [...new Set(events.filter((e) => e.type === 'inv_created').map((e) => e.key))]
  const planHashes = [...new Set(events.filter((e) => e.type === 'proposed').map((e) => e.key))]
  const [invs, plans] = await Promise.all([pool(invoiceIds, 6, getInvoice), pool(planHashes, 6, getPlan)])
  const invoices = new Map<string, InvoiceView | 'unknown'>()
  const readInvoices = new Map<string, InvoiceView | 'unknown' | null>()
  invoiceIds.forEach((id, i) => {
    const v = invs[i]
    readInvoices.set(id, v)
    if (v) invoices.set(id, v)
  })
  const planMap = new Map<string, PlanView | 'unknown'>()
  const readPlans = new Map<string, PlanView | 'unknown' | null>()
  planHashes.forEach((h, i) => {
    const v = plans[i]
    readPlans.set(h, v)
    if (v) planMap.set(h, v)
  })
  const settled = [...planMap.values()].filter((p): p is PlanView => p !== 'unknown' && p.status === 'Settled')
  const receipts = new Map<string, ReceiptView>()
  const rs = await pool(settled, 6, (p) => getReceipt(p.hash))
  settled.forEach((p, i) => {
    const r = rs[i]
    if (r) receipts.set(p.hash, r)
  })
  const loaded = await loadArchive()
  const mismatches = isLoaded(loaded) ? archiveMismatches(loaded.events, readInvoices, readPlans) : []
  return {
    invoices,
    plans: planMap,
    receipts,
    events,
    latestLedger: latest,
    oldestLedger: oldest,
    historyGap: gap,
    archive,
    mismatches,
    syncedAt: new Date().toISOString(),
  }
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

/**
 * Browser-side read model. Contract events tell us which invoices and plans
 * exist: first from the committed event archive (public/archive, the history
 * RPC no longer keeps), then from getEvents for everything newer. Their current
 * state is always read from contract storage, never from the archive. A small
 * local cache keeps the last good copy with its timestamp so the UI can stay
 * readable (write-locked) when RPC is down (spec §8.2).
 */
import type { rpc, xdr } from '@stellar/stellar-sdk'
import {
  ArchiveError,
  cursorLedger,
  decode,
  fetchJson,
  historyGap,
  mergeEvents,
  parseArchive,
  plainValue,
  readAllEvents,
  dataKey,
  keyId,
  persistentKey,
  readEntries,
  type ArchiveManifest,
  type EntriesResult,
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
  /** Total owed to depositors and the unowed surplus, read with the rest of the state. */
  liability: { liability: bigint; surplus: bigint } | null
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
// ---------------------------------------------------------------- sync progress

/** The ledger the running sync has reached (archive end, then each getEvents page). For the loading message only. */
let progress: number | null = null
const progressListeners = new Set<() => void>()
export const syncLedger = () => progress
export function onSyncLedger(fn: () => void): () => void {
  progressListeners.add(fn)
  return () => progressListeners.delete(fn)
}
function reached(ledger: number) {
  if (ledger === progress) return
  progress = ledger
  progressListeners.forEach((f) => f())
}

export async function syncEvents(): Promise<{ events: EventRow[]; latest: number; oldest: number; gap: boolean; archive: ArchiveStatus }> {
  const loaded = await loadArchive()
  const archive = isLoaded(loaded) ? loaded : null
  const cache = loadCache()
  const start = archive ? archive.manifest.to_ledger : DEPLOYMENT.start_ledger
  reached(cache.cursor ? cursorLedger(cache.cursor) : start)
  const filters: rpc.Api.EventFilter[] = [{ type: 'contract', contractIds: [CHAIN.contractId] }]
  const page = async (req: { startLedger: number } | { cursor: string }) => {
    const r = await readRpc(CHAIN, (s) => s.getEvents({ filters, limit: 200, ...req }))
    reached(r.cursor ? Math.min(cursorLedger(r.cursor), r.latestLedger) : r.latestLedger)
    return r
  }
  // getEvents itself reports the RPC window, so no getHealth on the usual path.
  let read: Awaited<ReturnType<typeof readAllEvents<rpc.Api.EventResponse>>>
  try {
    read = await readAllEvents(page, cache.cursor ? { cursor: cache.cursor } : start, 40)
  } catch {
    // The cursor or the archive end is outside the RPC window: ask where it is.
    const health = await readRpc(CHAIN, (s) => s.getHealth())
    const from = Math.max(start, health.oldestLedger)
    read =
      from > health.latestLedger
        ? { events: [], latestLedger: health.latestLedger, oldestLedger: health.oldestLedger, cursor: '' }
        : await readAllEvents(page, from, 40)
    read.oldestLedger ??= health.oldestLedger
  }
  const oldest = read.oldestLedger ?? DEPLOYMENT.start_ledger
  const gap = historyGap(DEPLOYMENT.start_ledger, oldest, archive?.manifest ?? null)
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
  return { events, latest: read.latestLedger, oldest, gap, archive: status }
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

// ---------------------------------------------------------------- storage reads
//
// Current state comes from contract storage with getLedgerEntries: up to 200
// keys per request, the same structs the view functions return. If that call
// fails, each read falls back to the view function by simulation.

const inflight = new Map<string, Promise<unknown>>()
/** One request for identical reads that overlap in time. */
function once<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = inflight.get(key) as Promise<T> | undefined
  if (hit) return hit
  const p = fn().finally(() => inflight.delete(key))
  inflight.set(key, p)
  return p
}

const C = DEPLOYMENT.flownet_contract_id
const K = {
  invoice: (id: string) => persistentKey(C, dataKey.invoice(id)),
  plan: (h: string) => persistentKey(C, dataKey.plan(h)),
  receipt: (h: string) => persistentKey(C, dataKey.receipt(h)),
  vault: (a: string) => persistentKey(C, dataKey.vault(a)),
  liability: () => persistentKey(C, dataKey.totalLiability()),
  contractBalance: () => persistentKey(DEPLOYMENT.expected_sac_id, dataKey.sacBalance(C)),
}

async function entries(keys: xdr.LedgerKey[]): Promise<EntriesResult> {
  const ids = keys.map(keyId)
  return once(`entries:${ids.sort().join(',')}`, () => readRpc(CHAIN, () => readEntries(CHAIN, keys)))
}

type Native = Record<string, unknown>
const nativeOf = (r: EntriesResult, k: xdr.LedgerKey): Native | null | 'unknown' => {
  const e = r.entries.get(keyId(k))
  if (!e) return null
  if (e.archived) return 'unknown' // past its TTL: never assume the stored value is current
  return decode(e.val) as Native
}

function invoiceFrom(r: EntriesResult, id: string): InvoiceView | 'unknown' | null {
  const n = nativeOf(r, K.invoice(id))
  return n === null || n === 'unknown' ? n : invoiceFromNative(id, n)
}
function planFrom(r: EntriesResult, h: string): PlanView | 'unknown' | null {
  const n = nativeOf(r, K.plan(h))
  return n === null || n === 'unknown' ? n : planFromNative(h, n)
}
function receiptFrom(r: EntriesResult, h: string): ReceiptView | null {
  const n = nativeOf(r, K.receipt(h))
  return n === null || n === 'unknown' ? null : receiptFromNative(n)
}
/** Missing TotalLiability or SAC balance means zero, as in the contract (storage.rs, SAC). */
function liabilityFrom(r: EntriesResult): { liability: bigint; surplus: bigint } | null {
  const l = nativeOf(r, K.liability())
  const b = nativeOf(r, K.contractBalance())
  if (l === 'unknown' || b === 'unknown') return null
  const liability = l === null ? 0n : BigInt(l as unknown as bigint)
  const balance = b === null ? 0n : BigInt((b as { amount: bigint }).amount)
  return { liability, surplus: balance - liability }
}

export interface StateRead {
  invoices: Map<string, InvoiceView | 'unknown' | null>
  plans: Map<string, PlanView | 'unknown' | null>
  receipts: Map<string, ReceiptView>
  liability: { liability: bigint; surplus: bigint } | null
}

/** Every invoice, plan and receipt plus the contract totals, in one batched read (fallback: one simulation each). */
export async function readState(invoiceIds: string[], planHashes: string[]): Promise<StateRead> {
  try {
    const r = await entries([...invoiceIds.map(K.invoice), ...planHashes.map(K.plan), ...planHashes.map(K.receipt), K.liability(), K.contractBalance()])
    const receipts = new Map<string, ReceiptView>()
    for (const h of planHashes) {
      const rc = receiptFrom(r, h)
      if (rc) receipts.set(h, rc)
    }
    return {
      invoices: new Map(invoiceIds.map((id) => [id, invoiceFrom(r, id)])),
      plans: new Map(planHashes.map((h) => [h, planFrom(r, h)])),
      receipts,
      liability: liabilityFrom(r),
    }
  } catch {
    const [invs, plans] = await Promise.all([pool(invoiceIds, 6, simInvoice), pool(planHashes, 6, simPlan)])
    const settled = planHashes.filter((_, i) => {
      const p = plans[i]
      return p && p !== 'unknown' && p.status === 'Settled'
    })
    const rs = await pool(settled, 6, simReceipt)
    const receipts = new Map<string, ReceiptView>()
    settled.forEach((h, i) => rs[i] && receipts.set(h, rs[i]!))
    return {
      invoices: new Map(invoiceIds.map((id, i) => [id, invs[i]])),
      plans: new Map(planHashes.map((h, i) => [h, plans[i]])),
      receipts,
      liability: await simLiability().catch(() => null),
    }
  }
}

async function simInvoice(id: string): Promise<InvoiceView | 'unknown' | null> {
  try {
    const n = await view('get_invoice', [sc.bytes32(id)])
    return n == null ? null : invoiceFromNative(id, n as Record<string, unknown>)
  } catch (e) {
    if (e instanceof SimulationFailed) return 'unknown' // archived or unreadable: never assume zero
    throw e
  }
}

async function simPlan(hash: string): Promise<PlanView | 'unknown' | null> {
  try {
    const n = await view('get_plan', [sc.bytes32(hash)])
    return n == null ? null : planFromNative(hash, n as Record<string, unknown>)
  } catch (e) {
    if (e instanceof SimulationFailed) return 'unknown'
    throw e
  }
}

async function simReceipt(hash: string): Promise<ReceiptView | null> {
  const n = await view('get_receipt', [sc.bytes32(hash)])
  return n == null ? null : receiptFromNative(n as Record<string, unknown>)
}

async function simLiability(): Promise<{ liability: bigint; surplus: bigint }> {
  const [l, s] = await Promise.all([view('get_liability', []), view('get_surplus', [])])
  return { liability: BigInt(l as bigint), surplus: BigInt(s as bigint) }
}

export async function getInvoice(id: string): Promise<InvoiceView | 'unknown' | null> {
  try {
    return invoiceFrom(await entries([K.invoice(id)]), id)
  } catch {
    return simInvoice(id)
  }
}

export async function getPlan(hash: string): Promise<PlanView | 'unknown' | null> {
  try {
    return planFrom(await entries([K.plan(hash)]), hash)
  } catch {
    return simPlan(hash)
  }
}

export async function getReceipt(hash: string): Promise<ReceiptView | null> {
  try {
    return receiptFrom(await entries([K.receipt(hash)]), hash)
  } catch {
    return simReceipt(hash)
  }
}

export async function getVault(owner: string): Promise<VaultView> {
  try {
    const n = nativeOf(await entries([K.vault(owner)]), K.vault(owner))
    if (n === 'unknown') throw new Error('vault entry is archived')
    return n === null ? { available: 0n, locked: 0n } : vaultFromNative(n) // no entry = empty vault, as in storage.rs
  } catch {
    return vaultFromNative((await view('get_vault', [sc.address(owner)])) as Record<string, unknown>)
  }
}

export async function getLiability(): Promise<{ liability: bigint; surplus: bigint }> {
  try {
    const r = liabilityFrom(await entries([K.liability(), K.contractBalance()]))
    if (r) return r
  } catch {
    /* fall back below */
  }
  return simLiability()
}

export async function tokenBalance(owner: string): Promise<bigint | null> {
  try {
    return BigInt((await view('balance', [sc.address(owner)], SAC)) as bigint)
  } catch {
    return null
  }
}

const idsOf = (events: readonly EventRow[]) => ({
  invoices: [...new Set(events.filter((e) => e.type === 'inv_created').map((e) => e.key))],
  plans: [...new Set(events.filter((e) => e.type === 'proposed').map((e) => e.key))],
})

export async function snapshot(): Promise<Snapshot> {
  // Storage reads for everything already known (archive and local cache) start
  // at once, side by side with getEvents; only ids that appear in new events
  // need a second read.
  const loaded = await loadArchive()
  const known = idsOf(mergeEvents(isLoaded(loaded) ? loaded.events : [], loadCache().events))
  const first = readState(known.invoices, known.plans)
  const [{ events, latest, oldest, gap, archive }, firstState] = await Promise.all([syncEvents(), first])
  const all = idsOf(events)
  const knownInv = new Set(known.invoices)
  const knownPlans = new Set(known.plans)
  const newInv = all.invoices.filter((id) => !knownInv.has(id))
  const newPlans = all.plans.filter((h) => !knownPlans.has(h))
  const extra = newInv.length || newPlans.length ? await readState(newInv, newPlans) : null
  const state: StateRead = {
    invoices: new Map([...firstState.invoices, ...(extra?.invoices ?? [])]),
    plans: new Map([...firstState.plans, ...(extra?.plans ?? [])]),
    receipts: new Map([...firstState.receipts, ...(extra?.receipts ?? [])]),
    liability: extra?.liability ?? firstState.liability,
  }
  const invoices = new Map<string, InvoiceView | 'unknown'>()
  state.invoices.forEach((v, id) => v && invoices.set(id, v))
  const planMap = new Map<string, PlanView | 'unknown'>()
  state.plans.forEach((v, h) => v && planMap.set(h, v))
  const receipts = state.receipts
  const readInvoices = state.invoices
  const readPlans = state.plans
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
    liability: state.liability,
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

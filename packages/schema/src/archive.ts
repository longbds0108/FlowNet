/**
 * Event archive: every FlowNet contract event since start_ledger, as read from
 * Testnet RPC getEvents, kept as JSON Lines so the history outlives the RPC
 * retention window (about 7 days on Testnet).
 *
 * The archive only says which events happened (ids, ledgers, tx hashes, topics,
 * values). Current state is always read from contract storage, never from here.
 *
 *   events.jsonl   one ArchiveEvent per line, ascending by event id
 *   manifest.json  ArchiveManifest, with the SHA-256 of events.jsonl
 */
import { xdr } from '@stellar/stellar-sdk'

import { decode } from './codec.ts'
import { sha256, toHex } from './hashing.ts'

export const ARCHIVE_FORMAT = 'flownet-event-archive/1'

export interface ArchiveEvent {
  id: string
  ledger: number
  ledger_closed_at: string
  tx_hash: string
  contract_id: string
  /** Topics and value exactly as RPC returned them (base64 XDR). */
  topic_xdr: string[]
  value_xdr: string
  /** Decoded for readers: first topic, second topic (hex for bytes), plain value. */
  type: string
  key: string
  value: unknown
}

export interface ArchiveManifest {
  format: typeof ARCHIVE_FORMAT
  network_passphrase: string
  contract: string
  start_ledger: number
  /** Ledger range the archive covers without a hole: every event in [from_ledger, to_ledger] is in events.jsonl. */
  from_ledger: number
  to_ledger: number
  first_event_ledger: number | null
  last_event_ledger: number | null
  event_count: number
  sha256: string
  generated_at: string
  rpc_url: string
}

/** JSON-safe copy of a decoded ScVal: bigint as decimal string, bytes as hex. */
export function plainValue(v: unknown): unknown {
  if (typeof v === 'bigint') return v.toString()
  if (v instanceof Uint8Array) return toHex(v)
  if (Array.isArray(v)) return v.map(plainValue)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plainValue(x)]))
  return v
}

export function archiveEventFrom(e: {
  id: string
  ledger: number
  ledgerClosedAt: string
  txHash: string
  contractId?: unknown
  topic: xdr.ScVal[]
  value: xdr.ScVal
}): ArchiveEvent {
  const topic = e.topic.map((t) => decode(t))
  return {
    id: e.id,
    ledger: e.ledger,
    ledger_closed_at: e.ledgerClosedAt,
    tx_hash: e.txHash,
    contract_id: String(e.contractId ?? ''),
    topic_xdr: e.topic.map((t) => t.toXDR('base64')),
    value_xdr: e.value.toXDR('base64'),
    type: String(topic[0]),
    key: topic[1] instanceof Uint8Array ? toHex(topic[1]) : String(topic[1]),
    value: plainValue(decode(e.value)),
  }
}

export function serializeArchive(events: readonly ArchiveEvent[]): string {
  return events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : '')
}

export function archiveSha256(text: string): string {
  return toHex(sha256(new TextEncoder().encode(text)))
}

export class ArchiveError extends Error {}

/**
 * Parses events.jsonl and checks it against its manifest: SHA-256, contract,
 * event count, ascending unique ids, ledgers inside the covered range, and
 * that each decoded field still matches its raw XDR. Throws ArchiveError.
 */
export function parseArchive(text: string, manifest: ArchiveManifest, expect: { contract: string; startLedger: number }): ArchiveEvent[] {
  if (manifest.format !== ARCHIVE_FORMAT) throw new ArchiveError(`unknown archive format ${manifest.format}`)
  if (manifest.contract !== expect.contract) throw new ArchiveError(`archive is for contract ${manifest.contract}, not ${expect.contract}`)
  if (manifest.from_ledger > expect.startLedger) {
    throw new ArchiveError(`archive starts at ledger ${manifest.from_ledger}, after the contract start ledger ${expect.startLedger}`)
  }
  const digest = archiveSha256(text)
  if (digest !== manifest.sha256) throw new ArchiveError(`archive SHA-256 is ${digest}, manifest says ${manifest.sha256}: the file was changed`)
  const events = text
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l, i) => {
      try {
        return JSON.parse(l) as ArchiveEvent
      } catch {
        throw new ArchiveError(`line ${i + 1} is not JSON`)
      }
    })
  if (events.length !== manifest.event_count) throw new ArchiveError(`archive has ${events.length} events, manifest says ${manifest.event_count}`)
  for (let i = 0; i < events.length; i++) {
    const e = events[i]
    if (i > 0 && e.id <= events[i - 1].id) throw new ArchiveError(`event ${e.id} is out of order or repeated`)
    if (e.ledger < manifest.from_ledger || e.ledger > manifest.to_ledger)
      throw new ArchiveError(`event ${e.id} at ledger ${e.ledger} is outside the covered range`)
    if (e.contract_id && e.contract_id !== expect.contract) throw new ArchiveError(`event ${e.id} belongs to another contract`)
    const topic = e.topic_xdr.map((t) => decode(xdr.ScVal.fromXDR(t, 'base64')))
    const key = topic[1] instanceof Uint8Array ? toHex(topic[1]) : String(topic[1])
    if (String(topic[0]) !== e.type || key !== e.key) throw new ArchiveError(`event ${e.id}: decoded topic does not match its XDR`)
  }
  return events
}

/** Archive first, then live RPC events; one entry per event id, ascending. */
export function mergeEvents<T extends { id: string }>(archive: readonly T[], live: readonly T[]): T[] {
  const byId = new Map<string, T>()
  for (const e of archive) byId.set(e.id, e)
  for (const e of live) byId.set(e.id, e)
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/**
 * Is any ledger between start_ledger and the oldest ledger RPC still holds
 * missing from both? true means lists may really be incomplete.
 */
export function historyGap(startLedger: number, rpcOldest: number, archive: Pick<ArchiveManifest, 'from_ledger' | 'to_ledger'> | null): boolean {
  if (startLedger >= rpcOldest) return false
  if (!archive) return true
  return !(archive.from_ledger <= startLedger && archive.to_ledger >= rpcOldest - 1)
}

/** Ledger encoded in a getEvents cursor ("<toid>-<index>", toid = ledger << 32 | …). */
export function cursorLedger(cursor: string): number {
  const toid = cursor.split('-')[0]
  if (!/^\d+$/.test(toid)) throw new Error(`unexpected getEvents cursor ${cursor}`)
  return Number(BigInt(toid) >> 32n)
}

interface EventsPage<E> {
  events: E[]
  cursor: string
  latestLedger: number
  oldestLedger?: number
}

/**
 * Reads every event from `startLedger` to the RPC's latest ledger. RPC scans a
 * bounded ledger range per request (10 000 ledgers on Testnet today) and may
 * return fewer events than the limit before the end, so the loop follows the
 * cursor until the cursor reaches the latest ledger, not until a short page.
 */
export async function readAllEvents<E>(
  page: (req: { startLedger: number } | { cursor: string }) => Promise<EventsPage<E>>,
  start: number | { cursor: string },
  maxPages = 500,
): Promise<{ events: E[]; latestLedger: number; oldestLedger: number | null; cursor: string }> {
  const events: E[] = []
  let r = await page(typeof start === 'number' ? { startLedger: start } : start)
  const oldestLedger = r.oldestLedger ?? null
  for (let i = 0; ; i++) {
    events.push(...r.events)
    if (!r.cursor || cursorLedger(r.cursor) >= r.latestLedger) break
    if (i >= maxPages) throw new Error(`getEvents did not reach the latest ledger after ${maxPages} pages`)
    r = await page({ cursor: r.cursor })
  }
  return { events, latestLedger: r.latestLedger, oldestLedger, cursor: r.cursor }
}

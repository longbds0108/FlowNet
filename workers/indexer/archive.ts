/**
 * Event archive writer (npm run archive:update).
 *
 * Reads every FlowNet contract event from Testnet RPC getEvents and writes
 * apps/web/public/archive/events.jsonl plus manifest.json. Append only: an
 * existing archive is checked (SHA-256, order, XDR) and new events are added
 * after it; nothing already archived is rewritten.
 *
 * Refuses to write a partial history:
 *  - first run: RPC must still hold start_ledger;
 *  - later runs: RPC must still hold the ledger after the archive's to_ledger.
 *
 *   node workers/indexer/archive.ts [--check]   (--check: verify only, no network)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { rpc } from '@stellar/stellar-sdk'
import {
  ARCHIVE_FORMAT,
  archiveEventFrom,
  archiveSha256,
  mergeEvents,
  parseArchive,
  readAllEvents,
  serializeArchive,
  server,
  type ArchiveEvent,
  type ArchiveManifest,
} from '@flownet/schema'

import { chainConfig, loadDeployment, ROOT } from '../../scripts/lib/env.ts'

const d = loadDeployment()
const cfg = chainConfig(d)
const DIR = path.join(ROOT, 'apps/web/public/archive')
const EVENTS = path.join(DIR, 'events.jsonl')
const MANIFEST = path.join(DIR, 'manifest.json')
const PAGE = 100
const expect = { contract: d.flownet_contract_id, startLedger: d.start_ledger }

function loadExisting(): { events: ArchiveEvent[]; manifest: ArchiveManifest } | null {
  if (!existsSync(MANIFEST)) return null
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as ArchiveManifest
  const events = parseArchive(readFileSync(EVENTS, 'utf8'), manifest, expect)
  return { events, manifest }
}

const existing = loadExisting()
if (process.argv.includes('--check')) {
  if (!existing) throw new Error('no archive to check')
  console.log(`archive ok: ${existing.events.length} events, ledgers ${existing.manifest.from_ledger}–${existing.manifest.to_ledger}`)
  process.exit(0)
}

const s = server(cfg)
const health = await s.getHealth()
const from = existing ? existing.manifest.to_ledger : d.start_ledger
if (from < health.oldestLedger) {
  throw new Error(
    existing
      ? `RPC now starts at ledger ${health.oldestLedger}, but the archive ends at ${existing.manifest.to_ledger}: events in between are lost to this RPC. Not writing a partial archive.`
      : `RPC now starts at ledger ${health.oldestLedger}, after start_ledger ${d.start_ledger}: the full history is no longer readable here. Not writing a partial archive.`,
  )
}

const filters: rpc.Api.EventFilter[] = [{ type: 'contract', contractIds: [cfg.contractId] }]
const read = await readAllEvents((req) => s.getEvents({ filters, limit: PAGE, ...req }), from)
const fresh: ArchiveEvent[] = read.events.map((e) => archiveEventFrom(e))
const latest = read.latestLedger

const before = existing?.events ?? []
const events = mergeEvents(before, fresh)
// Append only: every archived event must still be there, unchanged.
const kept = new Map(events.map((e) => [e.id, e]))
for (const e of before) {
  if (JSON.stringify(kept.get(e.id)) !== JSON.stringify(e)) throw new Error(`event ${e.id} differs from the archived copy; refusing to rewrite history`)
}
if (events.slice(0, before.length).some((e, i) => e.id !== before[i].id)) {
  throw new Error('RPC returned an event older than the archive end that the archive does not hold; refusing to insert into history')
}

const text = serializeArchive(events)
const manifest: ArchiveManifest = {
  format: ARCHIVE_FORMAT,
  network_passphrase: d.network_passphrase,
  contract: d.flownet_contract_id,
  start_ledger: d.start_ledger,
  from_ledger: existing?.manifest.from_ledger ?? d.start_ledger,
  to_ledger: latest,
  first_event_ledger: events[0]?.ledger ?? null,
  last_event_ledger: events.at(-1)?.ledger ?? null,
  event_count: events.length,
  sha256: archiveSha256(text),
  generated_at: new Date().toISOString(),
  rpc_url: d.rpc_url,
}
parseArchive(text, manifest, expect) // the file we are about to write must pass the same check readers run
mkdirSync(DIR, { recursive: true })
writeFileSync(EVENTS, text)
writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n')
console.log(`archive: ${before.length} → ${events.length} events (+${events.length - before.length}), ledgers ${manifest.from_ledger}–${manifest.to_ledger}`)

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  ArchiveError,
  archiveSha256,
  cursorLedger,
  historyGap,
  mergeEvents,
  parseArchive,
  readAllEvents,
  serializeArchive,
  type ArchiveEvent,
  type ArchiveManifest,
} from './archive.ts'

const root = new URL('../../../', import.meta.url)
const config = JSON.parse(readFileSync(new URL('config/testnet.json', root), 'utf8')) as { flownet_contract_id: string; start_ledger: number }
const expect = { contract: config.flownet_contract_id, startLedger: config.start_ledger }
const text = readFileSync(new URL('apps/web/public/archive/events.jsonl', root), 'utf8')
const manifest = JSON.parse(readFileSync(new URL('apps/web/public/archive/manifest.json', root), 'utf8')) as ArchiveManifest

test('the committed archive matches its manifest and starts at or before start_ledger', () => {
  const events = parseArchive(text, manifest, expect)
  assert.equal(events.length, manifest.event_count)
  assert.ok(manifest.from_ledger <= config.start_ledger)
  assert.ok(
    events.some((e) => e.type === 'settled'),
    'the canonical settlement is archived',
  )
})

test('an edited archive fails the SHA-256 check', () => {
  const tampered = text.replace('"inv_created"', '"inv_createX"')
  assert.notEqual(tampered, text)
  assert.throws(
    () => parseArchive(tampered, manifest, expect),
    (e: Error) => e instanceof ArchiveError && /SHA-256/.test(e.message),
  )
})

test('a decoded field that no longer matches its XDR is refused even with a fixed-up hash', () => {
  const lines = text
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as ArchiveEvent)
  lines[0] = { ...lines[0], key: 'ff'.repeat(32) }
  const t = serializeArchive(lines)
  assert.throws(() => parseArchive(t, { ...manifest, sha256: archiveSha256(t) }, expect), /does not match its XDR/)
})

test('an archive for another contract or starting after start_ledger is refused', () => {
  assert.throws(() => parseArchive(text, manifest, { ...expect, contract: 'CXXX' }), /another|not/)
  assert.throws(() => parseArchive(text, { ...manifest, from_ledger: config.start_ledger + 1 }, expect), /after the contract start ledger/)
})

test('merge keeps one copy per event id, ascending', () => {
  const a = [{ id: '1' }, { id: '3' }]
  const b = [{ id: '3' }, { id: '2' }, { id: '4' }]
  assert.deepEqual(
    mergeEvents(a, b).map((e) => e.id),
    ['1', '2', '3', '4'],
  )
})

test('history gap: only when neither RPC nor the archive covers the ledgers', () => {
  const start = 100
  assert.equal(historyGap(start, 90, null), false, 'RPC still holds start_ledger')
  assert.equal(historyGap(start, 500, null), true, 'RPC lost history and there is no archive')
  assert.equal(historyGap(start, 500, { from_ledger: 100, to_ledger: 499 }), false, 'archive covers the hole')
  assert.equal(historyGap(start, 500, { from_ledger: 100, to_ledger: 400 }), true, 'archive ends before RPC starts')
})

test('RPC with oldestLedger past start_ledger: archive + live events still give the full list', () => {
  const archived = parseArchive(text, manifest, expect)
  const rpcOldest = manifest.to_ledger - 10 // RPC has dropped everything older
  const live = archived.filter((e) => e.ledger >= rpcOldest) // what such an RPC could still return
  const merged = mergeEvents(archived, live)
  assert.equal(merged.length, archived.length)
  assert.equal(historyGap(config.start_ledger, rpcOldest, manifest), false)
  assert.equal(new Set(merged.filter((e) => e.type === 'inv_created').map((e) => e.key)).size, archived.filter((e) => e.type === 'inv_created').length)
})

test('readAllEvents follows the cursor past short pages until the latest ledger', async () => {
  const cur = (ledger: number) => `${(BigInt(ledger) << 32n) | 0xffffffffn}-4294967295`
  assert.equal(cursorLedger(cur(6275093)), 6275093)
  const pages = [
    { events: ['a'], cursor: cur(1100), latestLedger: 3500 },
    { events: [], cursor: cur(2100), latestLedger: 3500 },
    { events: ['b', 'c'], cursor: cur(3500), latestLedger: 3500 },
  ]
  const asked: unknown[] = []
  const r = await readAllEvents(async (req) => (asked.push(req), pages[asked.length - 1]), 100)
  assert.deepEqual(r.events, ['a', 'b', 'c'])
  assert.equal(asked.length, 3)
})

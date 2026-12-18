/**
 * FlowNet event indexer (spec §9, T21).
 *
 * Reads contract events with getEvents, resuming from a saved cursor. Events are
 * keyed by their RPC event id, so re-reading any page (or restarting from an
 * older checkpoint) never creates duplicates. After each run it rebuilds every
 * vault total from events alone and compares it with the contract:
 *
 *   per owner:  Σ deposited − Σ withdrawn − Σ paid in settled plans  ==  get_vault.available + locked
 *   contract:   Σ deposited − Σ withdrawn − Σ receipts.total_paid     ==  get_liability
 *
 *   node workers/indexer/index.ts [--reset] [--from-checkpoint FILE] [--page-size N] [--max-pages N] [--json]
 *
 * State lives in workers/indexer/state/ (ignored by git); it holds public
 * chain data only.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { rpc } from '@stellar/stellar-sdk'
import { cursorLedger, decode, planFromNative, read, sc, server, toHex, toJson } from '@flownet/schema'

import { chainConfig, loadDeployment, ROOT } from '../../scripts/lib/env.ts'

interface Row {
  id: string
  ledger: number
  tx_hash: string
  type: string
  key: string
  data: Record<string, unknown>
}

interface State {
  contract: string
  cursor: string | null
  pages: number
  events: Record<string, Row>
}

const args = process.argv.slice(2)
const d = loadDeployment()
const cfg = chainConfig(d)
const reader = (JSON.parse(readFileSync(path.join(ROOT, 'config/testnet.json'), 'utf8')) as { reader_account: string }).reader_account
const STATE_DIR = path.join(ROOT, 'workers/indexer/state')
const STATE = path.join(STATE_DIR, `${d.deployment_epoch}.json`)
mkdirSync(STATE_DIR, { recursive: true })

const num = (flag: string, dflt: number) => (args.includes(flag) ? Number(args[args.indexOf(flag) + 1]) : dflt)
const PAGE = num('--page-size', 100)
const MAX_PAGES = num('--max-pages', 200)
const fromIdx = args.indexOf('--from-checkpoint')
if (fromIdx >= 0) copyFileSync(path.resolve(args[fromIdx + 1]), STATE)

function load(): State {
  if (!args.includes('--reset') && existsSync(STATE)) {
    const s = JSON.parse(readFileSync(STATE, 'utf8')) as State
    if (s.contract === cfg.contractId) return s
  }
  return { contract: cfg.contractId, cursor: null, pages: 0, events: {} }
}

const plain = (v: unknown): unknown =>
  typeof v === 'bigint'
    ? v.toString()
    : v instanceof Uint8Array
      ? toHex(v)
      : Array.isArray(v)
        ? v.map(plain)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
          : v

async function sync(state: State) {
  const s = server(cfg)
  const health = await s.getHealth()
  if (d.start_ledger < health.oldestLedger && state.cursor === null) {
    throw new Error(`deployment start ledger ${d.start_ledger} is older than RPC retention (${health.oldestLedger}); full rebuild needs an archive source`)
  }
  const before = Object.keys(state.events).length
  let seen = 0
  const filters: rpc.Api.EventFilter[] = [{ type: 'contract', contractIds: [cfg.contractId] }]
  for (let page = 0; page < MAX_PAGES; page++) {
    const r = state.cursor
      ? await s.getEvents({ filters, cursor: state.cursor, limit: PAGE })
      : await s.getEvents({ filters, startLedger: d.start_ledger, limit: PAGE })
    for (const e of r.events) {
      seen++
      const topic = e.topic.map((t) => decode(t))
      state.events[e.id] = {
        id: e.id,
        ledger: e.ledger,
        tx_hash: e.txHash,
        type: String(topic[0]),
        key: topic[1] instanceof Uint8Array ? toHex(topic[1]) : String(topic[1]),
        data: plain(decode(e.value)) as Record<string, unknown>,
      }
    }
    state.cursor = r.cursor ?? state.cursor
    state.pages++
    writeFileSync(STATE, JSON.stringify(state)) // checkpoint after every page
    // RPC scans a bounded ledger range per request: a short page is not the end.
    if (!r.cursor || cursorLedger(r.cursor) >= r.latestLedger) break
  }
  return { before, seen, after: Object.keys(state.events).length, latest: health.latestLedger }
}

async function reconcile(state: State) {
  const rows = Object.values(state.events).sort((a, b) => (a.id < b.id ? -1 : 1))
  const owners = new Map<string, bigint>()
  const add = (o: string, v: bigint) => owners.set(o, (owners.get(o) ?? 0n) + v)
  let total = 0n
  for (const r of rows) {
    if (r.type === 'deposited') {
      add(r.key, BigInt(r.data.amount as string))
      total += BigInt(r.data.amount as string)
    } else if (r.type === 'withdrawn') {
      add(r.key, -BigInt(r.data.amount as string))
      total -= BigInt(r.data.amount as string)
    } else if (r.type === 'settled') {
      total -= BigInt(r.data.total_paid as string)
      const plan = planFromNative(r.key, decode(await read(cfg, reader, 'get_plan', [sc.bytes32(r.key)])) as Record<string, unknown>)
      plan.members.forEach((m, i) => plan.nets[i] > 0n && add(m, -plan.nets[i]))
    }
  }
  const checks: { what: string; indexed: string; rpc: string; ok: boolean }[] = []
  for (const [owner, indexed] of owners) {
    const v = decode(await read(cfg, reader, 'get_vault', [sc.address(owner)])) as { available: bigint; locked: bigint }
    const onchain = BigInt(v.available) + BigInt(v.locked)
    checks.push({ what: `vault ${owner}`, indexed: indexed.toString(), rpc: onchain.toString(), ok: indexed === onchain })
  }
  const liability = BigInt(decode(await read(cfg, reader, 'get_liability', [])) as bigint)
  checks.push({ what: 'total liability', indexed: total.toString(), rpc: liability.toString(), ok: total === liability })
  const ids = rows.map((r) => r.id)
  return {
    checks,
    duplicates: ids.length - new Set(ids).size,
    byType: rows.reduce<Record<string, number>>((m, r) => ((m[r.type] = (m[r.type] ?? 0) + 1), m), {}),
  }
}

const state = load()
const s = await sync(state)
const r = await reconcile(state)
const report = {
  contract: cfg.contractId,
  checkpoint: path.relative(ROOT, STATE),
  events_before: s.before,
  events_read_this_run: s.seen,
  events_after: s.after,
  new_events: s.after - s.before,
  duplicates: r.duplicates,
  latest_ledger: s.latest,
  by_type: r.byType,
  balances: r.checks,
  ok: r.duplicates === 0 && r.checks.every((c) => c.ok),
}
if (args.includes('--json')) console.log(toJson(report))
else {
  console.log(`events: ${s.before} before, ${s.seen} read, ${s.after} after (${s.after - s.before} new), duplicates ${r.duplicates}`)
  for (const c of r.checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.what.padEnd(66)} indexed ${c.indexed} rpc ${c.rpc}`)
  console.log(report.ok ? 'OK' : 'MISMATCH')
}
process.exit(report.ok ? 0 : 1)

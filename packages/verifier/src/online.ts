/** RPC checks: the bundle's claims against what the network itself returns. */
import { rpc } from '@stellar/stellar-sdk'
import { decode, networkId, planFromNative, read, receiptFromNative, sc, toHex, type ArchiveEvent, type ChainConfig } from '@flownet/schema'

import type { Bundle, Check, Status } from './checks.ts'

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

export interface OnlineResult {
  checks: Check[]
  archived: boolean
  /** Every transaction RPC no longer holds was found in the event archive. */
  archiveCovered: boolean
}

/** archive: events from a checked event archive (parseArchive), for history older than the RPC window. */
export async function checkOnline(b: Bundle, rpcUrl: string, archive?: readonly ArchiveEvent[]): Promise<OnlineResult> {
  const checks: Check[] = []
  const add = (id: string, status: Status, detail: string) => checks.push({ id, status, detail, source: 'rpc' })
  const m = b.files.get('manifest.json') as Json
  const plan = b.files.get('plan.json') as Json | undefined
  const after = b.files.get('after.json') as Json | undefined
  const txFile = b.files.get('tx.json') as Json | undefined
  const server = new rpc.Server(rpcUrl)
  let archived = false
  let archiveCovered = false

  const net = await server.getNetwork()
  // network_id = SHA-256(passphrase) is the identifier every hash commits to (spec §5.2)
  const rpcNetwork = networkId(net.passphrase)
  add(
    'rpc.network',
    rpcNetwork === m.network_id ? 'PASS' : 'FAIL',
    `RPC network_id ${rpcNetwork.slice(0, 12)}… ("${net.passphrase}", protocol ${net.protocolVersion}) ${rpcNetwork === m.network_id ? 'matches' : 'differs from'} manifest`,
  )
  const health = await server.getHealth()

  // every listed transaction must exist and have succeeded
  const hashes: string[] = m.tx_hashes ?? []
  const missing: string[] = []
  const failed: string[] = []
  for (const h of hashes) {
    const r = await server.getTransaction(h)
    if (r.status === rpc.Api.GetTransactionStatus.NOT_FOUND) missing.push(h)
    else if (r.status !== rpc.Api.GetTransactionStatus.SUCCESS) failed.push(h)
  }
  if (missing.length) {
    const range: number[] | null = m.ledger_range
    archived = !!range && range[0] < health.oldestLedger
    add(
      'rpc.transactions',
      archived ? 'UNCHECKED' : 'FAIL',
      archived
        ? `ARCHIVE_ONLY: ${missing.length} tx older than the RPC window (oldest ledger ${health.oldestLedger})`
        : `not found on this network: ${missing.join(', ')}`,
    )
    if (archived && archive) {
      const inArchive = new Set(archive.map((e) => e.tx_hash))
      const absent = missing.filter((h) => !inArchive.has(h))
      archiveCovered = absent.length === 0
      add(
        'archive.transactions',
        archiveCovered ? 'PASS' : 'MISSING',
        archiveCovered
          ? `${missing.length} tx no longer on RPC, each found in the event archive`
          : `${absent.length} tx neither on RPC nor in the event archive: ${absent.map((h) => h.slice(0, 12) + '…').join(', ')}`,
      )
    }
  } else {
    add(
      'rpc.transactions',
      failed.length ? 'FAIL' : 'PASS',
      failed.length ? `not SUCCESS: ${failed.join(', ')}` : `${hashes.length} transactions found with status SUCCESS`,
    )
  }

  const reader: string | undefined = plan?.proposer
  if (!reader) {
    add('rpc.state', 'UNCHECKED', 'no account to simulate reads with')
    return { checks, archived, archiveCovered }
  }
  const cfg: ChainConfig = { rpcUrl, networkPassphrase: m.network_passphrase, contractId: m.contract_id }

  const conf = decode(await read(cfg, reader, 'get_config', [])) as Json
  const nid = toHex(conf.network_id as Uint8Array)
  const cfgOk = conf.token === m.token && nid === m.network_id
  add('rpc.contract', cfgOk ? 'PASS' : 'FAIL', `contract ${m.contract_id} token ${conf.token}, network ${nid.slice(0, 12)}…`)

  const pn = decode(await read(cfg, reader, 'get_plan', [sc.bytes32(m.plan_hash)]))
  if (pn == null) add('rpc.plan', 'FAIL', 'plan not found on chain (or archived)')
  else {
    const p = planFromNative(m.plan_hash, pn as Json)
    const want = after?.plan_status ?? plan?.status
    add('rpc.plan', p.status === want ? 'PASS' : 'FAIL', `chain status ${p.status}, bundle ${want}`)
  }

  if (after?.receipt) {
    const rn = decode(await read(cfg, reader, 'get_receipt', [sc.bytes32(m.plan_hash)]))
    if (rn == null) add('rpc.receipt', 'FAIL', 'receipt not on chain')
    else {
      const r = receiptFromNative(rn as Json)
      add('rpc.receipt', r.digest === after.receipt.digest ? 'PASS' : 'FAIL', `chain receipt digest ${r.digest.slice(0, 16)}…, ledger ${r.ledger}`)
    }

    // SAC transfers emitted in the settle transaction
    const settle = (txFile?.transactions ?? []).find((t: Json) => String(t.label).startsWith('settle'))
    if (settle && archive) {
      const ev = archive.find((e) => e.type === 'settled' && e.key === m.plan_hash)
      add(
        'archive.settled',
        !ev ? 'MISSING' : ev.tx_hash === settle.hash ? 'PASS' : 'FAIL',
        !ev
          ? 'no settled event for this plan in the event archive'
          : `archived settled event at ledger ${ev.ledger}, tx ${ev.tx_hash.slice(0, 12)}… ${ev.tx_hash === settle.hash ? 'matches' : 'differs from'} the bundle`,
      )
    }
    if (settle && m.token && settle.ledger < health.oldestLedger) {
      add('rpc.payouts', 'UNCHECKED', `settle ledger ${settle.ledger} is older than the RPC window; token transfer events are not in the FlowNet archive`)
    } else if (settle && m.token) {
      const ev = await server.getEvents({ startLedger: settle.ledger, filters: [{ type: 'contract', contractIds: [m.token] }], limit: 100 })
      const transfers = ev.events
        .filter((e) => e.txHash === settle.hash)
        .map((e) => ({ topic: e.topic.map((t) => decode(t)), value: decode(e.value) }))
        .filter((e) => e.topic[0] === 'transfer')
      const credits = new Map<string, bigint>()
      for (const t of transfers) {
        if (t.topic[1] !== m.contract_id) continue
        const amt = typeof t.value === 'bigint' ? t.value : BigInt((t.value as Json).amount)
        credits.set(String(t.topic[2]), (credits.get(String(t.topic[2])) ?? 0n) + amt)
      }
      const total = [...credits.values()].reduce((s, v) => s + v, 0n)
      const totalPaid = BigInt(after.receipt.totalPaid)
      const lines = [...credits].map(([to, v]) => `${to.slice(0, 6)}… +${v}`).join(', ')
      add(
        'rpc.payouts',
        total === totalPaid ? 'PASS' : 'FAIL',
        totalPaid === 0n
          ? transfers.length
            ? `expected no transfer, saw ${transfers.length}`
            : 'zero-funding plan: no SAC transfer in the settle transaction'
          : `SAC transfers in settle tx: ${lines} (total ${total} = receipt ${totalPaid})`,
      )
    }
  }
  return { checks, archived, archiveCovered }
}

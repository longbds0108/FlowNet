/**
 * Offline stand-in for Stellar Testnet RPC and Horizon, used by the Playwright
 * suite. Answers come from the evidence bundles committed in this repo, so the
 * suite runs without network access. Anything not mocked returns a JSON-RPC
 * error, which the app must show as "not reachable", never as zero or as a pass.
 *
 * Set E2E_LIVE=1 to skip the mock and run the same tests against real Testnet.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Address, Keypair, Operation, StrKey, Transaction, TransactionBuilder, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk'
import type { Page, Route } from '@playwright/test'

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const read = (rel: string) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'))

export const DEPLOYMENT = read('config/testnet.json') as {
  rpc_url: string
  horizon_url: string
  network_passphrase: string
  flownet_contract_id: string
}

/** Reader account from config; used only as the source of read-only simulations. */
const DEPLOYMENT_READER: string = read('config/testnet.json').reader_account

export const LATEST_LEDGER = 6265300
const OLDEST_LEDGER = 6200000
/** Set per page by mockTestnet. */
let oldest = OLDEST_LEDGER
let forget = false

/** Canonical Testnet settlement, as recorded in the evidence bundle. */
export const CANONICAL_PLAN_HASH = 'ef66b6f99b772f35c3ed5bf2400954dd29dfbf66acb984746acd6fafd84d1c27'
export const CANONICAL_SETTLE_TX = 'ae3901920ecfd580601db297e1f18182fdc415872746075b15a19f0095dd586d'

interface BundlePlan {
  plan_hash: string
  proposer: string
  nonce: string
  expires_at: string
  lines: { invoiceId: string; expectedVersion: string; applied: string }[]
  members: { wallet: string; address: string }[]
  nets: string[]
  status: string
}

interface AfterInvoice {
  id: string
  creditor: string
  debtor: string
  face: string
  remaining: string
  dueAt: string
  partialOk: boolean
  version: string
  status: string
}

interface AfterReceipt {
  plan: string
  settledAt: string
  ledger: number
  totalApplied: string
  totalPaid: string
  digest: string
}

interface BundleTx {
  hash: string
  status: string
  ledger: number
  created_at: string
  method: string
  fee_charged?: string
}

const EVIDENCE_DIR = join(ROOT, 'evidence/2026-12-15-p30-L6265094')

/**
 * Every plan, transaction, invoice and receipt found in the committed evidence.
 * Invoice and receipt state comes from each bundle's after.json, which was read
 * from Testnet RPC when the bundle was recorded.
 */
function loadEvidence() {
  const plans = new Map<string, BundlePlan>()
  const txs = new Map<string, BundleTx>()
  const invoices = new Map<string, AfterInvoice>()
  const receipts = new Map<string, AfterReceipt>()
  if (!existsSync(EVIDENCE_DIR)) return { plans, txs, invoices, receipts }
  for (const run of readdirSync(EVIDENCE_DIR)) {
    const dir = join(EVIDENCE_DIR, run)
    const after = join(dir, 'after.json')
    if (existsSync(after)) {
      const a = JSON.parse(readFileSync(after, 'utf8')) as { invoices?: AfterInvoice[]; receipt?: AfterReceipt }
      for (const inv of a.invoices ?? []) invoices.set(inv.id, inv)
      if (a.receipt?.plan) receipts.set(a.receipt.plan, a.receipt)
    }
    const planFile = join(dir, 'plan.json')
    if (existsSync(planFile)) {
      const p = JSON.parse(readFileSync(planFile, 'utf8')) as BundlePlan
      if (p.plan_hash) plans.set(p.plan_hash, p)
    }
    const txFile = join(dir, 'tx.json')
    if (existsSync(txFile)) {
      const t = JSON.parse(readFileSync(txFile, 'utf8')) as { transactions: BundleTx[] }
      for (const tx of t.transactions ?? []) txs.set(tx.hash, tx)
    }
  }
  return { plans, txs, invoices, receipts }
}

const { plans: PLANS, txs: TXS, invoices: INVOICES, receipts: RECEIPTS } = loadEvidence()

/**
 * Invoices and plans named in the committed event archive. Their state on
 * Testnet is real but not in the evidence bundles, so the mock cannot answer
 * it: storage reads serve them as entries past their TTL, which the app treats
 * as unreadable ('unknown'), never as present or absent.
 */
const ARCHIVED_KEYS: Set<string> = (() => {
  const file = join(ROOT, 'apps/web/public/archive/events.jsonl')
  if (!existsSync(file)) return new Set()
  const lines = readFileSync(file, 'utf8').trim().split('\n')
  return new Set(
    lines
      .map((l) => JSON.parse(l) as { type: string; key: string })
      .filter((e) => ['inv_created', 'proposed', 'settled'].includes(e.type))
      .map((e) => `${e.type === 'inv_created' ? 'Invoice' : 'Plan'}:${e.key}`),
  )
})()

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
}

const u64 = (v: string) => nativeToScVal(BigInt(v), { type: 'u64' })
const i128 = (v: string | bigint) => nativeToScVal(BigInt(v), { type: 'i128' })
const sym = (k: string, val: xdr.ScVal) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val })
const map = (entries: [string, xdr.ScVal][]) => xdr.ScVal.scvMap([...entries].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => sym(k, v)))

/** The contract's Plan struct as a contracttype map (keys sorted, as Soroban requires). */
function planScVal(p: BundlePlan): xdr.ScVal {
  const members = p.members.map((m) => m.address)
  // The contract orders members by address; nets follow the same order.
  const order = members.map((_, i) => i).sort((a, b) => (members[a] < members[b] ? -1 : 1))
  const sortedMembers = order.map((i) => members[i])
  const sortedNets = order.map((i) => p.nets[i])
  const status = ['Proposed', 'Approving', 'Ready', 'Settled', 'Cancelled', 'Expired'].indexOf(p.status)
  const lines = p.lines.map((l) =>
    map([
      ['applied', i128(l.applied)],
      ['expected_version', u64(l.expectedVersion)],
      ['invoice_id', xdr.ScVal.scvBytes(Buffer.from(l.invoiceId, 'hex'))],
    ]),
  )
  return map([
    ['approvals', xdr.ScVal.scvU32(0b111)],
    ['created_at', u64(String(Number(p.expires_at) - 1800))],
    ['expires_at', u64(p.expires_at)],
    ['lines', xdr.ScVal.scvVec(lines)],
    ['members', xdr.ScVal.scvVec(sortedMembers.map((a) => new Address(a).toScVal()))],
    ['nets', xdr.ScVal.scvVec(sortedNets.map((n) => i128(n)))],
    ['nonce', xdr.ScVal.scvBytes(Buffer.from(p.nonce, 'hex'))],
    ['proposer', new Address(p.proposer).toScVal()],
    ['reserved', xdr.ScVal.scvVec(sortedNets.map(() => i128('0')))],
    ['status', xdr.ScVal.scvU32(status)],
  ])
}

const INVOICE_STATUS = ['Pending', 'Open', 'Partial', 'Paid', 'Rejected', 'Voided', 'Disputed']

/** The contract's Invoice struct. lock_plan is None (void) when no plan holds the invoice. */
function invoiceScVal(i: AfterInvoice): xdr.ScVal {
  return map([
    ['creditor', new Address(i.creditor).toScVal()],
    ['debtor', new Address(i.debtor).toScVal()],
    ['due_at', u64(i.dueAt)],
    ['face', i128(i.face)],
    ['lock_plan', xdr.ScVal.scvVoid()],
    ['partial_ok', xdr.ScVal.scvBool(i.partialOk)],
    ['remaining', i128(i.remaining)],
    ['status', xdr.ScVal.scvU32(INVOICE_STATUS.indexOf(i.status))],
    ['version', u64(i.version)],
  ])
}

/** The contract's Receipt struct, as recorded in the bundle's after.json. */
function receiptScVal(r: AfterReceipt): xdr.ScVal {
  return map([
    ['digest', xdr.ScVal.scvBytes(Buffer.from(r.digest, 'hex'))],
    ['ledger', xdr.ScVal.scvU32(r.ledger)],
    ['plan', xdr.ScVal.scvBytes(Buffer.from(r.plan, 'hex'))],
    ['settled_at', u64(r.settledAt)],
    ['total_applied', i128(r.totalApplied)],
    ['total_paid', i128(r.totalPaid)],
  ])
}

type Reply = { ok: xdr.ScVal } | { err: number }

/** XDR unions expose arms either as methods or as properties depending on the SDK build. */
function field<T>(obj: unknown, name: string): T {
  const o = obj as Record<string, unknown>
  return (typeof o[name] === 'function' ? (o[name] as () => unknown)() : o[name]) as T
}

/** Contract view functions the app calls with a read-only simulation. */
function contractView(fn: string, args: xdr.ScVal[]): Reply {
  if (fn === 'get_plan') {
    const hash = Buffer.from(scValToNative(args[0]) as Uint8Array).toString('hex')
    const p = PLANS.get(hash)
    if (!p) return { err: 156 }
    // Some bundles record a plan without its nets (e.g. a refused proposal): the
    // mock cannot rebuild its storage, so it answers like an unreadable entry.
    if (!Array.isArray(p.nets) || p.nets.length !== p.members.length) return { err: 0 }
    return { ok: planScVal(p) }
  }
  if (fn === 'get_invoice') {
    const id = Buffer.from(scValToNative(args[0]) as Uint8Array).toString('hex')
    const inv = INVOICES.get(id)
    return inv ? { ok: invoiceScVal(inv) } : { err: 114 }
  }
  if (fn === 'get_config')
    return {
      ok: map([
        ['network_id', xdr.ScVal.scvBytes(Buffer.from(read('config/testnet.json').network_id, 'hex'))],
        ['token', new Address(read('config/testnet.json').expected_sac_id).toScVal()],
      ]),
    }
  if (fn === 'get_vault')
    return {
      ok: map([
        ['available', i128('0')],
        ['locked', i128('0')],
      ]),
    }
  if (fn === 'get_receipt') {
    const hash = Buffer.from(scValToNative(args[0]) as Uint8Array).toString('hex')
    const r = RECEIPTS.get(hash)
    return { ok: r ? receiptScVal(r) : xdr.ScVal.scvVoid() }
  }
  return { err: 0 }
}

/**
 * Contract storage as getLedgerEntries returns it, built from the same
 * evidence as the view answers above. Keys are the contract's DataKey enum.
 * Anything the evidence does not hold is absent (the contract reads an absent
 * vault, liability or balance as zero), except keys named in the archive (see
 * ARCHIVED_KEYS).
 */
function contractDataEntry(keyB64: string): { xdr: string; archived: boolean } | null {
  const key = xdr.LedgerKey.fromXDR(keyB64, 'base64')
  const cd = field<unknown>(key, 'contractData')
  if (!cd) return null
  const contract = Address.fromScAddress(field<xdr.ScAddress>(cd, 'contract')).toString()
  const k = field<xdr.ScVal>(cd, 'key')
  if (contract !== DEPLOYMENT.flownet_contract_id) return null
  const [name, arg] = scValToNative(k) as [string, unknown]
  let val: xdr.ScVal | null = null
  const hex = arg instanceof Uint8Array ? Buffer.from(arg).toString('hex') : ''
  if (name === 'Invoice') {
    const inv = INVOICES.get(hex)
    val = inv ? invoiceScVal(inv) : null
  } else if (name === 'Plan') {
    const p = PLANS.get(hex)
    val = p && Array.isArray(p.nets) && p.nets.length === p.members.length ? planScVal(p) : null
  } else if (name === 'Receipt') {
    const r = RECEIPTS.get(hex)
    val = r ? receiptScVal(r) : null
  }
  const archived = !val && ARCHIVED_KEYS.has(`${name}:${hex}`)
  if (!val && !archived) return null
  const entry = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: field<xdr.ScAddress>(cd, 'contract'),
      key: k,
      durability: field(cd, 'durability'),
      val: val ?? xdr.ScVal.scvVoid(),
    }),
  ).toXDR('base64')
  return { xdr: entry, archived }
}

function accountEntry(address: string): string {
  const acct = new xdr.AccountEntry({
    accountId: Keypair.fromPublicKey(address).xdrAccountId(),
    balance: xdr.Int64.fromString('100000000000'),
    seqNum: xdr.Int64.fromString('1'),
    numSubEntries: 0,
    inflationDest: null,
    flags: 0,
    homeDomain: '',
    thresholds: Buffer.from([1, 0, 0, 0]),
    signers: [],
    ext: xdr.AccountEntryExt.v0(),
  })
  return xdr.LedgerEntryData.account(acct).toXDR('base64')
}

/** Minimal, valid XDR for a successful transaction with no operation changes. */
function successResult(fee: string): string {
  return new xdr.TransactionResult({
    feeCharged: xdr.Int64.fromString(fee),
    result: xdr.TransactionResultResult.txSuccess([]),
    ext: xdr.TransactionResultExt.v0(),
  }).toXDR('base64')
}

/**
 * Minimal valid envelope (no operations). Verify only reads status, ledger and
 * time from getTransaction, so the operations are not reproduced here.
 */
function emptyEnvelope(): string {
  const source = Keypair.fromPublicKey(DEPLOYMENT_READER).rawPublicKey()
  return xdr.TransactionEnvelope.envelopeTypeTx(
    new xdr.TransactionV1Envelope({
      tx: new xdr.Transaction({
        sourceAccount: xdr.MuxedAccount.keyTypeEd25519(source),
        fee: 100,
        seqNum: xdr.Int64.fromString('1'),
        cond: xdr.Preconditions.precondNone(),
        memo: xdr.Memo.memoNone(),
        operations: [],
        ext: xdr.TransactionExt.v0(),
      }),
      signatures: [],
    }),
  ).toXDR('base64')
}

function emptyMeta(): string {
  return xdr.TransactionMeta.v3(
    new xdr.TransactionMetaV3({ ext: xdr.ExtensionPoint.v0(), txChangesBefore: [], operations: [], txChangesAfter: [], sorobanMeta: null }),
  ).toXDR('base64')
}

function answer(method: string, params: Record<string, unknown>): unknown {
  switch (method) {
    case 'getHealth':
      return { status: 'healthy', latestLedger: LATEST_LEDGER, oldestLedger: oldest, ledgerRetentionWindow: 17280 }
    case 'getLatestLedger':
      return { id: 'mock', protocolVersion: 30, sequence: LATEST_LEDGER }
    case 'getNetwork':
      return { friendbotUrl: '', passphrase: DEPLOYMENT.network_passphrase, protocolVersion: 30 }
    case 'getEvents':
      return { events: [], latestLedger: LATEST_LEDGER, latestLedgerCloseTime: '0', oldestLedger: oldest, oldestLedgerCloseTime: '0', cursor: '' }
    case 'getLedgerEntries': {
      const entries = (params.keys as string[]).flatMap((k) => {
        const raw = Buffer.from(k, 'base64')
        // LedgerKey.account = [type 0][PublicKey ed25519 type 0][32-byte key]
        if (raw.length === 40 && raw.readUInt32BE(0) === 0) {
          const address = StrKey.encodeEd25519PublicKey(raw.subarray(8))
          return [{ key: k, xdr: accountEntry(address), lastModifiedLedgerSeq: LATEST_LEDGER - 10 }]
        }
        const data = contractDataEntry(k)
        if (!data) return []
        return [
          { key: k, xdr: data.xdr, lastModifiedLedgerSeq: LATEST_LEDGER - 10, liveUntilLedgerSeq: data.archived ? LATEST_LEDGER - 1 : LATEST_LEDGER + 100_000 },
        ]
      })
      return { entries, latestLedger: LATEST_LEDGER }
    }
    case 'getTransaction': {
      const tx = forget ? undefined : TXS.get(params.hash)
      const common = { latestLedger: LATEST_LEDGER, latestLedgerCloseTime: '0', oldestLedger: oldest, oldestLedgerCloseTime: '0' }
      if (!tx) return { status: 'NOT_FOUND', ...common }
      const fee = tx.fee_charged ?? '0'
      return {
        status: tx.status,
        ledger: tx.ledger,
        createdAt: tx.created_at,
        applicationOrder: 1,
        feeBump: false,
        envelopeXdr: emptyEnvelope(),
        resultXdr: successResult(fee),
        resultMetaXdr: emptyMeta(),
        ...common,
      }
    }
    case 'simulateTransaction': {
      const tx = TransactionBuilder.fromXDR(params.transaction, DEPLOYMENT.network_passphrase) as Transaction
      const op = tx.operations[0] as Operation.InvokeHostFunction
      const call =
        field<{ functionName: unknown; args: unknown }>(op.func, 'invokeContract') ?? field<{ functionName: unknown; args: unknown }>(op.func, 'value')
      const fn = String(field<Uint8Array | string>(call, 'functionName'))
      const reply = contractView(fn, field<xdr.ScVal[]>(call, 'args'))
      if ('err' in reply) {
        return { error: `HostError: Error(Contract, #${reply.err})\n\nEvent log (newest first):`, latestLedger: LATEST_LEDGER, events: [] }
      }
      const data = new xdr.SorobanTransactionData({
        ext: xdr.ExtensionPoint.v0(),
        resources: new xdr.SorobanResources({
          footprint: new xdr.LedgerFootprint({ readOnly: [], readWrite: [] }),
          instructions: 0,
          diskReadBytes: 0,
          writeBytes: 0,
        }),
        resourceFee: xdr.Int64.fromString('0'),
      })
      return {
        transactionData: data.toXDR('base64'),
        minResourceFee: '0',
        events: [],
        results: [{ auth: [], xdr: reply.ok.toXDR('base64') }],
        latestLedger: LATEST_LEDGER,
      }
    }
    default:
      return undefined
  }
}

export interface MockOptions {
  /** Answer HTTP 503 to the first N RPC requests, then behave normally (a transient outage). */
  failFirst?: number
  /** Answer HTTP 503 to every RPC request (RPC is down). */
  failAll?: boolean
  /** Serve the committed event archive (public/archive). Off by default: the other suites predate it. */
  archive?: boolean
  /** Oldest ledger the mocked RPC still holds (default 6 200 000, before start_ledger). */
  oldestLedger?: number
  /** getTransaction answers NOT_FOUND for every hash, as after the retention window. */
  forgetTransactions?: boolean
  /** Delay every RPC answer by this many milliseconds (performance tests). */
  latencyMs?: number
  /** Called once per RPC request with its JSON-RPC method (performance tests). */
  onRequest?: (method: string) => void
}

/** Route every Testnet RPC and Horizon call on the page to the offline answers above. */
export async function mockTestnet(page: Page, opts: MockOptions = {}): Promise<{ unmocked: string[]; rejected: number }> {
  const unmocked: string[] = []
  let rejected = 0
  const rpcHost = new URL(DEPLOYMENT.rpc_url).origin
  oldest = opts.oldestLedger ?? OLDEST_LEDGER
  forget = opts.forgetTransactions ?? false
  // Like a static host without an archive: the SPA fallback answers with HTML.
  if (!opts.archive)
    await page.route('**/archive/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>FlowNet</title>' }))
  await page.route(`${rpcHost}/**`, async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (opts.failAll || rejected < (opts.failFirst ?? 0)) {
      rejected++
      return route.fulfill({ status: 503, headers: CORS, contentType: 'text/plain', body: 'service unavailable (injected)' })
    }
    const body = route.request().postDataJSON() as { id: number | string; method: string; params: Record<string, unknown> }
    opts.onRequest?.(body.method)
    if (opts.latencyMs) await new Promise((r) => setTimeout(r, opts.latencyMs))
    let result: unknown
    try {
      result = answer(body.method, body.params)
    } catch (e) {
      console.error('[rpc-mock]', body.method, String(e))
      return route.fulfill({
        status: 200,
        headers: CORS,
        contentType: 'application/json',
        body: JSON.stringify({ jsonrpc: '2.0', id: body.id, error: { code: -32603, message: `mock failed: ${String(e)}` } }),
      })
    }
    if (result === undefined) {
      unmocked.push(body.method)
      return route.fulfill({
        status: 200,
        headers: CORS,
        contentType: 'application/json',
        body: JSON.stringify({ jsonrpc: '2.0', id: body.id, error: { code: -32601, message: `not mocked: ${body.method}` } }),
      })
    }
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: body.id, result }) })
  })
  const horizon = new URL(DEPLOYMENT.horizon_url).origin
  await page.route(`${horizon}/**`, (route) =>
    route.fulfill({ status: 404, headers: CORS, contentType: 'application/json', body: '{"status":404,"title":"Resource Missing"}' }),
  )
  return {
    unmocked,
    get rejected() {
      return rejected
    },
  }
}

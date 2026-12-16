/**
 * Tool logic for the FlowNet MCP server. Every function here is read-only or
 * returns an UNSIGNED transaction. This module holds no keys, never signs, and
 * refuses anything that looks like a secret key or seed phrase.
 *
 * Network calls use the public Testnet RPC from config/testnet.json. Nothing is
 * submitted: buildUnsignedTx returns an envelope for the agent's user to sign
 * in their own wallet.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { rpc, scValToNative, StrKey, type xdr } from '@stellar/stellar-sdk'
import {
  contractErrorFrom,
  invoiceFromNative,
  parseAmount,
  planFromNative,
  planHash,
  planNetwork,
  prepare,
  previewCsv,
  read,
  sc,
  server,
  formatAmount,
  toJson,
  type ChainConfig,
  type PlannerInvoice,
} from '@flownet/schema'
import { verify } from '@flownet/verifier/cli'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

interface Deployment {
  network_passphrase: string
  network_id: string
  rpc_url: string
  protocol_version: number
  flownet_contract_id: string
  expected_sac_id: string
  reader_account: string
  start_ledger: number
  asset: { code: string; issuer: string }
  /** Public live app, used to build review links. Empty or missing means no link. */
  live_url?: string
}

export const DEPLOYMENT = JSON.parse(readFileSync(path.join(ROOT, 'config/testnet.json'), 'utf8')) as Deployment

const CHAIN: ChainConfig = {
  rpcUrl: DEPLOYMENT.rpc_url,
  networkPassphrase: DEPLOYMENT.network_passphrase,
  contractId: DEPLOYMENT.flownet_contract_id,
}

/** Returned to the agent in place of any failure: a plain message, never a stack trace or a key. */
export class ToolError extends Error {}

export const REFUSE_SECRET =
  'Refused: this looks like a secret key. The FlowNet MCP server never accepts secret keys or seed phrases. Pass only a public G… address.'

/** Public Stellar account only. Secret keys (S…) are refused before anything else happens. */
export function publicKey(value: string): string {
  const v = value.trim()
  if (/^S[A-Z2-7]{55}$/.test(v)) throw new ToolError(REFUSE_SECRET)
  if (!StrKey.isValidEd25519PublicKey(v)) throw new ToolError('Not a Stellar public key: expected 56 characters starting with G.')
  return v
}

const HEX32 = /^[0-9a-f]{64}$/

function hash32(value: string, what: string): string {
  const v = value.trim().toLowerCase()
  if (!HEX32.test(v)) throw new ToolError(`${what} must be 64 hexadecimal characters.`)
  return v
}

/** Invoices where the given wallet is creditor or debtor, read from the contract. */
export async function getInvoices(address: string) {
  const me = publicKey(address)
  const s = server(CHAIN)
  const health = await s.getHealth()
  const ids = new Set<string>()
  let cursor: string | undefined
  for (let page = 0; page < 40; page++) {
    const res: rpc.Api.GetEventsResponse = cursor
      ? await s.getEvents({ filters: [{ type: 'contract', contractIds: [CHAIN.contractId] }], cursor, limit: 200 })
      : await s.getEvents({
          filters: [{ type: 'contract', contractIds: [CHAIN.contractId] }],
          startLedger: Math.max(DEPLOYMENT.start_ledger, health.oldestLedger),
          limit: 200,
        })
    for (const ev of res.events) {
      const topic = ev.topic.map((t: xdr.ScVal) => scValToNative(t))
      if (String(topic[0]) === 'inv_created' && topic[1] instanceof Uint8Array) {
        ids.add(Buffer.from(topic[1]).toString('hex'))
      }
    }
    cursor = res.cursor ?? cursor
    if (res.events.length < 200) break
  }
  const invoices = []
  for (const id of ids) {
    const native = await read(CHAIN, DEPLOYMENT.reader_account, 'get_invoice', [sc.bytes32(id)])
      .then(scValToNative)
      .catch(() => null)
    if (!native) continue
    const inv = invoiceFromNative(id, native as Record<string, unknown>)
    if (inv.creditor === me || inv.debtor === me) {
      invoices.push({
        id: inv.id,
        role: inv.creditor === me ? 'creditor' : 'debtor',
        counterparty: inv.creditor === me ? inv.debtor : inv.creditor,
        remaining: formatAmount(inv.remaining),
        status: inv.status,
        version: inv.version.toString(),
      })
    }
  }
  return { address: me, network: 'Stellar Testnet', count: invoices.length, invoices }
}

export interface NetworkInvoiceInput {
  id?: string
  debtor: string
  creditor: string
  /** Decimal FUSD, e.g. "10" or "2.5". */
  amount: string
}

/** Plans for a whole network: from CSV text (same format as /invoices) or a JSON list. Planning only, nothing is sent. */
export function suggestPlans(input: { csv?: string; network?: NetworkInvoiceInput[]; liquidityPerWallet?: string }) {
  let invoices: PlannerInvoice[]
  if (input.csv !== undefined) {
    const preview = previewCsv(input.csv, { asset: DEPLOYMENT.asset.code })
    if (preview.accepted.length === 0) throw new ToolError(`No valid rows. First error: ${preview.errors[0]?.message ?? 'empty file'}`)
    invoices = preview.accepted.map((r) => ({ id: r.reference, debtor: r.debtor, creditor: r.creditor, remaining: r.amount, version: 0n }))
  } else if (input.network) {
    invoices = input.network.map((n, k) => ({
      id: n.id ?? `N-${String(k + 1).padStart(3, '0')}`,
      debtor: n.debtor,
      creditor: n.creditor,
      remaining: parseAmount(n.amount),
      version: 0n,
    }))
  } else {
    throw new ToolError('Give either csv (text) or network (a list of invoices).')
  }
  const wallets = [...new Set(invoices.flatMap((i) => [i.debtor, i.creditor]))]
  const per = input.liquidityPerWallet ? parseAmount(input.liquidityPerWallet) : 0n
  const funds = Object.fromEntries(wallets.map((w) => [w, per]))
  const r = planNetwork(invoices, funds)
  return {
    note: 'Planning only. Each plan is balanced and within the contract limits. Nothing was sent. The greedy plan is not proven globally optimal.',
    invoices: invoices.length,
    total_face: formatAmount(invoices.reduce((s, i) => s + i.remaining, 0n)),
    cleared: formatAmount(r.cleared),
    vault_cash: formatAmount(r.funding),
    plans: r.plans.map((p) => ({
      order: p.order,
      wallets: p.members,
      nets: p.nets.map((n) => formatAmount(n)),
      lines: p.lines.map((l) => ({ invoice_id: l.invoiceId, expected_version: l.expectedVersion.toString(), applied: formatAmount(l.applied) })),
      cleared: formatAmount(p.cleared),
      vault_cash: formatAmount(p.funding),
    })),
  }
}

/** Live app link for a plan. The live app opens the plan and shows a review banner for ?review=1. */
export function reviewUrl(hash: string): string | null {
  const base = (DEPLOYMENT.live_url ?? '').replace(/\/+$/, '')
  return base ? `${base}/plan/${hash}?review=1` : null
}

const short = (a: string) => `${a.slice(0, 5)}…${a.slice(-4)}`

/** Reads a plan from the contract. Throws ToolError when there is none or RPC fails. Read only. */
async function loadPlan(hash: string) {
  try {
    const native = await read(CHAIN, DEPLOYMENT.reader_account, 'get_plan', [sc.bytes32(hash)]).then(scValToNative)
    const p = planFromNative(hash, native as Record<string, unknown>)
    const recomputed = planHash({
      networkId: DEPLOYMENT.network_id,
      contract: DEPLOYMENT.flownet_contract_id,
      token: DEPLOYMENT.expected_sac_id,
      proposer: p.proposer,
      nonce: p.nonce,
      expiresAt: p.expiresAt,
      lines: p.lines,
    })
    return { plan: p, recomputed }
  } catch (e) {
    const info = e instanceof Error ? contractErrorFrom(e.message) : null
    if (info?.code === 156) throw new ToolError('No plan with this hash on this contract.')
    throw new ToolError(`RPC could not answer: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`)
  }
}

/** A plan's stored fields and whether its hash recomputes from them. Read only. */
export async function verifyPlan(planHashInput: string) {
  const hash = hash32(planHashInput, 'plan_hash')
  try {
    const { plan: p, recomputed } = await loadPlan(hash)
    return {
      plan_hash: hash,
      found: true,
      status: p.status,
      wallets: p.members.length,
      lines: p.lines.length,
      hash_recomputes: recomputed === hash,
      note:
        recomputed === hash ? 'The stored plan recomputes to this hash.' : 'DATA_MISMATCH: the stored plan does not recompute to this hash. Do not trust it.',
    }
  } catch (e) {
    if (e instanceof ToolError && e.message.startsWith('No plan')) return { plan_hash: hash, found: false, note: e.message }
    throw e
  }
}

/**
 * What a plan does, in plain sentences, with what each wallet still has to do.
 * The numbers come from the contract. Read only.
 */
export async function explainPlan(planHashInput: string) {
  const hash = hash32(planHashInput, 'plan_hash')
  const { plan: p, recomputed } = await loadPlan(hash)
  const money = (n: bigint) => `${formatAmount(n)} ${DEPLOYMENT.asset.code}`
  const explanation: string[] = []
  p.members.forEach((m, i) => {
    const n = p.nets[i]
    if (n > 0n) explanation.push(`${short(m)} pays ${money(n)} from its vault balance.`)
    else if (n < 0n) explanation.push(`${short(m)} receives ${money(-n)} from the vault.`)
    else explanation.push(`${short(m)} moves no money.`)
  })
  for (const l of p.lines) {
    explanation.push(`Invoice ${l.invoiceId.slice(0, 10)}… is reduced by ${money(l.applied)} (it must still be at version ${l.expectedVersion.toString()}).`)
  }
  const approved = p.members.filter((_, i) => (p.approvals & (1 << i)) !== 0)
  const waiting = p.members.filter((_, i) => (p.approvals & (1 << i)) === 0)
  return {
    plan_hash: hash,
    hash_recomputes: recomputed === hash,
    status: p.status,
    wallets: p.members,
    lines: p.lines.length,
    total_cleared: money(p.lines.reduce((s, l) => s + l.applied, 0n)),
    explanation,
    approved_by: approved,
    waiting_for: waiting,
    expires_at: new Date(Number(p.expiresAt) * 1000).toISOString(),
    review_url: reviewUrl(hash),
    note: 'Read from Testnet. Nothing here signs or moves money: each wallet approves from its own account.',
  }
}

/**
 * Where a plan stands right now and what it is waiting for. This is a snapshot:
 * call it again later to follow the plan. Read only.
 */
export async function watchPlan(planHashInput: string) {
  const hash = hash32(planHashInput, 'plan_hash')
  const { plan: p } = await loadPlan(hash)
  const now = Math.floor(Date.now() / 1000)
  const open = p.status === 'Proposed' || p.status === 'Approving' || p.status === 'Ready'
  const expired = open && now >= Number(p.expiresAt)
  const waiting = p.members.filter((_, i) => (p.approvals & (1 << i)) === 0)
  let next: string
  if (p.status === 'Settled') next = 'Settled. Nothing left to do.'
  else if (p.status === 'Cancelled') next = 'Cancelled. Locked funds were returned.'
  else if (p.status === 'Expired' || expired) next = 'Past its deadline. Anyone can call expire to release the reservations.'
  else if (p.status === 'Ready') next = 'All wallets approved. Anyone can call settle now.'
  else next = `Waiting for approvals from ${waiting.map(short).join(', ')}.`
  return {
    plan_hash: hash,
    status: p.status,
    approvals: `${p.members.length - waiting.length} of ${p.members.length}`,
    waiting_for: waiting,
    expires_at: new Date(Number(p.expiresAt) * 1000).toISOString(),
    expired,
    next_step: next,
    review_url: reviewUrl(hash),
    checked_at: new Date(now * 1000).toISOString(),
  }
}

interface EvidenceIndex {
  bundles: { path: string; tx_hashes: string[]; scenario: string }[]
}

/** Transaction status on Testnet and the evidence bundle that contains it, if any. */
export async function verifyTx(txHashInput: string) {
  const hash = hash32(txHashInput, 'tx_hash')
  const r = await server(CHAIN).getTransaction(hash)
  const index = path.join(ROOT, 'apps/web/public/data/evidence-index.json')
  const bundle = existsSync(index) ? (JSON.parse(readFileSync(index, 'utf8')) as EvidenceIndex).bundles.find((b) => b.tx_hashes.includes(hash)) : undefined
  if (r.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
    return {
      tx_hash: hash,
      status: 'NOT_FOUND',
      note: 'Not on RPC: it never reached Testnet, or it is older than the RPC window.',
      bundle: bundle?.path ?? null,
    }
  }
  return {
    tx_hash: hash,
    status: r.status,
    ledger: r.status === rpc.Api.GetTransactionStatus.SUCCESS ? r.ledger : null,
    created_at: r.status === rpc.Api.GetTransactionStatus.SUCCESS ? new Date(Number(r.createdAt) * 1000).toISOString() : null,
    bundle: bundle?.path ?? null,
    explorer: `https://stellar.expert/explorer/testnet/tx/${hash}`,
  }
}

/** Offline check of an evidence bundle folder inside this repository. */
export async function verifyBundle(dirInput: string) {
  const dir = path.resolve(ROOT, dirInput)
  const inside = dir === ROOT || dir.startsWith(ROOT + path.sep)
  if (!inside) throw new ToolError('Only bundle folders inside the FlowNet repository can be checked.')
  if (!existsSync(dir) || !statSync(dir).isDirectory() || !existsSync(path.join(dir, 'manifest.json'))) {
    throw new ToolError('Not an evidence bundle: no manifest.json in that folder.')
  }
  const v = await verify(dir, { offline: true })
  return JSON.parse(
    toJson(
      {
        label: v.label,
        exit: v.exit,
        flags: v.flags,
        plan_status: v.plan_status,
        checks: v.checks.map((c) => ({ id: c.id, status: c.status, detail: c.detail })),
      },
      0,
    ),
  )
}

export const ACTIONS = {
  approve: { method: 'approve', args: (a: { plan_hash: string; account: string }) => [sc.bytes32(a.plan_hash), sc.address(a.account)] },
  settle: { method: 'settle', args: (a: { plan_hash: string }) => [sc.bytes32(a.plan_hash)] },
  cancel: { method: 'cancel', args: (a: { plan_hash: string; account: string }) => [sc.bytes32(a.plan_hash), sc.address(a.account)] },
  expire: { method: 'expire', args: (a: { plan_hash: string }) => [sc.bytes32(a.plan_hash)] },
  deposit: { method: 'deposit', args: (a: { account: string; amount: string }) => [sc.address(a.account), sc.i128(parseAmount(a.amount))] },
  withdraw: { method: 'withdraw', args: (a: { account: string; amount: string }) => [sc.address(a.account), sc.i128(parseAmount(a.amount))] },
  accept_invoice: { method: 'respond_invoice', args: (a: { invoice_id: string }) => [sc.bytes32(a.invoice_id), sc.bool(true)] },
  reject_invoice: { method: 'respond_invoice', args: (a: { invoice_id: string }) => [sc.bytes32(a.invoice_id), sc.bool(false)] },
} as const

export type ActionName = keyof typeof ACTIONS

export interface ActionParams {
  source: string
  plan_hash?: string
  invoice_id?: string
  amount?: string
}

/**
 * Builds and simulates one FlowNet call for `source` and returns the unsigned
 * envelope. The agent's user signs it in their own wallet. Nothing is submitted.
 */
export async function buildUnsignedTx(action: string, params: ActionParams) {
  if (!(action in ACTIONS)) throw new ToolError(`Unknown action. Use one of: ${Object.keys(ACTIONS).join(', ')}.`)
  const source = publicKey(params.source)
  const spec = ACTIONS[action as ActionName]
  const need = (v: string | undefined, name: string) => {
    if (!v) throw new ToolError(`${name} is required for ${action}.`)
    return v
  }
  const a: Record<string, string> = { account: source }
  if (action in { approve: 1, settle: 1, cancel: 1, expire: 1 }) a.plan_hash = hash32(need(params.plan_hash, 'plan_hash'), 'plan_hash')
  if (action in { accept_invoice: 1, reject_invoice: 1 }) a.invoice_id = hash32(need(params.invoice_id, 'invoice_id'), 'invoice_id')
  if (action in { deposit: 1, withdraw: 1 }) {
    a.amount = need(params.amount, 'amount')
    parseAmount(a.amount)
  }
  let prepared
  try {
    prepared = await prepare(CHAIN, source, spec.method, (spec.args as (x: Record<string, string>) => xdr.ScVal[])(a))
  } catch (e) {
    throw new ToolError(`Simulation refused the call, nothing was built: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`)
  }
  return {
    action,
    method: spec.method,
    network_passphrase: DEPLOYMENT.network_passphrase,
    source,
    fee_stroops: prepared.fee,
    envelope_xdr: prepared.tx.toXDR(),
    tx_hash_to_sign: prepared.hash,
    unsigned: true,
    review_url: a.plan_hash ? reviewUrl(a.plan_hash) : null,
    note: 'Unsigned. The envelope must be signed by the source account in its own wallet, then submitted. This server does not sign or submit.',
  }
}

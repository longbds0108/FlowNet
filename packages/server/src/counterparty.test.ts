import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Keypair, type xdr } from '@stellar/stellar-sdk'
import {
  decode,
  demoInvoiceId,
  invoiceId,
  participants,
  planHash,
  sortLines,
  toHex,
  UNIT,
  type InvoiceView,
  type PlanLine,
  type PlanView,
} from '@flownet/schema'

import { auditTail, DEPLOYMENT, MemoryStore, type ServerActor } from './core.ts'
import { approve, counterpartyHandler, respond, seed, send, type CounterpartyDeps } from './counterparty.ts'

const NOW = 1_800_000_000n
const bot = (name: string): ServerActor => ({ name, address: Keypair.random().publicKey(), sign: async (x) => x })
const D = { networkId: DEPLOYMENT.network_id, contract: DEPLOYMENT.flownet_contract_id }

/** A small in-memory FlowNet: enough of create/respond/deposit/approve to drive the counterparty. */
function fakeChain(over: Partial<CounterpartyDeps> = {}) {
  const B = bot('B')
  const C = bot('C')
  const invoices = new Map<string, InvoiceView>()
  const plans = new Map<string, PlanView>()
  const vaults = new Map<string, bigint>()
  const balances = new Map<string, bigint>([
    [B.address, 100n * UNIT],
    [C.address, 100n * UNIT],
  ])
  const calls: { actor: string; method: string }[] = []
  let n = 0
  const deps: CounterpartyDeps = {
    env: {},
    store: new MemoryStore(),
    bots: { B, C },
    issuer: null,
    guard: async () => {},
    now: () => NOW,
    accountExists: async () => true,
    getInvoice: async (id) => invoices.get(id) ?? null,
    getPlan: async (h) => plans.get(h) ?? null,
    getVault: async (a) => ({ available: vaults.get(a) ?? 0n, locked: 0n }),
    tokenBalance: async (a) => balances.get(a) ?? 0n,
    pay: async (_i, to, amt) => {
      balances.set(to, (balances.get(to) ?? 0n) + amt)
      return 'b'.repeat(64)
    },
    call: async (actor, method, args: xdr.ScVal[]) => {
      calls.push({ actor: actor.name, method })
      const v = args.map((a) => decode(a))
      if (method === 'create_invoice') {
        const [creditor, debtor, ref, , face, dueAt, partialOk] = v as [string, string, Uint8Array, Uint8Array, bigint, bigint, boolean]
        assert.equal(creditor, actor.address, 'only the creditor creates')
        const id = invoiceId({ ...D, creditor, debtor, refDigest: toHex(ref) })
        invoices.set(id, { id, creditor, debtor, face, remaining: face, dueAt, partialOk, version: 1n, status: 'Pending', lockPlan: null })
      } else if (method === 'respond_invoice') {
        const id = toHex(v[0] as Uint8Array)
        const inv = invoices.get(id)!
        assert.equal(inv.debtor, actor.address, 'only the debtor responds')
        invoices.set(id, { ...inv, status: 'Open', version: inv.version + 1n })
      } else if (method === 'deposit') {
        const amt = v[1] as bigint
        balances.set(actor.address, balances.get(actor.address)! - amt)
        vaults.set(actor.address, (vaults.get(actor.address) ?? 0n) + amt)
      } else if (method === 'approve') {
        const h = toHex(v[0] as Uint8Array)
        const p = plans.get(h)!
        plans.set(h, { ...p, approvals: p.approvals | (1 << p.members.indexOf(actor.address)), status: 'Approving' })
      }
      return { hash: (++n).toString(16).padStart(64, '0') }
    },
    ...over,
  }
  return { deps, B, C, invoices, plans, vaults, balances, calls }
}

function addPlan(chain: ReturnType<typeof fakeChain>, rows: InvoiceView[], applied: bigint[], proposer: string) {
  const lines: PlanLine[] = sortLines(rows.map((i, k) => ({ invoiceId: i.id, expectedVersion: i.version, applied: applied[k] })).filter((l) => l.applied > 0n))
  const p = participants(lines, new Map(rows.map((i) => [i.id, i])))
  const base = { proposer, nonce: '11'.repeat(32), expiresAt: NOW + 1800n, lines }
  const hash = planHash({ ...D, token: DEPLOYMENT.expected_sac_id, ...base })
  chain.plans.set(hash, {
    hash,
    ...base,
    members: p.members,
    nets: p.nets,
    reserved: p.members.map(() => 0n),
    approvals: 0,
    status: 'Proposed',
    createdAt: NOW,
  })
  return hash
}

const open = (o: Partial<InvoiceView> & Pick<InvoiceView, 'id' | 'creditor' | 'debtor' | 'face'>): InvoiceView => ({
  remaining: o.face,
  dueAt: NOW - 120n,
  partialOk: true,
  version: 2n,
  status: 'Open',
  lockPlan: null,
  ...o,
})

test('seed: B bills the user 10, C bills B 8 and B accepts; nothing else is signed', async () => {
  const chain = fakeChain()
  const user = Keypair.random().publicKey()
  const r = await seed(chain.deps, user, '1.1.1.1')
  assert.equal(r.round, 1)
  assert.equal(r.invoices.UB.status, 'Pending')
  assert.equal(r.invoices.BC.status, 'Open')
  assert.equal(r.invoices.CU.status, 'NotCreated')
  assert.equal(r.invoices.UB.id, demoInvoiceId(D, { user, B: chain.B.address, C: chain.C.address }, 1, 'UB'))
  assert.deepEqual(chain.calls.map((c) => `${c.actor}:${c.method}`).sort(), ['B:create_invoice', 'B:respond_invoice', 'C:create_invoice'])
  const ub = chain.invoices.get(r.invoices.UB.id)!
  assert.equal(ub.face, 10n * UNIT)
  assert.equal(ub.debtor, user)
})

test('seed is rate limited per address and per IP, and idempotent within a round', async () => {
  let t = 0
  const chain = fakeChain({ store: new MemoryStore(() => t) })
  const user = Keypair.random().publicKey()
  await seed(chain.deps, user, '1.1.1.1')
  await assert.rejects(seed(chain.deps, user, '2.2.2.2'), (e: Error & { status?: number }) => e.status === 429)
  await assert.rejects(seed(chain.deps, Keypair.random().publicKey(), '1.1.1.1'), (e: Error & { status?: number }) => e.status === 429)
  t += 121_000
  const before = chain.calls.length
  const again = await seed(chain.deps, user, '1.1.1.1')
  assert.equal(again.round, 1)
  assert.equal(chain.calls.length, before, 'no new invoice in the same round')
})

test('seed refuses when switched off, unconfigured, for a bot address, or for a missing account', async () => {
  const user = Keypair.random().publicKey()
  await assert.rejects(seed(fakeChain({ env: { COUNTERPARTY_ENABLED: 'false' } }).deps, user, 'x'), /switched off/)
  await assert.rejects(seed(fakeChain({ bots: { B: null, C: null } }).deps, user, 'x'), /not configured/)
  const chain = fakeChain()
  await assert.rejects(seed(chain.deps, chain.B.address, 'x'), /own wallet/)
  await assert.rejects(seed(fakeChain({ accountExists: async () => false }).deps, user, 'x'), /does not exist/)
})

test('respond: accepts an invoice the bot owes up to 20 FUSD, refuses larger ones and foreign debtors', async () => {
  const chain = fakeChain()
  const user = Keypair.random().publicKey()
  const small = { ...open({ id: 'a1'.repeat(32), creditor: user, debtor: chain.C.address, face: 7n * UNIT }), status: 'Pending' as const }
  const large = { ...open({ id: 'a2'.repeat(32), creditor: user, debtor: chain.C.address, face: 21n * UNIT }), status: 'Pending' as const }
  const foreign = { ...open({ id: 'a3'.repeat(32), creditor: chain.C.address, debtor: user, face: 1n * UNIT }), status: 'Pending' as const }
  for (const i of [small, large, foreign]) chain.invoices.set(i.id, i)

  const ok = await respond(chain.deps, small.id, '1.1.1.1')
  assert.equal(ok.status, 'accepted')
  assert.equal(chain.invoices.get(small.id)!.status, 'Open')
  await assert.rejects(respond(chain.deps, large.id, '1.1.1.2'), (e: Error & { status?: number }) => e.status === 403 && /up to 20/.test(e.message))
  await assert.rejects(respond(chain.deps, foreign.id, '1.1.1.3'), (e: Error & { status?: number }) => e.status === 403)
  assert.deepEqual(
    chain.calls.map((c) => c.method),
    ['respond_invoice'],
  )
  const log = await auditTail(chain.deps.store)
  assert.equal(log.filter((e) => e.result === 'refused').length, 2)
})

function cycle(chain: ReturnType<typeof fakeChain>, user: string) {
  const ub = open({ id: 'c1'.repeat(32), creditor: chain.B.address, debtor: user, face: 10n * UNIT })
  const bc = open({ id: 'c2'.repeat(32), creditor: chain.C.address, debtor: chain.B.address, face: 8n * UNIT })
  const cu = open({ id: 'c3'.repeat(32), creditor: user, debtor: chain.C.address, face: 7n * UNIT })
  for (const i of [ub, bc, cu]) chain.invoices.set(i.id, i)
  return [ub, bc, cu]
}

test('approve: the solver-optimal cycle plan is approved by B then C, and never settled', async () => {
  const chain = fakeChain()
  const user = Keypair.random().publicKey()
  const rows = cycle(chain, user)
  const hash = addPlan(chain, rows, [10n * UNIT, 8n * UNIT, 7n * UNIT], user)
  const r = await approve(chain.deps, hash, '1.1.1.1')
  assert.deepEqual(
    r.results.map((x) => `${x.wallet}:${x.status}`),
    ['B:approved', 'C:approved'],
  )
  assert.deepEqual(
    chain.calls.map((c) => `${c.actor}:${c.method}`),
    ['B:approve', 'C:approve'],
  )
  assert.ok(!chain.calls.some((c) => c.method === 'settle'))
})

test('approve: a wrong plan (clears less than the solver) is refused with no signature', async () => {
  const chain = fakeChain()
  const user = Keypair.random().publicKey()
  const rows = cycle(chain, user)
  const hash = addPlan(chain, rows, [7n * UNIT, 5n * UNIT, 7n * UNIT], user)
  await assert.rejects(approve(chain.deps, hash, '1.1.1.1'), (e: Error & { status?: number }) => e.status === 409 && /solver/.test(e.message))
  assert.equal(chain.calls.length, 0)
  const log = await auditTail(chain.deps.store)
  assert.ok(log.some((e) => e.action === 'approve' && e.result === 'refused' && e.plan === hash))
})

test('approve: a bot that pays deposits the shortfall first, topped up by the issuer when short', async () => {
  const chain = fakeChain({ issuer: bot('issuer') })
  const user = Keypair.random().publicKey()
  // B owes the user 12 directly: B pays 12 net.
  const bu = open({ id: 'd1'.repeat(32), creditor: user, debtor: chain.B.address, face: 12n * UNIT })
  chain.invoices.set(bu.id, bu)
  chain.balances.set(chain.B.address, 5n * UNIT)
  chain.vaults.set(chain.B.address, 2n * UNIT)
  const hash = addPlan(chain, [bu], [12n * UNIT], user)
  const r = await approve(chain.deps, hash, '1.1.1.1')
  assert.equal(r.results[0].status, 'approved')
  assert.deepEqual(
    chain.calls.map((c) => `${c.actor}:${c.method}`),
    ['B:deposit', 'B:approve'],
  )
  assert.equal(chain.vaults.get(chain.B.address), 12n * UNIT)
})

test('approve refuses a plan where the bot would pay more than 20 FUSD', async () => {
  const chain = fakeChain()
  const user = Keypair.random().publicKey()
  const bu = open({ id: 'e1'.repeat(32), creditor: user, debtor: chain.B.address, face: 25n * UNIT })
  chain.invoices.set(bu.id, bu)
  const hash = addPlan(chain, [bu], [25n * UNIT], user)
  await assert.rejects(approve(chain.deps, hash, '1.1.1.1'), /over the limit/)
  assert.equal(chain.calls.length, 0)
})

test('send() refuses every method outside create, respond, deposit and approve', async () => {
  const chain = fakeChain()
  for (const m of ['settle', 'cancel', 'withdraw', 'expire', 'propose', 'transfer']) {
    await assert.rejects(send(chain.deps, chain.B, m, []), /never calls/)
  }
  assert.equal(chain.calls.length, 0)
})

test('handler: POST only, known actions only, and no key in any answer', async () => {
  const secret = Keypair.random().secret()
  const chain = fakeChain({ env: { FLOWNET_DEMO_B_SECRET: secret } })
  const h = counterpartyHandler(chain.deps)
  assert.equal((await h(new Request('http://x/api/counterparty'))).status, 405)
  const bad = await h(new Request('http://x/api/counterparty', { method: 'POST', body: '{"action":"settle"}' }))
  assert.equal(bad.status, 400)
  const missing = await h(new Request('http://x/api/counterparty', { method: 'POST', body: JSON.stringify({ action: 'approve', plan: 'ff'.repeat(32) }) }))
  assert.equal(missing.status, 404)
  for (const r of [bad, missing]) assert.ok(!(await r.text()).includes(secret))
})

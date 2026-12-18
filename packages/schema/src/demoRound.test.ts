import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Keypair, StrKey } from '@stellar/stellar-sdk'

import { UNIT } from './amount.ts'
import { demoInvoiceId, demoLeg, demoReference, currentRound, reviewPlan, LEGS, type PlanForReview } from './demoRound.ts'
import { planHash, sortLines, type PlanLine } from './hashing.ts'
import { participants, type InvoiceView } from './model.ts'

const acct = () => Keypair.random().publicKey()
const P = { user: acct(), B: acct(), C: acct() }
const D = { networkId: 'cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472', contract: StrKey.encodeContract(Buffer.alloc(32, 7)) }
const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 9))
const NOW = 1_800_000_000n

function inv(leg: (typeof LEGS)[number], over: Partial<InvoiceView> = {}): InvoiceView {
  const l = demoLeg(P, leg)
  return {
    id: demoInvoiceId(D, P, 1, leg),
    creditor: l.creditor,
    debtor: l.debtor,
    face: l.face,
    remaining: l.face,
    dueAt: NOW - 120n,
    partialOk: true,
    version: 2n,
    status: 'Open',
    lockPlan: null,
    ...over,
  }
}

function planOf(invoices: InvoiceView[], applied: bigint[], over: Partial<PlanForReview> = {}): PlanForReview {
  const lines: PlanLine[] = sortLines(
    invoices.map((i, k) => ({ invoiceId: i.id, expectedVersion: i.version, applied: applied[k] })).filter((l) => l.applied > 0n),
  )
  const byId = new Map(invoices.map((i) => [i.id, i]))
  const p = participants(lines, byId)
  const base = { proposer: P.user, nonce: 'ab'.repeat(32), expiresAt: NOW + 1800n, lines }
  return {
    hash: planHash({ networkId: D.networkId, contract: D.contract, token: TOKEN, ...base }),
    ...base,
    members: p.members,
    nets: p.nets,
    approvals: 0,
    status: 'Proposed',
    ...over,
  }
}

const cycle = () => [inv('UB'), inv('BC'), inv('CU')]
const review = (plan: PlanForReview, invoices: InvoiceView[], wallet = P.B, extra: { limit?: bigint } = {}) =>
  reviewPlan({ plan, invoices: new Map(invoices.map((i) => [i.id, i])), wallet, deployment: { ...D, token: TOKEN }, now: NOW, ...extra })

test('references are deterministic, valid and distinct per leg and round', () => {
  const r = demoReference(P.user, 3, 'UB')
  assert.match(r, /^FNDEMO-[A-Z0-9]{16}-R3-UB$/)
  assert.equal(r, demoReference(P.user, 3, 'UB'))
  assert.notEqual(demoInvoiceId(D, P, 1, 'UB'), demoInvoiceId(D, P, 2, 'UB'))
  assert.notEqual(demoInvoiceId(D, P, 1, 'UB'), demoInvoiceId(D, P, 1, 'CU'))
  assert.throws(() => demoReference(P.user, 0, 'UB'))
})

test('the round in progress skips paid rounds and stops at the first missing one', async () => {
  const seen = new Map<string, InvoiceView>([[`1UB`, inv('UB', { status: 'Paid', remaining: 0n })]])
  const r = await currentRound(async (n, leg) => seen.get(`${n}${leg}`) ?? null)
  assert.equal(r.round, 2)
  assert.deepEqual(r.invoices, {})
  seen.set('2UB', inv('UB'))
  seen.set('2BC', inv('BC'))
  const r2 = await currentRound(async (n, leg) => seen.get(`${n}${leg}`) ?? null)
  assert.equal(r2.round, 2)
  assert.deepEqual(Object.keys(r2.invoices).sort(), ['BC', 'UB'])
})

test('the canonical cycle plan passes review for B and C with an exact solver match', () => {
  const invoices = cycle()
  const plan = planOf(invoices, [10n * UNIT, 8n * UNIT, 7n * UNIT])
  for (const w of [P.B, P.C]) {
    const r = review(plan, invoices, w)
    assert.deepEqual(r.problems, [])
    assert.equal(r.ok, true)
    assert.equal(r.match, 'exact')
    assert.ok(r.net! < 0n, 'B and C receive in this plan')
  }
})

test('rejects a plan that clears less than the solver would (wrong plan)', () => {
  const invoices = cycle()
  // Hash is consistent with the lines, but B is left owing more than needed.
  const plan = planOf(invoices, [7n * UNIT, 5n * UNIT, 7n * UNIT])
  const r = review(plan, invoices)
  assert.equal(r.ok, false)
  assert.equal(r.match, 'none')
  assert.ok(r.problems.some((p) => /solver clears/.test(p)))
})

test('rejects a plan whose stored hash does not match its contents', () => {
  const invoices = cycle()
  const plan = { ...planOf(invoices, [10n * UNIT, 8n * UNIT, 7n * UNIT]), hash: 'cd'.repeat(32) }
  const r = review(plan, invoices)
  assert.equal(r.ok, false)
  assert.ok(r.problems.some((p) => /hash does not match/.test(p)))
})

test('rejects a plan whose stored nets differ from its lines', () => {
  const invoices = cycle()
  const good = planOf(invoices, [10n * UNIT, 8n * UNIT, 7n * UNIT])
  const r = review({ ...good, nets: good.nets.map((n, i) => (i === 0 ? n + 1n : n - 1n)) }, invoices)
  assert.equal(r.ok, false)
  assert.ok(r.problems.some((p) => /nets/.test(p)))
})

test('rejects stale, locked, expired, closed and non-member plans', () => {
  const invoices = cycle()
  const plan = planOf(invoices, [10n * UNIT, 8n * UNIT, 7n * UNIT])
  const stale = invoices.map((i, k) => (k === 0 ? { ...i, version: 3n } : i))
  assert.ok(review(plan, stale).problems.some((p) => /changed/.test(p)))
  const locked = invoices.map((i, k) => (k === 1 ? { ...i, lockPlan: 'ee'.repeat(32) } : i))
  assert.ok(review(plan, locked).problems.some((p) => /locked by another plan/.test(p)))
  assert.ok(review({ ...plan, expiresAt: NOW }, invoices).problems.some((p) => /expired/.test(p)))
  assert.ok(review({ ...plan, status: 'Ready' }, invoices).problems.some((p) => /not open/.test(p)))
  assert.ok(review(plan, invoices, acct()).problems.some((p) => /not a member/.test(p)))
})

test('rejects a plan where the counterparty would pay more than the limit', () => {
  // B owes the user 30 directly; the plan makes B pay 30.
  const big: InvoiceView = { ...inv('CU'), id: 'aa'.repeat(32), creditor: P.user, debtor: P.B, face: 30n * UNIT, remaining: 30n * UNIT }
  const plan = planOf([big], [30n * UNIT])
  const r = review(plan, [big])
  assert.equal(r.ok, false)
  assert.ok(r.problems.some((p) => /over the limit/.test(p)))
  assert.equal(review(plan, [big], P.B, { limit: 30n * UNIT }).ok, true)
})

test('refuses to approve twice', () => {
  const invoices = cycle()
  const plan = planOf(invoices, [10n * UNIT, 8n * UNIT, 7n * UNIT])
  const bit = 1 << plan.members.indexOf(P.B)
  const r = review({ ...plan, approvals: bit, status: 'Approving' }, invoices)
  assert.equal(r.ok, false)
  assert.equal(r.alreadyApproved, true)
})

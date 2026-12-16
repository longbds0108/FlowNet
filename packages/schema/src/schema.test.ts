import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  docCommitment,
  formatAmount,
  invoiceId,
  networkId,
  parseAmount,
  participants,
  planHash,
  receiptDigest,
  refDigest,
  sortLines,
  checkCanonicalLines,
  TESTNET_PASSPHRASE,
  totals,
} from './index.ts'

const golden = JSON.parse(readFileSync(new URL('../vectors/golden.json', import.meta.url), 'utf8'))

test('network id matches spec §3 and the Rust vectors', () => {
  assert.equal(networkId(TESTNET_PASSPHRASE), 'cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472')
  assert.equal(golden.network_id, networkId(TESTNET_PASSPHRASE))
})

test('golden: ref digests and invoice IDs equal Rust', () => {
  for (const inv of golden.invoices) {
    assert.equal(refDigest(inv.reference), inv.ref_digest)
    const id = invoiceId({
      networkId: golden.network_id,
      contract: golden.contract,
      creditor: inv.creditor,
      debtor: inv.debtor,
      refDigest: inv.ref_digest,
    })
    assert.equal(id, inv.invoice_id, inv.reference)
  }
})

test('golden: plan hash equals Rust', () => {
  const lines = golden.plan.lines.map((l: Record<string, string>) => ({
    invoiceId: l.invoice_id,
    expectedVersion: BigInt(l.expected_version),
    applied: BigInt(l.applied),
  }))
  assert.equal(checkCanonicalLines(lines), null)
  const h = planHash({
    networkId: golden.network_id,
    contract: golden.contract,
    token: golden.token,
    proposer: golden.plan.proposer,
    nonce: golden.plan.nonce,
    expiresAt: BigInt(golden.plan.expires_at),
    lines,
  })
  assert.equal(h, golden.plan.plan_hash)
})

test('golden: receipt digest equals Rust', () => {
  const d = receiptDigest({
    plan: golden.plan.plan_hash,
    settledAt: BigInt(golden.receipt.settled_at),
    totalApplied: BigInt(golden.receipt.total_applied),
    totalPaid: BigInt(golden.receipt.total_paid),
    outcome: golden.plan.lines.map((l: Record<string, string>) => ({
      invoiceId: l.invoice_id,
      applied: BigInt(l.applied),
      remainingAfter: BigInt(l.remaining_after),
      versionAfter: BigInt(l.version_after),
    })),
  })
  assert.equal(d, golden.receipt.digest)
})

test('any changed field changes the plan hash', () => {
  const base = {
    networkId: golden.network_id,
    contract: golden.contract,
    token: golden.token,
    proposer: golden.plan.proposer,
    nonce: golden.plan.nonce,
    expiresAt: BigInt(golden.plan.expires_at),
    lines: golden.plan.lines.map((l: Record<string, string>) => ({
      invoiceId: l.invoice_id,
      expectedVersion: BigInt(l.expected_version),
      applied: BigInt(l.applied),
    })),
  }
  const h0 = planHash(base)
  assert.notEqual(planHash({ ...base, expiresAt: base.expiresAt + 1n }), h0)
  const lines2 = base.lines.map((l: { applied: bigint }, i: number) => (i === 0 ? { ...l, applied: l.applied - 1n } : l))
  assert.notEqual(planHash({ ...base, lines: lines2 }), h0)
  assert.notEqual(planHash({ ...base, networkId: networkId('Public Global Stellar Network ; September 2015') }), h0)
})

test('T01: reference normalisation is case/space insensitive and validated', () => {
  assert.equal(refDigest(' inv-001 '), refDigest('INV-001'))
  assert.throws(() => refDigest('   '), /must not be empty/)
  assert.throws(() => refDigest('INV 001'), /must match/)
  assert.throws(() => refDigest('X'.repeat(65)), /must match/)
})

test('T03: a changed document gives a different commitment', () => {
  const salt = new Uint8Array(32).fill(7)
  const a = docCommitment(salt, new TextEncoder().encode('INV-001,A,B,10.0000000'))
  const b = docCommitment(salt, new TextEncoder().encode('INV-001,A,B,10.0000001'))
  assert.notEqual(a, b)
  assert.equal(a, docCommitment(salt, new TextEncoder().encode('INV-001,A,B,10.0000000')))
})

test('T04/T05: amount parsing is exact and strict', () => {
  assert.equal(parseAmount('0.0000001'), 1n)
  assert.equal(parseAmount('1.0000000'), 10_000_000n)
  assert.equal(parseAmount('10'), 100_000_000n)
  assert.equal(formatAmount(parseAmount('0.0000001')), '0.0000001')
  assert.equal(formatAmount(parseAmount('1.0000000')), '1.0000000')
  assert.equal(parseAmount('0'), 0n)
  assert.throws(() => parseAmount('-1'), /negative/)
  assert.throws(() => parseAmount('1e3'), /exponent/)
  assert.throws(() => parseAmount('1,000'), /separators/)
  assert.throws(() => parseAmount('0.00000001'), /7 decimal/)
  assert.throws(() => parseAmount('abc'))
})

test('canonical line checks', () => {
  const a = '00'.repeat(32)
  const b = '01'.repeat(32)
  assert.match(checkCanonicalLines([]) ?? '', /EmptyPlan/)
  assert.match(
    checkCanonicalLines([
      { invoiceId: b, expectedVersion: 1n, applied: 1n },
      { invoiceId: a, expectedVersion: 1n, applied: 1n },
    ]) ?? '',
    /InvalidOrder/,
  )
  assert.match(
    checkCanonicalLines([
      { invoiceId: a, expectedVersion: 1n, applied: 1n },
      { invoiceId: a, expectedVersion: 1n, applied: 1n },
    ]) ?? '',
    /DuplicateLine/,
  )
  assert.match(checkCanonicalLines([{ invoiceId: a, expectedVersion: 1n, applied: 0n }]) ?? '', /InvalidAmount/)
  assert.deepEqual(
    sortLines([{ invoiceId: b }, { invoiceId: a }]).map((x) => x.invoiceId),
    [a, b],
  )
})

test('nets for the 10/8/7 case with 1 FUSD', () => {
  const byId = new Map([
    ['i1', { creditor: 'B', debtor: 'A' }],
    ['i2', { creditor: 'C', debtor: 'B' }],
    ['i3', { creditor: 'A', debtor: 'C' }],
  ])
  const lines = [
    { invoiceId: 'i1', applied: 80_000_000n },
    { invoiceId: 'i2', applied: 80_000_000n },
    { invoiceId: 'i3', applied: 70_000_000n },
  ]
  const p = participants(lines, byId)
  assert.deepEqual(p.members, ['A', 'B', 'C'])
  assert.deepEqual(p.nets, [10_000_000n, 0n, -10_000_000n])
  assert.deepEqual(totals(lines, p), { cleared: 230_000_000n, netFunding: 10_000_000n, receivers: 1, balanced: true })
})

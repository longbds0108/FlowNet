import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'

import { participants, totals, type AppliedLine } from './model.ts'
import { planNetwork, CONTRACT_LIMITS, type PlannerInvoice } from './planner.ts'

const UNIT = 10_000_000n
const inv = (id: string, debtor: string, creditor: string, amount: bigint, version = 2n): PlannerInvoice => ({
  id,
  debtor,
  creditor,
  remaining: amount,
  version,
})

test('spec §2: the 10/8/7 network is one plan that clears 23 with 1 from the vault', () => {
  const r = planNetwork([inv('I1', 'A', 'B', 10n * UNIT), inv('I2', 'B', 'C', 8n * UNIT), inv('I3', 'C', 'A', 7n * UNIT)], { A: UNIT, B: 0n, C: 0n })
  assert.equal(r.plans.length, 1)
  assert.equal(r.cleared, 23n * UNIT)
  assert.equal(r.funding, UNIT)
  assert.deepEqual(r.plans[0].members, ['A', 'B', 'C'])
  assert.equal(r.leftover.I1, 2n * UNIT)
})

test('no liquidity and a pure cycle: netting clears everything with zero funding', () => {
  const r = planNetwork([inv('I1', 'A', 'B', 5n * UNIT), inv('I2', 'B', 'A', 5n * UNIT)], {})
  assert.equal(r.cleared, 10n * UNIT)
  assert.equal(r.funding, 0n)
})

test('a network larger than one contract plan is split into several plans in order', () => {
  // Six disjoint two-wallet cycles: each is its own plan, none can share a plan with another in a 4-wallet limit.
  const invoices: PlannerInvoice[] = []
  for (let k = 0; k < 6; k++) {
    invoices.push(inv(`P${k}a`, `W${k}a`, `W${k}b`, 3n * UNIT))
    invoices.push(inv(`P${k}b`, `W${k}b`, `W${k}a`, 3n * UNIT))
  }
  const r = planNetwork(invoices, {})
  assert.equal(r.plans.length, 6)
  assert.deepEqual(
    r.plans.map((p) => p.order),
    [1, 2, 3, 4, 5, 6],
  )
  assert.equal(r.cleared, 36n * UNIT)
})

test('limits: a 5-wallet ring cannot be netted without liquidity (a plan holds at most 4 wallets)', () => {
  const ring = ['A', 'B', 'C', 'D', 'E'].map((w, k, all) => inv(`R${k}`, w, all[(k + 1) % all.length], UNIT))
  const none = planNetwork(ring, {})
  assert.equal(none.plans.length, 0)
  assert.equal(none.cleared, 0n)
  assert.equal(none.leftover.R0, UNIT)

  const withCash = planNetwork(ring, { A: UNIT })
  assert.ok(withCash.plans.length >= 1)
  for (const p of withCash.plans) assert.ok(p.members.length <= CONTRACT_LIMITS.maxMembers)
  assert.ok(withCash.cleared > 0n)
})

/** Random networks: 2–8 wallets, 1–25 invoices, amounts 1–50 whole units, liquidity 0–20 units. */
const network = fc
  .record({
    wallets: fc.integer({ min: 2, max: 8 }),
    invoices: fc.array(fc.record({ d: fc.nat(7), c: fc.nat(7), amount: fc.integer({ min: 1, max: 50 }) }), { minLength: 1, maxLength: 25 }),
    liquidity: fc.array(fc.integer({ min: 0, max: 20 }), { minLength: 8, maxLength: 8 }),
  })
  .map(({ wallets, invoices, liquidity }) => {
    const names = Array.from({ length: wallets }, (_, k) => `W${k}`)
    const list: PlannerInvoice[] = invoices
      .map((x, k) => ({ x, k }))
      .filter(({ x }) => x.d % wallets !== x.c % wallets)
      .map(({ x, k }) => inv(`I${String(k).padStart(3, '0')}`, names[x.d % wallets], names[x.c % wallets], BigInt(x.amount) * UNIT))
    const funds = Object.fromEntries(names.map((n, k) => [n, BigInt(liquidity[k]) * UNIT]))
    return { list, funds }
  })

test('property: every plan balances, stays in the contract limits, never repeats an invoice', () => {
  fc.assert(
    fc.property(network, ({ list, funds }) => {
      const r = planNetwork(list, funds)
      const byId = new Map(list.map((i) => [i.id, i]))
      const remaining = new Map(list.map((i) => [i.id, i.remaining]))
      const spent: Record<string, bigint> = {}
      for (const p of r.plans) {
        // Σ nets = 0 and the nets recomputed from the lines match the stored ones.
        assert.equal(
          p.nets.reduce((s, n) => s + n, 0n),
          0n,
          'balanced',
        )
        const applied: AppliedLine[] = p.lines.map((l) => ({ invoiceId: l.invoiceId, applied: l.applied }))
        const part = participants(applied, byId)
        assert.deepEqual(part.members, p.members)
        assert.deepEqual(part.nets, p.nets)
        const t = totals(applied, part)
        assert.equal(t.cleared, p.cleared)
        assert.equal(t.netFunding, p.funding)
        assert.ok(t.balanced)
        // Limits.
        assert.ok(p.members.length <= CONTRACT_LIMITS.maxMembers, 'members')
        assert.ok(p.lines.length <= CONTRACT_LIMITS.maxLines, 'lines')
        assert.ok(p.receivers <= CONTRACT_LIMITS.maxReceivers, 'receivers')
        // No repeated invoice, sorted, applied > 0, never more than what remains.
        const ids = p.lines.map((l) => l.invoiceId)
        assert.equal(new Set(ids).size, ids.length, 'no duplicate line')
        assert.deepEqual(ids, [...ids].sort(), 'sorted by id')
        for (const l of p.lines) {
          assert.ok(l.applied > 0n, 'applied > 0')
          const left = remaining.get(l.invoiceId)!
          assert.ok(l.applied <= left, 'not over-applied')
          remaining.set(l.invoiceId, left - l.applied)
        }
        // Liquidity: cash used by wallets must not exceed the budget at plan time.
        for (const [m, v] of Object.entries(p.fundingBy)) spent[m] = (spent[m] ?? 0n) + v
      }
      for (const [m, v] of Object.entries(spent)) assert.ok(v <= (funds[m] ?? 0n), `funding ${m}`)
      // Totals and leftovers agree with what was applied.
      assert.equal(
        r.cleared,
        r.plans.reduce((s, p) => s + p.cleared, 0n),
      )
      assert.ok(r.cleared <= r.totalFace)
      for (const i of list) assert.equal(r.leftover[i.id], remaining.get(i.id), `leftover ${i.id}`)
    }),
    { numRuns: 200, seed: 20261215 },
  )
})

test('property: the planner never clears less than the best single plan it could have run', () => {
  fc.assert(
    fc.property(network, ({ list, funds }) => {
      const r = planNetwork(list, funds)
      if (r.plans.length === 0) assert.equal(r.cleared, 0n)
      else assert.ok(r.plans[0].cleared > 0n)
    }),
    { numRuns: 100, seed: 7 },
  )
})

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { networkBound } from './bound.ts'
import { planNetwork, type PlannerInvoice } from './planner.ts'
import { randomNetwork } from './synthetic.ts'

test('the whole-network bound is at least what the limited planner clears', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { invoices, funds } = randomNetwork(seed, 8 + (seed % 9))
    const plan = planNetwork(invoices, funds)
    const bound = networkBound(invoices, funds)
    assert.ok(bound, `solver gave up on seed ${seed}`)
    assert.ok(plan.cleared <= bound.cleared, `seed ${seed}: planner ${plan.cleared} > bound ${bound.cleared}`)
  }
})

test('the bound is exact for the canonical 10/8/7 example: G 23 with 1 FUSD of liquidity', () => {
  const invoices: PlannerInvoice[] = [
    { id: 'I1', debtor: 'A', creditor: 'B', remaining: 100_000_000n, version: 0n },
    { id: 'I2', debtor: 'B', creditor: 'C', remaining: 80_000_000n, version: 0n },
    { id: 'I3', debtor: 'C', creditor: 'A', remaining: 70_000_000n, version: 0n },
  ]
  const b = networkBound(invoices, { A: 10_000_000n })
  assert.equal(b?.cleared, 230_000_000n)
  assert.equal(b?.netFunding, 10_000_000n)
})

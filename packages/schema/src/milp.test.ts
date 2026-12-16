import { test } from 'node:test'
import assert from 'node:assert/strict'

import { bestMembers } from './milp.ts'
import { networkBound } from './bound.ts'
import { CONTRACT_LIMITS, planNetwork, type PlannerInvoice } from './planner.ts'
import { randomNetwork } from './synthetic.ts'

const UNIT = 10_000_000n
const inv = (id: string, debtor: string, creditor: string, amount: bigint): PlannerInvoice => ({ id, debtor, creditor, remaining: amount, version: 0n })

test('bestMembers: a ring of five wallets with cash only for A is planned within the limit of four wallets', () => {
  const ring = ['A', 'B', 'C', 'D', 'E'].map((w, k, all) => inv(`R${k}`, w, all[(k + 1) % all.length], UNIT))
  const members = bestMembers(ring, { A: UNIT }, ['A', 'B', 'C', 'D', 'E'], CONTRACT_LIMITS)
  assert.ok(members, 'the MILP finds a member set')
  assert.ok(members.length >= 2 && members.length <= CONTRACT_LIMITS.maxMembers)
})

test('bestMembers: nothing to clear gives null, not an empty plan', () => {
  assert.equal(bestMembers([inv('X', 'A', 'B', UNIT)], {}, ['C', 'D'], CONTRACT_LIMITS), null)
  assert.equal(bestMembers([], {}, ['A', 'B'], CONTRACT_LIMITS), null)
})

test('bestMembers: a pure two-wallet cycle is chosen with zero funds', () => {
  const cycle = [inv('X', 'A', 'B', 5n * UNIT), inv('Y', 'B', 'A', 5n * UNIT)]
  assert.deepEqual(bestMembers(cycle, {}, ['A', 'B', 'C'], CONTRACT_LIMITS), ['A', 'B'])
})

/** Every plan in the result must respect the contract rules, balance exactly and fit the budgets it was given. */
function checkInvariants(seed: number, wallets: number, mode: 'greedy' | 'milp') {
  const { invoices, funds } = randomNetwork(seed, wallets)
  const byId = new Map(invoices.map((i) => [i.id, i]))
  const budget: Record<string, bigint> = { ...funds }
  const r = planNetwork(invoices, funds, CONTRACT_LIMITS, { search: mode })
  for (const p of r.plans) {
    const where = `${mode} seed ${seed} plan ${p.order}`
    assert.ok(p.members.length <= CONTRACT_LIMITS.maxMembers, `${where}: members`)
    assert.ok(p.lines.length <= CONTRACT_LIMITS.maxLines, `${where}: lines`)
    assert.ok(p.receivers <= CONTRACT_LIMITS.maxReceivers, `${where}: receivers`)
    assert.equal(
      p.nets.reduce((s, n) => s + n, 0n),
      0n,
      `${where}: nets sum to zero`,
    )
    const net = new Map<string, bigint>()
    let cleared = 0n
    const inThisPlan = new Set<string>()
    for (const l of p.lines) {
      const row = byId.get(l.invoiceId)
      assert.ok(row, `${where}: line refers to an open invoice`)
      // An invoice may be partly settled by an earlier plan, but only once per plan.
      assert.ok(!inThisPlan.has(l.invoiceId), `${where}: invoice listed twice in one plan`)
      inThisPlan.add(l.invoiceId)
      assert.ok(l.applied > 0n && l.applied <= row.remaining, `${where}: applied within remaining`)
      cleared += l.applied
      net.set(row.debtor, (net.get(row.debtor) ?? 0n) + l.applied)
      net.set(row.creditor, (net.get(row.creditor) ?? 0n) - l.applied)
      assert.ok(p.members.includes(row.debtor) && p.members.includes(row.creditor), `${where}: both parties are members`)
    }
    assert.equal(cleared, p.cleared, `${where}: cleared is the sum of lines`)
    p.members.forEach((m, k) => assert.equal(net.get(m) ?? 0n, p.nets[k], `${where}: net of ${m}`))
    for (const m of p.members) {
      const need = p.fundingBy[m]
      assert.ok(need <= (budget[m] ?? 0n), `${where}: ${m} funded within its budget`)
      budget[m] = (budget[m] ?? 0n) - need
    }
    // Remaining amounts drop by exactly what was applied.
    for (const l of p.lines) byId.get(l.invoiceId)!.remaining -= l.applied
  }
  return r
}

test('property: every MILP plan keeps the contract rules, balances exactly and fits each wallet budget', () => {
  for (const wallets of [10, 25]) for (let seed = 1; seed <= 12; seed++) checkInvariants(seed * 7919 + wallets, wallets, 'milp')
})

test('property: the MILP-assisted planner never clears more than the whole-network bound', () => {
  for (const wallets of [10, 25]) {
    for (let seed = 1; seed <= 12; seed++) {
      const s = seed * 7919 + wallets
      const { invoices, funds } = randomNetwork(s, wallets)
      const bound = networkBound(invoices, funds)
      assert.ok(bound !== null)
      const r = planNetwork(invoices, funds, CONTRACT_LIMITS, { search: 'milp' })
      assert.ok(r.cleared <= bound.cleared, `seed ${s}: ${r.cleared} <= bound ${bound.cleared}`)
    }
  }
})

test("MILP mode: the first plan clears at least as much as greedy's first plan (greedy candidates are always included)", () => {
  for (const wallets of [10, 25]) {
    for (let seed = 1; seed <= 12; seed++) {
      const s = seed * 7919 + wallets
      const { invoices, funds } = randomNetwork(s, wallets)
      const g = planNetwork(invoices, funds)
      const m = planNetwork(invoices, funds, CONTRACT_LIMITS, { search: 'milp' })
      const g1 = g.plans[0]?.cleared ?? 0n
      const m1 = m.plans[0]?.cleared ?? 0n
      assert.ok(m1 >= g1, `seed ${s}: first plan milp ${m1} >= greedy ${g1}`)
    }
  }
  // Totals are not asserted: an early larger plan can leave less for later plans.
})

test('MILP is skipped (null) when amounts stay large after scaling, so the LP never gets a badly scaled model', () => {
  // Odd amounts: the common unit is 1, so the scaled values are the raw 10^-7 units.
  const odd = [inv('X', 'A', 'B', 12_345_677n), inv('Y', 'B', 'A', 9_876_543n)]
  assert.equal(bestMembers(odd, { A: 1n }, ['A', 'B'], CONTRACT_LIMITS), null)
  // The planner still works on that network through the greedy candidates.
  const r = planNetwork(odd, { A: 1n }, CONTRACT_LIMITS, { search: 'milp' })
  assert.ok(r.cleared >= 0n)
})

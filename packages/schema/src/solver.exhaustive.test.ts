/**
 * Brute-force oracle for the bigint solver: on small random graphs, the
 * solver's (G, L) must equal the best (G, L) found by trying every integer
 * vector x. Ported from the former web-only copy of the solver.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { checkPlan, solve, SolverError } from './solver.ts'

test('rejects invalid plans: fractional, over-cap, negative and self-loop', () => {
  for (const t of [-1n, 3n, 4n]) {
    assert.throws(() => checkPlan([['a', 'b', 3n]], { a: 1n, b: 0n }, [t]), SolverError)
  }
  assert.throws(() => checkPlan([['a', 'a', 3n]], { a: 1n, b: 0n }, [1n]), SolverError)
})

test('agrees with exhaustive search on 300 random graphs (maximise G, then minimise L)', () => {
  // Small deterministic LCG; an independent sample of the same distribution as the Python oracle.
  let s = 20261215
  const rnd = (n: number) => {
    s = (s * 1103515245 + 12345) % 2147483648
    return s % n
  }
  const names = ['A', 'B', 'C', 'D']
  for (let n = 0; n < 300; n++) {
    const funds = Object.fromEntries(names.map((k) => [k, BigInt(rnd(4))]))
    const rows = Array.from({ length: 1 + rnd(5) }, () => {
      const a = names[rnd(4)]
      let b = names[rnd(4)]
      while (b === a) b = names[rnd(4)]
      return [a, b, BigInt(1 + rnd(3))] as const
    })
    let best: [bigint, bigint] = [0n, -1n]
    const x = rows.map(() => 0n)
    const walk = (i: number) => {
      if (i === rows.length) {
        const bal: Record<string, bigint> = Object.fromEntries(names.map((k) => [k, 0n]))
        rows.forEach(([a, b], j) => {
          bal[a] += x[j]
          bal[b] -= x[j]
        })
        if (names.every((k) => bal[k] <= funds[k])) {
          const g = x.reduce((p, q) => p + q, 0n)
          const l = names.reduce((p, k) => p + (bal[k] > 0n ? bal[k] : 0n), 0n)
          if (g > best[0] || (g === best[0] && (best[1] < 0n || l < best[1]))) best = [g, l]
        }
        return
      }
      for (let t = 0n; t <= rows[i][2]; t++) {
        x[i] = t
        walk(i + 1)
      }
    }
    walk(0)
    const out = solve(rows, funds)
    assert.deepEqual([out.cleared, out.netFunding], best, `case ${n}`)
  }
})

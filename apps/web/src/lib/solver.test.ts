import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { check, solve, SolverError, type Invoice } from './solver'
import { runScenario, LIQUIDITY_MAX, LIQUIDITY_STEP } from '../data/settlementExample'

const root = new URL('../../../../', import.meta.url)
const demo: { id: string; invoices: Invoice[]; funds: Record<string, number>; expected: [number, number] }[] =
  JSON.parse(readFileSync(new URL('demo.json', root), 'utf8'))
const pythonResults: Record<string, { cleared: number; net_funding: number; net_debit: Record<string, number>; applied: number[]; residual: number[] }> =
  Object.fromEntries(
    readFileSync(new URL('demo-results.jsonl', root), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
      .map((o) => [o.case, o]),
  )

describe('TypeScript port of solver.py', () => {
  it('matches demo.json expectations', () => {
    for (const c of demo) {
      const out = solve(c.invoices, c.funds)
      expect([out.cleared, out.netFunding]).toEqual(c.expected)
    }
  })

  it('reproduces demo-results.jsonl vector for vector', () => {
    for (const c of demo) {
      const out = solve(c.invoices, c.funds)
      const py = pythonResults[c.id]
      expect(out.applied).toEqual(py.applied)
      expect(out.residual).toEqual(py.residual)
      expect(out.netDebit).toEqual(py.net_debit)
      expect(out.netFunding).toBe(py.net_funding)
    }
  })

  it('rejects invalid plans like test_invalid', () => {
    for (const t of [-1, 0.1, 2, 3]) {
      expect(() => check([['a', 'b', 2]], { a: 1, b: 0 }, [t])).toThrow(SolverError)
    }
  })

  it('agrees with exhaustive search on 300 random graphs (G, then −L)', () => {
    // Small deterministic LCG; the Python oracle uses its own seed, so this is an
    // independent sample of the same distribution, not a replay.
    let s = 20261215
    const rnd = (n: number) => {
      s = (s * 1103515245 + 12345) % 2147483648
      return s % n
    }
    const names = ['A', 'B', 'C', 'D']
    for (let n = 0; n < 300; n++) {
      const funds = Object.fromEntries(names.map((k) => [k, rnd(4)]))
      const rows: Invoice[] = Array.from({ length: 1 + rnd(5) }, () => {
        const a = names[rnd(4)]
        let b = names[rnd(4)]
        while (b === a) b = names[rnd(4)]
        return [a, b, 1 + rnd(3)]
      })
      // [G, L]: maximise G, then minimise L. x = 0 is always feasible.
      let best: [number, number] = [0, Infinity]
      const x = rows.map(() => 0)
      const walk = (i: number) => {
        if (i === rows.length) {
          const bal: Record<string, number> = Object.fromEntries(names.map((k) => [k, 0]))
          rows.forEach(([a, b], j) => {
            bal[a] += x[j]
            bal[b] -= x[j]
          })
          if (names.every((k) => bal[k] <= funds[k])) {
            const g = x.reduce((p, q) => p + q, 0)
            const l = names.reduce((p, k) => p + Math.max(0, bal[k]), 0)
            if (g > best[0] || (g === best[0] && l < best[1])) best = [g, l]
          }
          return
        }
        for (let t = 0; t <= rows[i][2]; t++) {
          x[i] = t
          walk(i + 1)
        }
      }
      walk(0)
      const out = solve(rows, funds)
      expect([out.cleared, out.netFunding]).toEqual(best)
    }
  })
})

describe('landing simulator scenario', () => {
  it('returns the five canonical results from the spec (§2)', () => {
    const table: [number, number, number, number][] = [
      [0, 21000, 4000, 84],
      [500, 22000, 3000, 88],
      [1000, 23000, 2000, 92],
      [2000, 24000, 1000, 96],
      [3000, 25000, 0, 100],
    ]
    for (const [liq, cleared, remaining, pct] of table) {
      const r = runScenario(liq)
      expect(r.cleared).toBe(cleared)
      expect(r.remaining).toBe(remaining)
      expect(r.clearedPct).toBe(pct)
    }
  })

  it('matches the closed form for every slider stop', () => {
    for (let liq = 0; liq <= LIQUIDITY_MAX; liq += LIQUIDITY_STEP) {
      const x1 = Math.min(10000, 7000 + liq)
      const x2 = Math.min(8000, x1)
      const r = runScenario(liq)
      expect(r.applied).toEqual([x1, x2, 7000])
      // Net flows always balance to zero.
      expect(Object.values(r.netDebit).reduce((a, b) => a + b, 0)).toBe(0)
    }
  })
})

import { describe, expect, it } from 'vitest'

import { LIQUIDITY_MAX, LIQUIDITY_STEP, runScenario } from './settlementExample'

describe('landing simulator scenario (spec §2, shared solver)', () => {
  it('returns the five canonical results', () => {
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

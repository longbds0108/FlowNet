import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { benchmarkCases, methods } from './benchmark'

it('benchmark.ts mirrors /comparison.csv exactly', () => {
  const csv = readFileSync(new URL('../../../../tools/reference/comparison.csv', import.meta.url), 'utf8')
    .trim()
    .split(/\r?\n/)
  expect(csv[0]).toBe('case,method,cleared,residual,net_debit_total,payment_volume_excluding_deposits')
  const fromCsv = new Map(
    csv.slice(1).map((line) => {
      const [c, m, ...nums] = line.split(',')
      return [`${c}|${m}`, nums.map(Number)]
    }),
  )
  let compared = 0
  for (const c of benchmarkCases) {
    for (const m of methods) {
      const row = c.rows[m.id]
      expect([row.cleared, row.residual, row.netDebitTotal, row.paymentVolume]).toEqual(fromCsv.get(`${c.id}|${m.id}`))
      compared++
    }
  }
  expect(compared).toBe(20)
})

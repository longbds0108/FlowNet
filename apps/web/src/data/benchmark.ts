/**
 * Rows copied from /comparison.csv (output of compare.py, local run on
 * synthetic data). A test in benchmark.test.ts fails if the two drift apart.
 * Columns: cleared, residual, net_debit_total, payment_volume_excluding_deposits.
 */

export type MethodId = 'sequential' | 'bilateral_then_sequential' | 'all_or_nothing' | 'adaptive'

export interface Method {
  id: MethodId
  label: string
  short: string
  description: string
}

export const methods: readonly Method[] = [
  {
    id: 'sequential',
    label: 'Sequential Payment',
    short: 'Sequential',
    description: 'Pays invoices in input order, reusing received cash until nothing more can move.',
  },
  {
    id: 'bilateral_then_sequential',
    label: 'Bilateral Netting + Sequential',
    short: 'Bilateral + Sequential',
    description: 'Offsets each pair of mutual invoices first, then pays sequentially.',
  },
  {
    id: 'all_or_nothing',
    label: 'All-or-Nothing Settlement',
    short: 'All-or-Nothing',
    description: 'Executes only when every participant can fully fund its net position.',
  },
  {
    id: 'adaptive',
    label: 'FlowNet Adaptive Settlement',
    short: 'FlowNet Adaptive',
    description: 'Reference solver: maximises value cleared, then minimises money moved.',
  },
]

export interface BenchmarkRow {
  cleared: number
  residual: number
  netDebitTotal: number
  paymentVolume: number
}

export type CaseId = 'A-0' | 'A-500' | 'A-1000' | 'A-2000' | 'A-3000'

export interface BenchmarkCase {
  id: CaseId
  liquidity: number
  rows: Record<MethodId, BenchmarkRow>
}

const r = (cleared: number, residual: number, netDebitTotal: number, paymentVolume: number): BenchmarkRow => ({
  cleared,
  residual,
  netDebitTotal,
  paymentVolume,
})

export const benchmarkCases: readonly BenchmarkCase[] = [
  {
    id: 'A-0',
    liquidity: 0,
    rows: {
      sequential: r(0, 25000, 0, 0),
      bilateral_then_sequential: r(0, 25000, 0, 0),
      all_or_nothing: r(0, 25000, 0, 0),
      adaptive: r(21000, 4000, 0, 0),
    },
  },
  {
    id: 'A-500',
    liquidity: 500,
    rows: {
      sequential: r(22000, 3000, 500, 22000),
      bilateral_then_sequential: r(22000, 3000, 500, 22000),
      all_or_nothing: r(0, 25000, 0, 0),
      adaptive: r(22000, 3000, 500, 500),
    },
  },
  {
    id: 'A-1000',
    liquidity: 1000,
    rows: {
      sequential: r(23000, 2000, 1000, 23000),
      bilateral_then_sequential: r(23000, 2000, 1000, 23000),
      all_or_nothing: r(0, 25000, 0, 0),
      adaptive: r(23000, 2000, 1000, 1000),
    },
  },
  {
    id: 'A-2000',
    liquidity: 2000,
    rows: {
      sequential: r(24000, 1000, 2000, 24000),
      bilateral_then_sequential: r(24000, 1000, 2000, 24000),
      all_or_nothing: r(0, 25000, 0, 0),
      adaptive: r(24000, 1000, 2000, 2000),
    },
  },
  {
    id: 'A-3000',
    liquidity: 3000,
    rows: {
      sequential: r(25000, 0, 3000, 25000),
      bilateral_then_sequential: r(25000, 0, 3000, 25000),
      all_or_nothing: r(25000, 0, 3000, 3000),
      adaptive: r(25000, 0, 3000, 3000),
    },
  },
]

export type MetricId = 'cleared' | 'paymentVolume' | 'residual'

export const metrics: readonly { id: MetricId; label: string; better: 'higher' | 'lower'; note: string }[] = [
  {
    id: 'cleared',
    label: 'Obligations cleared',
    better: 'higher',
    note: 'Invoice face value reduced. Higher is better.',
  },
  {
    id: 'paymentVolume',
    label: 'Payment volume',
    better: 'lower',
    note: 'Sum of payouts, excluding vault deposits. Lower means less money moved for the same result.',
  },
  {
    id: 'residual',
    label: 'Remaining debt',
    better: 'lower',
    note: 'Invoice value still outstanding after the run. Lower is better.',
  },
]

/**
 * Planner benchmark on seeded synthetic networks. Every number written comes
 * from this run on this machine: nothing is copied from elsewhere.
 *
 *   node scripts/benchmark-planner.ts            # 20 networks per size, sizes 10/25/50/100
 *   node scripts/benchmark-planner.ts --seeds 5  # quicker
 *
 * For each network it records the planner's cleared value G, the whole-network
 * bound from the exact solver, the number of plans, and the time both take.
 * Output: docs/benchmark-planner.json and docs/benchmark-planner.md.
 */
import { writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'

import { networkBound, planNetwork, randomNetwork } from '../packages/schema/src/index.ts'
import { arg, ROOT } from './lib/env.ts'

const SIZES = [10, 25, 50, 100]
const SEEDS = Number(arg('seeds', '20'))

const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]
}
const round = (x: number | null, d = 2) => (x === null ? null : Number(x.toFixed(d)))

interface Row {
  size: number
  seed: number
  invoices: number
  plans: number
  planner_cleared: string
  bound_cleared: string | null
  ratio: number | null
  plan_ms: number
  bound_ms: number
}

const rows: Row[] = []
for (const size of SIZES) {
  for (let s = 1; s <= SEEDS; s++) {
    const seed = size * 1000 + s
    const { invoices, funds } = randomNetwork(seed, size)
    const t0 = performance.now()
    const plan = planNetwork(invoices, funds)
    const t1 = performance.now()
    const bound = networkBound(invoices, funds)
    const t2 = performance.now()
    const ratio = bound && bound.cleared > 0n ? Number(plan.cleared) / Number(bound.cleared) : null
    rows.push({
      size,
      seed,
      invoices: invoices.length,
      plans: plan.plans.length,
      planner_cleared: plan.cleared.toString(),
      bound_cleared: bound ? bound.cleared.toString() : null,
      ratio,
      plan_ms: t1 - t0,
      bound_ms: t2 - t1,
    })
    console.log(`n=${size} seed=${seed}: plans=${plan.plans.length} G=${plan.cleared} bound=${bound?.cleared ?? 'unknown'} ratio=${ratio?.toFixed(3) ?? '-'}`)
  }
}

const summary = SIZES.map((size) => {
  const rs = rows.filter((r) => r.size === size)
  const ratios = rs.map((r) => r.ratio).filter((x): x is number => x !== null)
  return {
    wallets: size,
    networks: rs.length,
    invoices_mean: round(rs.reduce((a, r) => a + r.invoices, 0) / rs.length, 1),
    plans_mean: round(rs.reduce((a, r) => a + r.plans, 0) / rs.length, 1),
    ratio_mean: round(ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : null, 3),
    ratio_min: round(pct(ratios, 0), 3),
    networks_with_ratio_1: ratios.filter((x) => x >= 0.9999).length,
    networks_without_bound: rs.filter((r) => r.bound_cleared === null).length,
    plan_ms_p50: round(pct(rs.map((r) => r.plan_ms), 50), 1),
    plan_ms_p95: round(pct(rs.map((r) => r.plan_ms), 95), 1),
    bound_ms_p50: round(pct(rs.map((r) => r.bound_ms), 50), 1),
    bound_ms_p95: round(pct(rs.map((r) => r.bound_ms), 95), 1),
  }
})

const machine = { node: process.version, platform: `${os.platform()} ${os.arch()}`, cpu: os.cpus()[0]?.model ?? 'unknown', cores: os.cpus().length }
const out = { generated_utc: new Date().toISOString(), seeds_per_size: SEEDS, sizes: SIZES, machine, summary, rows }
writeFileSync(path.join(ROOT, 'docs/benchmark-planner.json'), JSON.stringify(out, null, 2) + '\n')

const table = [
  '| Wallets | Networks | Invoices (mean) | Plans (mean) | G / bound (mean) | G / bound (min) | Networks at 100% | Plan time p50 / p95 (ms) | Bound time p50 / p95 (ms) |',
  '|---|---|---|---|---|---|---|---|---|',
  ...summary.map(
    (s) =>
      `| ${s.wallets} | ${s.networks} | ${s.invoices_mean} | ${s.plans_mean} | ${s.ratio_mean ?? '-'} | ${s.ratio_min ?? '-'} | ${s.networks_with_ratio_1} | ${s.plan_ms_p50} / ${s.plan_ms_p95} | ${s.bound_ms_p50} / ${s.bound_ms_p95} |`,
  ),
]
const md = [
  '# Planner benchmark',
  '',
  `Generated ${out.generated_utc} by \`scripts/benchmark-planner.ts\`. Seeded synthetic networks (seed = size × 1000 + index), ${SEEDS} per size.`,
  '',
  `Machine: ${machine.cpu}, ${machine.cores} cores, ${machine.platform}, Node ${machine.node}.`,
  '',
  '**What the numbers mean.** The bound is the exact solver run once on the whole network with no contract limits. Any set of plans is a feasible solution of that problem, so G / bound can never be above 1. A value below 1 is the cost of the contract limits (4 wallets, 6 lines per plan) and of the greedy choice. The bound is not the cost of an optimal split, which this benchmark does not compute.',
  '',
  ...table,
  '',
  'Times are wall-clock milliseconds in this run. They are not a claim about other machines or browsers.',
  '',
  'Reproduce: `node scripts/benchmark-planner.ts`. Raw rows are in `docs/benchmark-planner.json`.',
  '',
]
writeFileSync(path.join(ROOT, 'docs/benchmark-planner.md'), md.join('\n'))
console.log(table.join('\n'))

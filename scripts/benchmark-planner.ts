/**
 * Planner benchmark on seeded synthetic networks. Every number written comes
 * from this run on this machine: nothing is copied from elsewhere.
 *
 *   node scripts/benchmark-planner.ts            # 20 networks per size, sizes 10/25/50/100
 *   node scripts/benchmark-planner.ts --seeds 5  # quicker
 *
 * For each network it records the greedy planner's cleared value G, the MILP-assisted
 * planner's G (search: 'milp'), the whole-network bound from the exact solver, the number
 * of plans, and the time each takes. Both planners run on the same networks.
 * Output: docs/benchmark-planner.json and docs/benchmark-planner.md (or --out DIR).
 */
import { writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'

import { networkBound, planNetwork, randomNetwork } from '../packages/schema/src/index.ts'
import { arg, ROOT } from './lib/env.ts'

const SIZES = [10, 25, 50, 100]
const SEEDS = Number(arg('seeds', '20'))
const OUT_DIR = arg('out', path.join(ROOT, 'docs')) ?? path.join(ROOT, 'docs')

const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]
}
const round = (x: number | null, d = 2) => (x === null ? null : Number(x.toFixed(d)))
const mean = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

interface Row {
  size: number
  seed: number
  invoices: number
  plans: number
  planner_cleared: string
  milp_plans: number
  milp_cleared: string
  bound_cleared: string | null
  ratio: number | null
  milp_ratio: number | null
  plan_ms: number
  milp_ms: number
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
    const milp = planNetwork(invoices, funds, undefined, { search: 'milp' })
    const t2 = performance.now()
    const bound = networkBound(invoices, funds)
    const t3 = performance.now()
    const ratio = bound && bound.cleared > 0n ? Number(plan.cleared) / Number(bound.cleared) : null
    const milpRatio = bound && bound.cleared > 0n ? Number(milp.cleared) / Number(bound.cleared) : null
    rows.push({
      size,
      seed,
      invoices: invoices.length,
      plans: plan.plans.length,
      planner_cleared: plan.cleared.toString(),
      milp_plans: milp.plans.length,
      milp_cleared: milp.cleared.toString(),
      bound_cleared: bound ? bound.cleared.toString() : null,
      ratio,
      milp_ratio: milpRatio,
      plan_ms: t1 - t0,
      milp_ms: t2 - t1,
      bound_ms: t3 - t2,
    })
    console.log(
      `n=${size} seed=${seed}: greedy G=${plan.cleared} (${plan.plans.length} plans) milp G=${milp.cleared} (${milp.plans.length}) bound=${bound?.cleared ?? 'unknown'}`,
    )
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
    milp_ratio_mean: round(mean(rs.map((r) => r.milp_ratio)), 3),
    milp_ratio_min: round(
      pct(
        rs.map((r) => r.milp_ratio).filter((x): x is number => x !== null),
        0,
      ),
      3,
    ),
    milp_better_than_greedy: rs.filter((r) => r.milp_ratio !== null && r.ratio !== null && r.milp_ratio > r.ratio + 1e-12).length,
    milp_worse_than_greedy: rs.filter((r) => r.milp_ratio !== null && r.ratio !== null && r.milp_ratio < r.ratio - 1e-12).length,
    plan_ms_p50: round(
      pct(
        rs.map((r) => r.plan_ms),
        50,
      ),
      1,
    ),
    plan_ms_p95: round(
      pct(
        rs.map((r) => r.plan_ms),
        95,
      ),
      1,
    ),
    milp_ms_p50: round(
      pct(
        rs.map((r) => r.milp_ms),
        50,
      ),
      1,
    ),
    milp_ms_p95: round(
      pct(
        rs.map((r) => r.milp_ms),
        95,
      ),
      1,
    ),
    bound_ms_p50: round(
      pct(
        rs.map((r) => r.bound_ms),
        50,
      ),
      1,
    ),
    bound_ms_p95: round(
      pct(
        rs.map((r) => r.bound_ms),
        95,
      ),
      1,
    ),
  }
})

const machine = { node: process.version, platform: `${os.platform()} ${os.arch()}`, cpu: os.cpus()[0]?.model ?? 'unknown', cores: os.cpus().length }
const out = { generated_utc: new Date().toISOString(), seeds_per_size: SEEDS, sizes: SIZES, machine, summary, rows }
writeFileSync(path.join(OUT_DIR, 'benchmark-planner.json'), JSON.stringify(out, null, 2) + '\n')

const table = [
  '| Wallets | Networks | Invoices (mean) | Greedy plans (mean) | Greedy G / bound (mean) | Greedy G / bound (min) | Greedy at 100% | MILP G / bound (mean) | MILP better / worse | Greedy time p50 / p95 (ms) | MILP time p50 / p95 (ms) | Bound time p50 / p95 (ms) |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|',
  ...summary.map(
    (s) =>
      `| ${s.wallets} | ${s.networks} | ${s.invoices_mean} | ${s.plans_mean} | ${s.ratio_mean ?? '-'} | ${s.ratio_min ?? '-'} | ${s.networks_with_ratio_1} | ${s.milp_ratio_mean ?? '-'} | ${s.milp_better_than_greedy} / ${s.milp_worse_than_greedy} | ${s.plan_ms_p50} / ${s.plan_ms_p95} | ${s.milp_ms_p50} / ${s.milp_ms_p95} | ${s.bound_ms_p50} / ${s.bound_ms_p95} |`,
  ),
]
const md = [
  '# Planner benchmark',
  '',
  `Generated ${out.generated_utc} by \`scripts/benchmark-planner.ts\`. Seeded synthetic networks (seed = size × 1000 + index), ${SEEDS} per size.`,
  '',
  `Machine: ${machine.cpu}, ${machine.cores} cores, ${machine.platform}, Node ${machine.node}.`,
  '',
  "**What the numbers mean.** The bound is the exact solver run once on the whole network with no contract limits. Any set of plans is a feasible solution of that problem, so G / bound can never be above 1. A value below 1 is the cost of the contract limits (4 wallets, 6 lines per plan) and of the choice of plans. The bound is not the cost of an optimal split, which this benchmark does not compute. The MILP column uses search: 'milp' (MILP-proposed member sets for the best-connected seeds, each solved exactly); it is compared to the greedy column on the same networks. 'MILP better / worse' counts networks where its total G is higher or lower. Lower happens because plans are chosen one at a time: a larger first plan can leave less for later plans, so the first plan is never worse but the total can be.",
  '',
  ...table,
  '',
  'Times are wall-clock milliseconds in this run. They are not a claim about other machines or browsers.',
  '',
  'Reproduce: `node scripts/benchmark-planner.ts`. Raw rows are in `docs/benchmark-planner.json`.',
  '',
]
writeFileSync(path.join(OUT_DIR, 'benchmark-planner.md'), md.join('\n'))
console.log(table.join('\n'))

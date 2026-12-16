/**
 * Solver parity: the TypeScript solver (packages/schema, used by the app, the
 * planner and the verifier) and the Python reference (solver.py, through
 * services/solver/worker.py) must agree exactly on every seeded network:
 * cleared value, net funding, applied and residual per invoice, and net debit per wallet.
 * Any difference exits 1 and is printed.
 *
 *   node scripts/solver-parity.ts                 # 20 networks per size, sizes 4–12 wallets
 *   node scripts/solver-parity.ts --seeds 5       # quicker
 *
 * Output: docs/solver-parity.json. Requires python3 (3.12 in CI).
 */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { randomNetwork, SolverError, solve, type Row } from '../packages/schema/src/index.ts'
import { arg, ROOT } from './lib/env.ts'

const SIZES = [4, 6, 8, 10, 12]
const SEEDS = Number(arg('seeds', '20'))
const PYTHON = arg('python', 'python3') ?? 'python3'
const WORKER = path.join(ROOT, 'services/solver/worker.py')

interface PyResult {
  cleared: string
  net_funding: string
  applied: string[]
  residual: string[]
  net_debit: Record<string, string>
}

function runPython(rows: Row[], funds: Record<string, bigint>): PyResult {
  const input = {
    invoices: rows.map(([d, c, a]) => [d, c, a.toString()]),
    funds: Object.fromEntries(Object.entries(funds).map(([w, v]) => [w, v.toString()])),
  }
  const out = execFileSync(PYTHON, [WORKER], { input: JSON.stringify(input), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return JSON.parse(out) as PyResult
}

interface Case {
  size: number
  seed: number
  invoices: number
  status: 'match' | 'mismatch' | 'both_refused' | 'error'
  detail: string
}

const cases: Case[] = []
let mismatches = 0
for (const size of SIZES) {
  for (let s = 1; s <= SEEDS; s++) {
    const seed = size * 1000 + s
    const { invoices, funds } = randomNetwork(seed, size)
    const rows: Row[] = invoices.map((i) => [i.debtor, i.creditor, i.remaining] as const)
    const wallets = new Set(rows.flatMap(([d, c]) => [d, c]))
    const full: Record<string, bigint> = {}
    for (const w of wallets) full[w] = funds[w] ?? 0n

    let ts: ReturnType<typeof solve> | null = null
    let tsError: string | null = null
    try {
      ts = solve(rows, full)
    } catch (e) {
      tsError = e instanceof SolverError ? e.message : String(e)
    }
    let py: PyResult | null = null
    let pyError: string | null = null
    try {
      py = runPython(rows, full)
    } catch (e) {
      pyError = e instanceof Error ? e.message.split('\n')[0] : String(e)
    }

    let status: Case['status'] = 'match'
    let detail = ''
    if (ts === null && py === null) {
      status = 'both_refused'
      detail = `TypeScript: ${tsError}; Python: ${pyError}`
    } else if (ts === null || py === null) {
      status = 'error'
      detail = ts === null ? `only TypeScript refused: ${tsError}` : `only Python failed: ${pyError}`
    } else {
      const diffs: string[] = []
      if (ts.cleared.toString() !== py.cleared) diffs.push(`cleared ${ts.cleared} vs ${py.cleared}`)
      if (ts.netFunding.toString() !== py.net_funding) diffs.push(`net funding ${ts.netFunding} vs ${py.net_funding}`)
      ts.applied.forEach((x, k) => {
        if (x.toString() !== py.applied[k]) diffs.push(`applied[${k}] ${x} vs ${py.applied[k]}`)
      })
      ts.residual.forEach((x, k) => {
        if (x.toString() !== py.residual[k]) diffs.push(`residual[${k}] ${x} vs ${py.residual[k]}`)
      })
      for (const [w, v] of Object.entries(ts.netDebit)) {
        if (v.toString() !== (py.net_debit[w] ?? '0')) diffs.push(`net debit ${w} ${v} vs ${py.net_debit[w] ?? '0'}`)
      }
      if (diffs.length) {
        status = 'mismatch'
        detail = diffs.slice(0, 5).join('; ')
        mismatches++
      }
    }
    cases.push({ size, seed, invoices: rows.length, status, detail })
  }
}

const count = (st: Case['status']) => cases.filter((c) => c.status === st).length
const summary = {
  networks: cases.length,
  match: count('match'),
  both_refused: count('both_refused'),
  mismatch: count('mismatch'),
  error: count('error'),
}
const out = {
  generated_utc: new Date().toISOString(),
  sizes: SIZES,
  seeds_per_size: SEEDS,
  python: PYTHON,
  machine: { node: process.version, platform: `${os.platform()} ${os.arch()}` },
  summary,
  mismatches: cases.filter((c) => c.status !== 'match' && c.status !== 'both_refused'),
}
writeFileSync(path.join(ROOT, 'docs/solver-parity.json'), JSON.stringify(out, null, 2) + '\n')
console.log(JSON.stringify(summary))
if (mismatches > 0 || summary.error > 0) {
  for (const c of out.mismatches) console.error(`n=${c.size} seed=${c.seed}: ${c.status} ${c.detail}`)
  process.exit(1)
}

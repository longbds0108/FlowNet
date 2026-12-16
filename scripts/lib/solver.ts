/** Runs the Python reference solver worker (services/solver/worker.py). */
import { execFileSync } from 'node:child_process'
import path from 'node:path'

import { ROOT } from './env.ts'

export interface SolverOutput {
  solver_version: string
  cleared: string
  net_funding: string
  applied: string[]
  residual: string[]
  net_debit: Record<string, string>
}

export function solve(invoices: [debtor: string, creditor: string, remaining: bigint][], funds: Record<string, bigint>): SolverOutput {
  const input = JSON.stringify({
    invoices: invoices.map(([d, c, r]) => [d, c, r.toString()]),
    funds: Object.fromEntries(Object.entries(funds).map(([k, v]) => [k, v.toString()])),
  })
  const out = execFileSync('python3', [path.join(ROOT, 'services/solver/worker.py')], { input, encoding: 'utf8' })
  return JSON.parse(out) as SolverOutput
}

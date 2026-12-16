// Subpath import: the pure solver only, so the landing page does not load the Stellar SDK.
import { solve as solveExact } from '@flownet/schema/solver'

/** Net result in whole FUSD (the landing example uses whole units, so the bigint solver is exact). */
export interface SolveResult {
  /** G: total invoice value reduced. */
  cleared: number
  /** L: sum of positive net debits, i.e. money that actually leaves wallets. */
  netFunding: number
  /** d[i]: outflow − inflow. Positive pays, negative receives. */
  netDebit: Record<string, number>
  /** x[e]: amount applied to each invoice, in input order. */
  applied: number[]
  /** r[e] − x[e]. */
  residual: number[]
}

type Invoice = readonly [debtor: string, creditor: string, amount: number]

/**
 * Runs the one shared solver (packages/schema, bigint) on whole-unit amounts.
 * Converting integers to bigint and back loses nothing.
 */
export function solve(rows: readonly Invoice[], funds: Readonly<Record<string, number>>): SolveResult {
  const out = solveExact(
    rows.map(([debtor, creditor, amount]) => [debtor, creditor, BigInt(amount)] as const),
    Object.fromEntries(Object.entries(funds).map(([k, v]) => [k, BigInt(v)])),
  )
  return {
    cleared: Number(out.cleared),
    netFunding: Number(out.netFunding),
    netDebit: Object.fromEntries(Object.entries(out.netDebit).map(([k, v]) => [k, Number(v)])),
    applied: out.applied.map(Number),
    residual: out.residual.map(Number),
  }
}

/**
 * The canonical three-party scenario from FlowNet_2.0_MVP.md §2.
 * I1: A owes B 10,000 · I2: B owes C 8,000 · I3: C owes A 7,000.
 * Only A can add liquidity; B and C deposit nothing. Units are whole FUSD.
 */

export type CompanyId = 'A' | 'B' | 'C'

export interface Company {
  id: CompanyId
  name: string
  role: string
}

export const companies: readonly Company[] = [
  { id: 'A', name: 'Company A', role: 'Creative agency' },
  { id: 'B', name: 'Company B', role: 'Design studio' },
  { id: 'C', name: 'Company C', role: 'Service provider' },
]

export interface ExampleInvoice {
  id: string
  ref: string
  debtor: CompanyId
  creditor: CompanyId
  amount: number
}

export const exampleInvoices: readonly ExampleInvoice[] = [
  { id: 'I1', ref: 'INV-001', debtor: 'A', creditor: 'B', amount: 10_000 },
  { id: 'I2', ref: 'INV-002', debtor: 'B', creditor: 'C', amount: 8_000 },
  { id: 'I3', ref: 'INV-003', debtor: 'C', creditor: 'A', amount: 7_000 },
]

export const totalObligations = exampleInvoices.reduce((s, i) => s + i.amount, 0)

const rows: Invoice[] = exampleInvoices.map((i) => [i.debtor, i.creditor, i.amount])

export const LIQUIDITY_MIN = 0
export const LIQUIDITY_MAX = 3_000
export const LIQUIDITY_STEP = 100
export const LIQUIDITY_DEFAULT = 1_000
export const LIQUIDITY_PRESETS = [0, 500, 1_000, 2_000, 3_000] as const

export interface ScenarioResult extends SolveResult {
  liquidity: number
  remaining: number
  /** Share of total face value cleared, 0–100. Not a saving, not a return. */
  clearedPct: number
}

const cache = new Map<number, ScenarioResult>()

/** Runs the reference solver with A funding `liquidity` FUSD and B, C funding 0. */
export function runScenario(liquidity: number): ScenarioResult {
  const hit = cache.get(liquidity)
  if (hit) return hit
  const out = solve(rows, { A: liquidity, B: 0, C: 0 })
  const result: ScenarioResult = {
    ...out,
    liquidity,
    remaining: totalObligations - out.cleared,
    clearedPct: (out.cleared / totalObligations) * 100,
  }
  cache.set(liquidity, result)
  return result
}

/** The 1,000 FUSD case used by the hero artwork. */
export const heroScenario = runScenario(LIQUIDITY_DEFAULT)

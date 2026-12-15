import { solve, type Invoice, type SolveResult } from '../lib/solver'

/**
 * The canonical three-party scenario from FlowNet_2.0_MVP.md §2.
 * I1: A owes B 10,000 · I2: B owes C 8,000 · I3: C owes A 7,000.
 * Only A can add liquidity; B and C deposit nothing. Units are whole USDC.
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

/** Runs the reference solver with A funding `liquidity` USDC and B, C funding 0. */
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

/** The 1,000 USDC case used by the hero artwork. */
export const heroScenario = runScenario(LIQUIDITY_DEFAULT)

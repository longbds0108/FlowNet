/**
 * Upper bound for the group planner: the exact solver run once on the whole
 * network, with no contract limits. Any set of plans that the planner returns
 * is a feasible solution of that problem, so its total cleared value can never
 * be larger. The gap between the two is therefore an honest measure of how
 * much the limits and the greedy choice cost. It is not a claim that the
 * planner's plans are optimal.
 */
import { solve, type Row } from './solver.ts'
import type { PlannerInvoice } from './planner.ts'

export interface NetworkBound {
  /** Largest value any set of plans can clear, ignoring contract limits. */
  cleared: bigint
  /** Least liquidity needed for that value. */
  netFunding: bigint
}

/** Returns null when the solver gives up (its iteration cap), so the caller reports it as unknown. */
export function networkBound(invoices: readonly PlannerInvoice[], funds: Readonly<Record<string, bigint>>): NetworkBound | null {
  const open = invoices.filter((i) => i.remaining > 0n && i.debtor !== i.creditor)
  const rows: Row[] = open.map((i) => [i.debtor, i.creditor, i.remaining])
  // The solver needs an entry for every wallet; a wallet without liquidity is 0.
  const wallets = new Set(open.flatMap((i) => [i.debtor, i.creditor]))
  const full: Record<string, bigint> = {}
  for (const w of wallets) full[w] = funds[w] ?? 0n
  try {
    const s = solve(rows, full)
    return { cleared: s.cleared, netFunding: s.netFunding }
  } catch {
    return null
  }
}

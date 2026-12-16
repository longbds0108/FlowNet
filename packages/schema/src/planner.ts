/**
 * Group planner for large invoice networks (FlowNet 2.0 §7, group planner).
 *
 * A contract plan is limited to 4 wallets, 6 lines and 3 net receivers. A real
 * network has dozens of wallets and hundreds of invoices, so this module cuts it
 * into a sequence of plans that each pass those limits:
 *
 *   repeat: among small groups of wallets (<= 4), take the one whose exact
 *   solver run (src/solver.ts) clears the most value G, breaking ties with the
 *   least vault cash L; record it as the next plan; reduce the invoices and the
 *   liquidity it used; stop when no group clears anything.
 *
 * Guarantees, checked by property tests (packages/schema/src/planner.test.ts):
 *   - every plan is balanced: the nets of its wallets sum to zero;
 *   - every plan stays within the contract limits and has no repeated invoice;
 *   - no invoice is over-applied, and total liquidity used never exceeds the budget.
 *
 * What it does NOT guarantee: a globally maximal G or minimal L across the whole
 * network. The choice is greedy and each plan is optimal only within its own
 * group. Groups whose invoices exceed 6 lines are not considered. Read the output as
 * a good plan, not a proof of the best one. Nothing here touches the network.
 */
import { bestMembers } from './milp.ts'
import { solve } from './solver.ts'

export interface PlannerInvoice {
  id: string
  debtor: string
  creditor: string
  /** Outstanding amount in 10^-7 units. */
  remaining: bigint
  /** Current on-chain version (0 when not yet known). Lines use version + earlier plans. */
  version: bigint
}

export interface PlannerLimits {
  maxMembers: number
  maxLines: number
  maxReceivers: number
}

/** Limits of contracts/flownet (Config): the same numbers as config/testnet.json. */
export const CONTRACT_LIMITS: PlannerLimits = { maxMembers: 4, maxLines: 6, maxReceivers: 3 }

export interface PlannedLine {
  invoiceId: string
  expectedVersion: bigint
  applied: bigint
}

export interface PlannedPlan {
  /** 1-based position in the execution order. */
  order: number
  /** Wallets sorted by address, as the contract stores them. */
  members: string[]
  /** Net per member in the same order: outflow − inflow. Always sums to zero. */
  nets: bigint[]
  /** Lines sorted by invoice id, applied > 0. */
  lines: PlannedLine[]
  /** G: value cleared by this plan. */
  cleared: bigint
  /** L: cash the vault must fund for this plan. */
  funding: bigint
  /** Positive nets only, by wallet: the cash each wallet must have available. */
  fundingBy: Record<string, bigint>
  receivers: number
}

export interface PlannerResult {
  plans: PlannedPlan[]
  cleared: bigint
  funding: bigint
  /** Outstanding amount per invoice after every plan. */
  leftover: Record<string, bigint>
  totalFace: bigint
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Every size-k combination of `items`, in a fixed order. */
function combinations<T>(items: readonly T[], k: number): T[][] {
  if (k === 0) return [[]]
  if (items.length < k) return []
  const [head, ...rest] = items
  return [...combinations(rest, k - 1).map((c) => [head, ...c]), ...combinations(rest, k)]
}

interface Candidate {
  members: string[]
  rows: PlannerInvoice[]
  applied: bigint[]
  cleared: bigint
  funding: bigint
  nets: bigint[]
  fundingBy: Record<string, bigint>
  receivers: number
}

/** Exact solve of one wallet group; null if it breaks a limit or clears nothing. */
function evaluate(members: string[], open: PlannerInvoice[], funds: Record<string, bigint>, limits: PlannerLimits): Candidate | null {
  const inGroup = new Set(members)
  const rows = open.filter((i) => inGroup.has(i.debtor) && inGroup.has(i.creditor))
  if (rows.length === 0) return null
  const groupFunds = Object.fromEntries(members.map((m) => [m, funds[m] ?? 0n]))
  let out
  try {
    out = solve(
      rows.map((r) => [r.debtor, r.creditor, r.remaining] as const),
      groupFunds,
    )
  } catch {
    return null
  }
  if (out.cleared === 0n) return null
  const appliedLines = rows.filter((_, k) => out.applied[k] > 0n)
  if (appliedLines.length > limits.maxLines) return null
  const sorted = [...members].sort(cmp)
  const nets = sorted.map((m) => out.netDebit[m] ?? 0n)
  const receivers = nets.filter((n) => n < 0n).length
  if (receivers > limits.maxReceivers) return null
  const fundingBy = Object.fromEntries(sorted.map((m, k) => [m, nets[k] > 0n ? nets[k] : 0n]))
  return {
    members: sorted,
    rows,
    applied: out.applied,
    cleared: out.cleared,
    funding: out.netFunding,
    nets,
    fundingBy,
    receivers,
  }
}

export interface PlannerOptions {
  /**
   * greedy (default): every group of up to maxMembers wallets around each seed, exact solve.
   * milp: the same, plus a MILP that picks the best member set from a larger neighbourhood
   * for the best-connected seeds. Every candidate is still solved exactly with bigint arithmetic.
   */
  search?: 'greedy' | 'milp'
}

/** Seeds that get the MILP candidate in milp mode (best-connected first). */
export const MILP_SEEDS = 12
/** Neighbours handed to the MILP per seed, in addition to the seed itself. */
export const MILP_POOL = 6

/** Higher cleared wins; equal cleared prefers the smaller liquidity need. */
function pickBest(a: Candidate | null, c: Candidate | null): Candidate | null {
  if (!c) return a
  return !a || c.cleared > a.cleared || (c.cleared === a.cleared && c.funding < a.funding) ? c : a
}

/**
 * Cut a network into plans that each respect `limits`. `funds` is the vault
 * liquidity each wallet can commit before the first plan; it is consumed as
 * plans are chosen, so later plans only use what is left.
 */
export function planNetwork(
  invoices: readonly PlannerInvoice[],
  funds: Readonly<Record<string, bigint>>,
  limits: PlannerLimits = CONTRACT_LIMITS,
  options: PlannerOptions = {},
): PlannerResult {
  const search = options.search ?? 'greedy'
  const open = invoices
    .filter((i) => i.remaining > 0n && i.debtor !== i.creditor)
    .map((i) => ({ ...i }))
    .sort((a, b) => cmp(a.id, b.id))
  const totalFace = open.reduce((s, i) => s + i.remaining, 0n)
  const budget: Record<string, bigint> = { ...funds }
  const expected = new Map(open.map((i) => [i.id, i.version]))
  const remaining = new Map(invoices.map((i) => [i.id, i.remaining]))
  const plans: PlannedPlan[] = []

  for (;;) {
    // Groups are seeded from each wallet and its best-connected neighbours, so the
    // search stays polynomial. Only groups that touch the open graph are tried.
    const degree = new Map<string, number>()
    for (const i of open) {
      degree.set(i.debtor, (degree.get(i.debtor) ?? 0) + 1)
      degree.set(i.creditor, (degree.get(i.creditor) ?? 0) + 1)
    }
    const wallets = [...degree.keys()].sort(cmp)
    const milpSeeds = new Set(
      search === 'milp' ? [...wallets].sort((a, b) => (degree.get(b)! - degree.get(a)!) || cmp(a, b)).slice(0, MILP_SEEDS) : [],
    )
    let best: Candidate | null = null
    for (const seed of wallets) {
      const neighbours = new Set<string>()
      for (const i of open) {
        if (i.debtor === seed) neighbours.add(i.creditor)
        if (i.creditor === seed) neighbours.add(i.debtor)
      }
      const ranked = [...neighbours].sort((a, b) => (degree.get(b)! - degree.get(a)!) || cmp(a, b))
      const pool = ranked.slice(0, 4)
      for (let k = 1; k < limits.maxMembers && k <= pool.length; k++) {
        for (const combo of combinations(pool, k)) best = pickBest(best, evaluate([seed, ...combo], open, budget, limits))
      }
      if (milpSeeds.has(seed)) {
        const members = bestMembers(open, budget, [seed, ...ranked.slice(0, MILP_POOL)], limits)
        if (members && members.length <= limits.maxMembers) best = pickBest(best, evaluate(members, open, budget, limits))
      }
    }
    if (!best) break

    const lines: PlannedLine[] = []
    best.rows.forEach((row, k) => {
      const applied = best!.applied[k]
      if (applied > 0n) lines.push({ invoiceId: row.id, expectedVersion: expected.get(row.id)!, applied })
    })
    for (const l of lines) {
      const row = open.find((i) => i.id === l.invoiceId)!
      row.remaining -= l.applied
      remaining.set(row.id, row.remaining)
      expected.set(row.id, expected.get(row.id)! + 1n)
    }
    open.splice(0, open.length, ...open.filter((i) => i.remaining > 0n))
    for (const m of best.members) budget[m] = (budget[m] ?? 0n) - best.fundingBy[m]
    plans.push({
      order: plans.length + 1,
      members: best.members,
      nets: best.nets,
      lines: lines.sort((a, b) => cmp(a.invoiceId, b.invoiceId)),
      cleared: best.cleared,
      funding: best.funding,
      fundingBy: best.fundingBy,
      receivers: best.receivers,
    })
  }

  return {
    plans,
    cleared: plans.reduce((s, p) => s + p.cleared, 0n),
    funding: plans.reduce((s, p) => s + p.funding, 0n),
    leftover: Object.fromEntries(invoices.map((i) => [i.id, remaining.get(i.id) ?? 0n])),
    totalFace,
  }
}

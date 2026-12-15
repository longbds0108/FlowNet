/**
 * TypeScript port of the reference solver in /solver.py.
 *
 * Same model, same arc order and same iteration cap as the Python file, so the
 * landing-page simulator runs the project's actual algorithm rather than a
 * formula written for the 10/8/7 example. Integer units, one asset, divisible
 * invoices, no network. Illustrative only: production amounts use 10^-7 units
 * and bigint at the contract boundary (spec §7.2).
 */

/** [debtor, creditor, remaining] — the debtor owes the creditor. */
export type Invoice = readonly [debtor: string, creditor: string, amount: number]
export type Funds = Readonly<Record<string, number>>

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

export class SolverError extends Error {}

const isNonNegInt = (v: number) => Number.isInteger(v) && v >= 0

/** Mirrors check() in solver.py: validates a candidate plan and returns its totals. */
export function check(rows: readonly Invoice[], funds: Funds, x: readonly number[]) {
  if (rows.length === 0 || rows.length !== x.length) throw new SolverError('shape')
  const bal: Record<string, number> = {}
  for (const k of Object.keys(funds)) bal[k] = 0
  if (Object.values(funds).some((v) => !isNonNegInt(v))) throw new SolverError('funds')
  rows.forEach(([a, b, m], i) => {
    const t = x[i]
    if (a === b || !Number.isInteger(m) || m <= 0 || !Number.isInteger(t) || t < 0 || t > m) {
      throw new SolverError('edge')
    }
    if (!(a in bal) || !(b in bal)) throw new SolverError('edge')
    bal[a] += t
    bal[b] -= t
  })
  if (Object.entries(bal).some(([k, v]) => v > funds[k])) throw new SolverError('insufficient')
  const gross = x.reduce((s, t) => s + t, 0)
  const net = Object.values(bal).reduce((s, v) => s + Math.max(v, 0), 0)
  return { gross, net, bal }
}

type Node = string
type Edge = { a: Node; b: Node; c: number; w: number }
type Arc = { a: Node; b: Node; cap: number; w: number; i: number; s: 1 | -1 }

const HUB = '\u0000hub'
const MAX_ITERATIONS = 10_000

/**
 * Maximise G = Σx, then minimise L = Σmax(d,0), subject to d[i] ≤ funds[i].
 * Negative-cycle cancelling with Bellman–Ford on the residual graph (spec §7.2).
 */
export function solve(rows: readonly Invoice[], funds: Funds): SolveResult {
  check(rows, funds, rows.map(() => 0))
  // One extra unit of cleared invoice value outweighs any possible funding saving.
  const M = 1 + Object.values(funds).reduce((s, v) => s + v, 0)
  const owners = Object.keys(funds).sort()
  const nodes: Node[] = [...owners, HUB]
  const totalFace = rows.reduce((s, r) => s + r[2], 0)

  const edges: Edge[] = rows.map(([a, b, c]) => ({ a, b, c, w: -M }))
  for (const k of owners) {
    edges.push({ a: HUB, b: k, c: funds[k], w: 1 })
    edges.push({ a: k, b: HUB, c: totalFace, w: 0 })
  }
  const f = edges.map(() => 0)

  let converged = false
  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
    const arcs: Arc[] = []
    edges.forEach(({ a, b, c, w }, i) => {
      if (f[i] < c) arcs.push({ a, b, cap: c - f[i], w, i, s: 1 })
      if (f[i] > 0) arcs.push({ a: b, b: a, cap: f[i], w: -w, i, s: -1 })
    })

    const d = new Map<Node, number>(nodes.map((n) => [n, 0]))
    const parent = new Map<Node, Arc>()
    let last = false
    let v: Node = HUB
    for (let round = 0; round < nodes.length; round++) {
      last = false
      for (const arc of arcs) {
        const da = d.get(arc.a)!
        if (da + arc.w < d.get(arc.b)!) {
          d.set(arc.b, da + arc.w)
          parent.set(arc.b, arc)
          last = true
          v = arc.b
        }
      }
      if (!last) break
    }
    if (!last) {
      converged = true
      break
    }

    // Walk back far enough to be certain we stand on the cycle.
    for (let k = 0; k < nodes.length; k++) v = parent.get(v)!.a
    const start = v
    const cycle: Arc[] = []
    do {
      const arc = parent.get(v)!
      cycle.push(arc)
      v = arc.a
    } while (v !== start)

    const delta = Math.min(...cycle.map((arc) => arc.cap))
    for (const arc of cycle) f[arc.i] += arc.s * delta
  }
  if (!converged) throw new SolverError('iteration limit; no result certified')

  const applied = f.slice(0, rows.length)
  const { gross, net, bal } = check(rows, funds, applied)
  return {
    cleared: gross,
    netFunding: net,
    netDebit: bal,
    applied,
    residual: rows.map((r, i) => r[2] - applied[i]),
  }
}

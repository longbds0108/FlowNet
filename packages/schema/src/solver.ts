/**
 * bigint port of /solver.py (reference solver, spec §7.2): negative-cycle
 * cancelling with Bellman–Ford on a hub graph. Same node order, arc order and
 * 10 000-iteration cap, so it returns the same vector as the Python worker.
 * Works on integer 10^-7 units; never uses floats.
 */
export type Row = readonly [debtor: string, creditor: string, remaining: bigint]

export interface Solution {
  cleared: bigint
  netFunding: bigint
  netDebit: Record<string, bigint>
  applied: bigint[]
  residual: bigint[]
}

export class SolverError extends Error {}

const HUB = '\u0000hub'
export const MAX_ITERATIONS = 10_000

export function checkPlan(rows: readonly Row[], funds: Readonly<Record<string, bigint>>, x: readonly bigint[]) {
  if (rows.length === 0 || rows.length !== x.length) throw new SolverError('shape')
  const bal: Record<string, bigint> = {}
  for (const k of Object.keys(funds)) {
    if (funds[k] < 0n) throw new SolverError('funds')
    bal[k] = 0n
  }
  rows.forEach(([a, b, m], i) => {
    const t = x[i]
    if (a === b || m <= 0n || t < 0n || t > m || !(a in bal) || !(b in bal)) throw new SolverError('edge')
    bal[a] += t
    bal[b] -= t
  })
  for (const [k, v] of Object.entries(bal)) if (v > funds[k]) throw new SolverError('insufficient')
  const gross = x.reduce((s, t) => s + t, 0n)
  const net = Object.values(bal).reduce((s, v) => s + (v > 0n ? v : 0n), 0n)
  return { gross, net, bal }
}

interface Arc {
  a: string
  b: string
  cap: bigint
  w: bigint
  i: number
  s: 1n | -1n
}

export function solve(rows: readonly Row[], funds: Readonly<Record<string, bigint>>): Solution {
  checkPlan(
    rows,
    funds,
    rows.map(() => 0n),
  )
  const owners = Object.keys(funds).sort()
  const M = 1n + Object.values(funds).reduce((s, v) => s + v, 0n)
  const nodes = [...owners, HUB]
  const total = rows.reduce((s, r) => s + r[2], 0n)
  const edges: [string, string, bigint, bigint][] = rows.map(([a, b, c]) => [a, b, c, -M])
  for (const k of owners) edges.push([HUB, k, funds[k], 1n], [k, HUB, total, 0n])
  const f = edges.map(() => 0n)

  let converged = false
  for (let it = 0; it < MAX_ITERATIONS; it++) {
    const arcs: Arc[] = []
    edges.forEach(([a, b, c, w], i) => {
      if (f[i] < c) arcs.push({ a, b, cap: c - f[i], w, i, s: 1n })
      if (f[i] > 0n) arcs.push({ a: b, b: a, cap: f[i], w: -w, i, s: -1n })
    })
    const d = new Map<string, bigint>(nodes.map((n) => [n, 0n]))
    const parent = new Map<string, Arc>()
    let last = false
    let v = ''
    for (let pass = 0; pass < nodes.length; pass++) {
      last = false
      for (const arc of arcs) {
        const nd = d.get(arc.a)! + arc.w
        if (nd < d.get(arc.b)!) {
          d.set(arc.b, nd)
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
    for (let k = 0; k < nodes.length; k++) v = parent.get(v)!.a
    const start = v
    const cycle: Arc[] = []
    do {
      const arc = parent.get(v)!
      cycle.push(arc)
      v = arc.a
    } while (v !== start)
    const delta = cycle.reduce((m, a) => (a.cap < m ? a.cap : m), cycle[0].cap)
    for (const a of cycle) f[a.i] += a.s * delta
  }
  if (!converged) throw new SolverError('iteration limit; no result certified')

  const applied = f.slice(0, rows.length)
  const { gross, net, bal } = checkPlan(rows, funds, applied)
  return { cleared: gross, netFunding: net, netDebit: bal, applied, residual: rows.map((r, i) => r[2] - applied[i]) }
}

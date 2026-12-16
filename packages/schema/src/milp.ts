/**
 * Network-optimal member choice by mixed-integer programming (MILP).
 *
 * For one seed wallet and a small pool of neighbours, the MILP decides which
 * wallets form the plan (at most maxMembers), how much each invoice clears, and
 * which invoices get a line and which wallets receive, all under the contract
 * limits and each wallet's funds. Its answer is only a proposal: the planner then
 * solves the chosen wallets with the exact bigint solver, so every plan that is
 * returned is checked with exact arithmetic. Floating point never reaches money.
 */
/// <reference path="./javascript-lp-solver.d.ts" />
import lp from 'javascript-lp-solver'

import type { PlannerInvoice, PlannerLimits } from './planner.ts'

/**
 * Largest amount (in common units) the MILP is given. Above this the LP is badly conditioned
 * and the branch and bound can run out of memory, so the seed falls back to greedy candidates.
 */
export const MILP_MAX_SCALED = 1_000_000

const gcd = (a: bigint, b: bigint): bigint => {
  while (b) [a, b] = [b, a % b]
  return a < 0n ? -a : a
}

/**
 * Best member set (sorted) for one plan drawn from `pool`, or null when the MILP finds
 * no feasible plan. The value is only used to choose; the caller re-solves exactly.
 *
 * Amounts are divided by their common unit (the GCD) before the model is built. With raw
 * 10^-7 units the big-M terms are huge and the branch and bound tree explodes; in whole
 * units it stays small. Funds are rounded down, so the proposal is never looser than the
 * exact budgets; the exact solve then checks the real amounts.
 */
export function bestMembers(
  open: readonly PlannerInvoice[],
  funds: Readonly<Record<string, bigint>>,
  pool: readonly string[],
  limits: PlannerLimits,
): string[] | null {
  const wallets = [...new Set(pool)].sort()
  const index = new Map(wallets.map((w, k) => [w, k]))
  const rows = open.filter((i) => index.has(i.debtor) && index.has(i.creditor) && i.remaining > 0n)
  if (rows.length === 0) return null
  let unit = 0n
  for (const r of rows) unit = gcd(unit, r.remaining)
  for (const w of wallets) unit = gcd(unit, funds[w] ?? 0n)
  if (unit <= 0n) return null
  const scaled = (x: bigint) => Number(x / unit)
  if (rows.some((r) => scaled(r.remaining) > MILP_MAX_SCALED) || wallets.some((w) => scaled(funds[w] ?? 0n) > MILP_MAX_SCALED)) return null

  const constraints: Record<string, { max: number }> = {}
  const variables: Record<string, Record<string, number>> = {}
  const ints: Record<string, 1> = {}
  const put = (v: string, c: string, coef: number) => {
    const row = (variables[v] ??= {})
    row[c] = (row[c] ?? 0) + coef
  }
  const bound = (name: string, max: number) => {
    constraints[name] = { max }
  }
  // Total of every cap is a safe big-M: no net position can exceed it.
  const big = rows.reduce((s, r) => s + scaled(r.remaining), 0)

  // Binary member and receiver flags per wallet; m_k = 1 means wallet k is in the plan.
  wallets.forEach((w, k) => {
    ints[`m${k}`] = 1
    bound(`mub${k}`, 1)
    put(`m${k}`, `mub${k}`, 1)
    ints[`r${k}`] = 1
    bound(`rub${k}`, 1)
    put(`r${k}`, `rub${k}`, 1)
    // A member must have at least one line, so the solver never picks an idle wallet.
    bound(`idle${k}`, 0)
    put(`m${k}`, `idle${k}`, 1)
    // Receivers: a wallet with a negative net must be flagged r_k = 1.
    bound(`recv${k}`, 0)
    put(`r${k}`, `recv${k}`, -big)
    // Funds: net outflow of w cannot exceed what w has available.
    bound(`fund${k}`, scaled(funds[w] ?? 0n))
  })
  bound('members', limits.maxMembers)
  bound('receivers', limits.maxReceivers)
  bound('lines', limits.maxLines)
  for (let k = 0; k < wallets.length; k++) {
    put(`m${k}`, 'members', 1)
    put(`r${k}`, 'receivers', 1)
  }

  rows.forEach((r, i) => {
    const d = index.get(r.debtor)!
    const c = index.get(r.creditor)!
    const cap = scaled(r.remaining)
    const f = `f${i}`
    const u = `u${i}`
    ints[u] = 1
    put(f, 'obj', 1)
    // Clearing is capped by the invoice and only possible when the invoice has a line.
    bound(`cap${i}`, cap)
    put(f, `cap${i}`, 1)
    bound(`link${i}`, 0)
    put(f, `link${i}`, 1)
    put(u, `link${i}`, -cap)
    bound(`uub${i}`, 1)
    put(u, `uub${i}`, 1)
    put(u, 'lines', 1)
    // Both parties must be in the plan.
    bound(`pd${i}`, 0)
    put(f, `pd${i}`, 1)
    put(`m${d}`, `pd${i}`, -cap)
    bound(`pc${i}`, 0)
    put(f, `pc${i}`, 1)
    put(`m${c}`, `pc${i}`, -cap)
    // Net positions: the debtor pays (+), the creditor receives (−).
    put(f, `fund${d}`, 1)
    put(f, `fund${c}`, -1)
    put(f, `recv${d}`, -1)
    put(f, `recv${c}`, 1)
    put(u, `idle${d}`, -1)
    put(u, `idle${c}`, -1)
  })

  const model = { optimize: 'obj', opType: 'max' as const, constraints: { ...constraints }, variables, ints }
  // No clock limit: the solve is deterministic, so the same network gives the same member set.
  let res
  try {
    res = lp.Solve(model)
  } catch {
    return null
  }
  if (!res.feasible) return null
  const members: string[] = []
  wallets.forEach((w, k) => {
    if (Math.round(Number(res[`m${k}`] ?? 0)) === 1) members.push(w)
  })
  return members.length >= 2 && members.length <= limits.maxMembers ? members : null
}

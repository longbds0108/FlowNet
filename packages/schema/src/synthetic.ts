/**
 * Deterministic synthetic networks for benchmarks and property tests. The same
 * seed always gives the same network. Amounts are whole FUSD units (10^-7 each).
 */
import type { PlannerInvoice } from './planner.ts'

/** Small deterministic generator (mulberry32). */
export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function randomNetwork(seed: number, wallets: number): { invoices: PlannerInvoice[]; funds: Record<string, bigint> } {
  const r = rng(seed)
  const w = Array.from({ length: wallets }, (_, i) => `W${String(i).padStart(3, '0')}`)
  const invoices: PlannerInvoice[] = []
  for (let k = 0; k < wallets * 2; k++) {
    const a = w[Math.floor(r() * wallets)]
    const b = w[Math.floor(r() * wallets)]
    if (a === b) continue
    invoices.push({ id: `I${String(k).padStart(4, '0')}`, debtor: a, creditor: b, remaining: BigInt(1 + Math.floor(r() * 20)) * 10_000_000n, version: 0n })
  }
  const funds: Record<string, bigint> = {}
  for (const x of w) if (r() < 0.3) funds[x] = BigInt(Math.floor(r() * 5)) * 10_000_000n
  return { invoices, funds }
}

/**
 * Plan arithmetic shared by web, scripts and verifier. Mirrors
 * contracts/flownet/src/plan.rs::participants: net = Σ applied as debtor − Σ applied as creditor.
 */
export interface InvoiceView {
  id: string
  creditor: string
  debtor: string
  face: bigint
  remaining: bigint
  dueAt: bigint
  partialOk: boolean
  version: bigint
  status: InvoiceStatusName
  lockPlan: string | null
}

export const INVOICE_STATUS = ['Pending', 'Open', 'Partial', 'Paid', 'Rejected', 'Voided', 'Disputed'] as const
export type InvoiceStatusName = (typeof INVOICE_STATUS)[number]

export const PLAN_STATUS = ['Proposed', 'Approving', 'Ready', 'Settled', 'Cancelled', 'Expired'] as const
export type PlanStatusName = (typeof PLAN_STATUS)[number]

export interface AppliedLine {
  invoiceId: string
  applied: bigint
}

export interface Participants {
  members: string[]
  nets: bigint[]
}

/** Members sorted by strkey for display. The contract sorts by Address. */
export function participants(lines: AppliedLine[], byId: Map<string, Pick<InvoiceView, 'creditor' | 'debtor'>>): Participants {
  const net = new Map<string, bigint>()
  for (const l of lines) {
    const inv = byId.get(l.invoiceId)
    if (!inv) throw new Error(`unknown invoice ${l.invoiceId}`)
    net.set(inv.debtor, (net.get(inv.debtor) ?? 0n) + l.applied)
    net.set(inv.creditor, (net.get(inv.creditor) ?? 0n) - l.applied)
  }
  const members = [...net.keys()].sort()
  return { members, nets: members.map((m) => net.get(m)!) }
}

export interface PlanTotals {
  /** G: total invoice value reduced. */
  cleared: bigint
  /** L: total positive net = cash out of the vault. */
  netFunding: bigint
  receivers: number
  balanced: boolean
}

export function totals(lines: AppliedLine[], p: Participants): PlanTotals {
  const cleared = lines.reduce((s, l) => s + l.applied, 0n)
  let sum = 0n
  let pos = 0n
  let neg = 0n
  let receivers = 0
  for (const n of p.nets) {
    sum += n
    if (n > 0n) pos += n
    if (n < 0n) {
      neg -= n
      receivers += 1
    }
  }
  return { cleared, netFunding: pos, receivers, balanced: sum === 0n && pos === neg }
}

/** Plain-language change for one wallet (spec §8.1). */
export interface WalletChange {
  address: string
  net: bigint
  payableBefore: bigint
  payableAfter: bigint
  receivableBefore: bigint
  receivableAfter: bigint
}

export function walletChanges(
  lines: AppliedLine[],
  byId: Map<string, Pick<InvoiceView, 'creditor' | 'debtor' | 'remaining'>>,
): WalletChange[] {
  const p = participants(lines, byId)
  return p.members.map((address, i) => {
    let payableBefore = 0n
    let payableAfter = 0n
    let receivableBefore = 0n
    let receivableAfter = 0n
    for (const l of lines) {
      const inv = byId.get(l.invoiceId)!
      if (inv.debtor === address) {
        payableBefore += inv.remaining
        payableAfter += inv.remaining - l.applied
      }
      if (inv.creditor === address) {
        receivableBefore += inv.remaining
        receivableAfter += inv.remaining - l.applied
      }
    }
    return { address, net: p.nets[i], payableBefore, payableAfter, receivableBefore, receivableAfter }
  })
}

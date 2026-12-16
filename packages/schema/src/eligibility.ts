/** Which invoices the reference solver may use, and why the others are left out (spec §7.1, §7.3). */
import type { InvoiceView } from './model.ts'

export type Exclusion = 'pending' | 'disputed' | 'not due' | 'locked' | 'full-only' | 'paid' | 'rejected' | 'voided'

export interface Eligibility {
  eligible: InvoiceView[]
  excluded: { invoice: InvoiceView; reason: Exclusion }[]
}

export function splitEligible(invoices: InvoiceView[], nowSec: bigint): Eligibility {
  const eligible: InvoiceView[] = []
  const excluded: Eligibility['excluded'] = []
  for (const inv of invoices) {
    let reason: Exclusion | null = null
    if (inv.status === 'Pending') reason = 'pending'
    else if (inv.status === 'Disputed') reason = 'disputed'
    else if (inv.status === 'Paid') reason = 'paid'
    else if (inv.status === 'Rejected') reason = 'rejected'
    else if (inv.status === 'Voided') reason = 'voided'
    else if (inv.lockPlan) reason = 'locked'
    else if (inv.dueAt > nowSec) reason = 'not due'
    else if (!inv.partialOk) reason = 'full-only'
    if (reason) excluded.push({ invoice: inv, reason })
    else eligible.push(inv)
  }
  return { eligible, excluded }
}

/** Weakly connected components: groups that share no wallet can settle independently. */
export function components(invoices: InvoiceView[]): InvoiceView[][] {
  const parent = new Map<string, string>()
  const find = (x: string): string => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)!)!)
      x = parent.get(x)!
    }
    return x
  }
  for (const i of invoices) {
    for (const w of [i.creditor, i.debtor]) if (!parent.has(w)) parent.set(w, w)
    parent.set(find(i.creditor), find(i.debtor))
  }
  const groups = new Map<string, InvoiceView[]>()
  for (const i of invoices) {
    const r = find(i.debtor)
    groups.set(r, [...(groups.get(r) ?? []), i])
  }
  return [...groups.values()]
}

/**
 * Synthetic sample network for /planner: 8 invented wallets and 16 invoices.
 * These are not real companies, not real invoices and not on Testnet. The page
 * labels every use of this data as a sample.
 */
import { UNIT, type PlannerInvoice } from '@flownet/schema/planner-entry'

const SAMPLE: [id: string, debtor: string, creditor: string, units: number][] = [
  ['S-01', 'W01', 'W02', 12],
  ['S-02', 'W02', 'W03', 9],
  ['S-03', 'W03', 'W01', 8],
  ['S-04', 'W03', 'W04', 5],
  ['S-05', 'W04', 'W05', 7],
  ['S-06', 'W05', 'W03', 6],
  ['S-07', 'W05', 'W06', 4],
  ['S-08', 'W06', 'W07', 10],
  ['S-09', 'W07', 'W05', 9],
  ['S-10', 'W07', 'W08', 3],
  ['S-11', 'W08', 'W06', 2],
  ['S-12', 'W01', 'W04', 6],
  ['S-13', 'W04', 'W01', 3],
  ['S-14', 'W06', 'W01', 5],
  ['S-15', 'W02', 'W08', 4],
  ['S-16', 'W08', 'W02', 1],
]

export const SAMPLE_WALLETS = [...new Set(SAMPLE.flatMap(([, d, c]) => [d, c]))].sort()

export const sampleInvoices: PlannerInvoice[] = SAMPLE.map(([id, debtor, creditor, units]) => ({
  id,
  debtor,
  creditor,
  remaining: BigInt(units) * UNIT,
  version: 0n,
}))

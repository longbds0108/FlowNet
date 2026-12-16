/**
 * Web-exported evidence bundle for a settled plan (spec B2).
 *
 * Settlement changes the invoices, so the state before it must be read before the
 * Settle transaction is sent. The browser keeps that read locally (keyed by plan hash).
 * Export then reads the state again and builds the bundle with @flownet/verifier, which
 * recomputes every hash and refuses anything that does not match the chain.
 */
import { buildUiBundle, type UiBundle, type UiInvoiceState, type UiSnapshot } from '@flownet/verifier'
import type { PlanView } from '@flownet/schema'

import { getInvoice, getLiability, getReceipt, getVault, tokenBalance } from './chain'
import { DEPLOYMENT } from './config'
import { download, referenceOf } from './data'
import { walletName } from './walletKit'

const key = (hash: string) => `flownet.before-settle.v1.${hash}`

/** Reads everything a bundle needs at this moment. Throws if any read fails: a partial snapshot is never stored. */
export async function readSnapshot(plan: PlanView): Promise<UiSnapshot> {
  const invoices: UiInvoiceState[] = []
  for (const line of plan.lines) {
    const inv = await getInvoice(line.invoiceId)
    if (!inv || inv === 'unknown') throw new Error(`Invoice ${line.invoiceId.slice(0, 8)}… could not be read from Testnet.`)
    invoices.push({
      id: inv.id,
      reference: referenceOf(inv.id),
      creditor: inv.creditor,
      debtor: inv.debtor,
      face: inv.face.toString(),
      remaining: inv.remaining.toString(),
      version: inv.version.toString(),
      status: inv.status,
      partialOk: inv.partialOk,
    })
  }
  const vaults: UiSnapshot['vaults'] = {}
  const tokenBalances: UiSnapshot['tokenBalances'] = {}
  for (const member of plan.members) {
    const v = await getVault(member)
    vaults[member] = { available: v.available.toString(), locked: v.locked.toString() }
    const bal = await tokenBalance(member)
    if (bal === null) throw new Error('A FUSD balance could not be read from Testnet.')
    tokenBalances[member] = bal.toString()
  }
  const contractBal = await tokenBalance(DEPLOYMENT.flownet_contract_id)
  if (contractBal === null) throw new Error('The contract FUSD balance could not be read from Testnet.')
  tokenBalances[DEPLOYMENT.flownet_contract_id] = contractBal.toString()
  const { liability, surplus } = await getLiability()
  return {
    readAtUtc: new Date().toISOString(),
    invoices,
    vaults,
    tokenBalances,
    totalLiability: liability.toString(),
    surplus: surplus.toString(),
  }
}

/** Call before the Settle transaction is sent. */
export async function recordBeforeSettle(plan: PlanView): Promise<void> {
  const snap = await readSnapshot(plan)
  localStorage.setItem(key(plan.hash), JSON.stringify(snap))
}

export function hasBeforeSnapshot(hash: string): boolean {
  return localStorage.getItem(key(hash)) !== null
}

/** Builds the bundle for a settled plan. Throws with a message that says what to fix. */
export async function buildSettledBundle(plan: PlanView, share: 'public' | 'private' = 'private'): Promise<UiBundle> {
  const raw = localStorage.getItem(key(plan.hash))
  if (!raw) {
    throw new Error(
      'This browser did not record the state before settlement, so a complete bundle cannot be built here. Export from the browser that sent Settle.',
    )
  }
  const before = JSON.parse(raw) as UiSnapshot
  const after = await readSnapshot(plan)
  const receipt = await getReceipt(plan.hash)
  if (!receipt) throw new Error('The contract has no receipt for this plan yet.')
  return buildUiBundle({
    networkPassphrase: DEPLOYMENT.network_passphrase,
    contractId: DEPLOYMENT.flownet_contract_id,
    token: DEPLOYMENT.expected_sac_id,
    walletName: walletName(),
    plan: {
      hash: plan.hash,
      proposer: plan.proposer,
      nonce: plan.nonce,
      expiresAt: plan.expiresAt.toString(),
      status: plan.status,
      lines: plan.lines.map((l) => ({ invoiceId: l.invoiceId, expectedVersion: l.expectedVersion.toString(), applied: l.applied.toString() })),
      members: plan.members,
    },
    before,
    after,
    receipt: {
      settledAt: receipt.settledAt.toString(),
      ledger: receipt.ledger,
      totalApplied: receipt.totalApplied.toString(),
      totalPaid: receipt.totalPaid.toString(),
      digest: receipt.digest,
    },
    exportedAtUtc: new Date().toISOString(),
    share,
  })
}

export async function exportSettledPlan(plan: PlanView, share: 'public' | 'private'): Promise<string> {
  const bundle = await buildSettledBundle(plan, share)
  const name = `flownet-ui-bundle-${plan.hash.slice(0, 12)}.json`
  download(name, JSON.stringify(bundle, null, 2) + '\n')
  return name
}

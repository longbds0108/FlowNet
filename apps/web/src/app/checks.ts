/** Checks shared by the Verify page and the judge page. Each returns rows; nothing is stored. */
import type { ReactNode } from 'react'
import { rpc } from '@stellar/stellar-sdk'
import { participants, planHash, readRpc, receiptDigest } from '@flownet/schema'
import type { Check } from '@flownet/verifier'

import { getInvoice, getPlan, getReceipt, type EventRow } from './chain'
import { CHAIN, DEPLOYMENT } from './config'

export type Row = { id: string; status: Check['status']; detail: ReactNode }

export async function checkPlan(hash: string): Promise<{ rows: Row[] }> {
  const rows: Row[] = []
  const add = (id: string, status: Check['status'], detail: ReactNode) => rows.push({ id, status, detail })
  const plan = await getPlan(hash)
  if (plan === null) {
    add('plan.exists', 'FAIL', `No plan with this hash on contract ${DEPLOYMENT.flownet_contract_id}.`)
    return { rows }
  }
  if (plan === 'unknown') {
    add('plan.exists', 'MISSING', 'The plan entry cannot be read (archived or RPC error). Use its evidence bundle instead.')
    return { rows }
  }
  add('plan.exists', 'PASS', `Status ${plan.status}, ${plan.lines.length} lines, ${plan.members.length} wallets.`)
  const recomputed = planHash({
    networkId: DEPLOYMENT.network_id,
    contract: DEPLOYMENT.flownet_contract_id,
    token: DEPLOYMENT.expected_sac_id,
    proposer: plan.proposer,
    nonce: plan.nonce,
    expiresAt: plan.expiresAt,
    lines: plan.lines,
  })
  add(
    'plan.hash',
    recomputed === hash ? 'PASS' : 'FAIL',
    recomputed === hash ? 'Recomputed in this browser from the stored plan (FN/PLAN/1).' : `Browser computes ${recomputed}.`,
  )

  const invs = await Promise.all(plan.lines.map((l) => getInvoice(l.invoiceId)))
  const known = invs.every((i) => i && i !== 'unknown')
  if (known) {
    const byId = new Map(invs.map((i) => [(i as Exclude<typeof i, null | 'unknown'>).id, i as Exclude<typeof i, null | 'unknown'>]))
    const p = participants(plan.lines, byId)
    const same =
      p.members.every((m) => {
        const j = plan.members.indexOf(m)
        return j >= 0 && plan.nets[j] === p.nets[p.members.indexOf(m)]
      }) && p.members.length === plan.members.length
    add(
      'plan.nets',
      same ? 'PASS' : 'FAIL',
      same ? 'Per-wallet nets recomputed from the invoices match the stored plan.' : 'Stored nets differ from the invoices.',
    )
  } else {
    add('plan.nets', 'MISSING', 'Some invoices cannot be read.')
  }
  const sum = plan.nets.reduce((s, n) => s + n, 0n)
  add('plan.balance', sum === 0n ? 'PASS' : 'FAIL', `Σ nets = ${sum}`)

  if (plan.status !== 'Settled') {
    add('receipt', 'SKIP', `Plan is ${plan.status}: no settlement to verify.`)
    return { rows }
  }
  const r = await getReceipt(hash)
  if (!r) {
    add('receipt', 'FAIL', 'Plan says Settled but no receipt is stored.')
    return { rows }
  }
  const applied = plan.lines.reduce((s, l) => s + l.applied, 0n)
  const paid = plan.nets.reduce((s, n) => (n > 0n ? s + n : s), 0n)
  add(
    'receipt.totals',
    r.totalApplied === applied && r.totalPaid === paid ? 'PASS' : 'FAIL',
    `Cleared ${r.totalApplied} (lines ${applied}), paid ${r.totalPaid} (positive nets ${paid}).`,
  )
  if (known) {
    const now = invs as Exclude<(typeof invs)[number], null | 'unknown'>[]
    const untouched = plan.lines.every((l, i) => now[i].version === l.expectedVersion + 1n)
    if (untouched) {
      const d = receiptDigest({
        plan: hash,
        settledAt: r.settledAt,
        totalApplied: r.totalApplied,
        totalPaid: r.totalPaid,
        outcome: plan.lines.map((l, i) => ({ invoiceId: l.invoiceId, applied: l.applied, remainingAfter: now[i].remaining, versionAfter: now[i].version })),
      })
      add('receipt.digest', d === r.digest ? 'PASS' : 'FAIL', d === r.digest ? 'Recomputed from current invoice state (FN/RCPT/1).' : `Browser computes ${d}.`)
    } else {
      add('receipt.digest', 'UNCHECKED', 'An invoice changed again after this settlement; use the evidence bundle to check the digest.')
    }
  }
  return { rows }
}

/** Transaction on Testnet, and FlowNet events from the already synced event list. */
export async function checkTx(h: string, events: EventRow[]): Promise<Row[]> {
  if (!/^[0-9a-f]{64}$/.test(h)) return [{ id: 'format', status: 'FAIL', detail: 'A transaction hash is 64 hex characters.' }]
  const r = await readRpc(CHAIN, (s) => s.getTransaction(h))
  if (r.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
    return [
      {
        id: 'rpc.transaction',
        status: 'MISSING',
        detail: `Not found. Either it never reached Testnet or it is older than the RPC window (ledger ${r.oldestLedger} onwards). Check the explorer or an evidence bundle.`,
      },
    ]
  }
  const evs = events.filter((e) => e.txHash === h)
  return [
    {
      id: 'rpc.transaction',
      status: r.status === rpc.Api.GetTransactionStatus.SUCCESS ? 'PASS' : 'FAIL',
      detail: `${r.status} in ledger ${r.ledger} at ${new Date(Number(r.createdAt) * 1000).toISOString()}`,
    },
    {
      id: 'contract.events',
      status: evs.length ? 'PASS' : 'SKIP',
      detail: evs.length
        ? `FlowNet events: ${evs.map((e) => e.type).join(', ')}`
        : 'No FlowNet event in this transaction (it may be a token transfer or another contract).',
    },
  ]
}

/**
 * /group#v=1&w=…&i=… : a group someone shared. Everything shown is read from
 * the contract in this browser; the link itself holds only public addresses
 * and invoice IDs. Opening it signs nothing.
 */
import { useMemo, useState } from 'react'
import { planNetwork, type PlannerInvoice } from '@flownet/schema'

import { DEPLOYMENT } from '../config'
import { useInvoices, usePlans } from '../data'
import { parseInvite } from '../invite'
import { Link } from '../router'
import { Amount, Card, Empty, Notice, PageHead, Short, StatusBadge } from '../ui'
import { useWallet } from '../state'
import { ViewDemoA } from '../WalletActions'

export default function GroupInvite() {
  const w = useWallet()
  const { all } = useInvoices()
  const plans = usePlans()
  // Read once: the fragment is fixed for this visit.
  const [parsed] = useState(() => parseInvite(window.location.hash))
  const [copied, setCopied] = useState(false)

  const view = useMemo(() => {
    if ('error' in parsed) return null
    const wallets = new Set(parsed.wallets)
    const byId = new Map(all.map((i) => [i.id, i]))
    const found = parsed.invoices.map((id) => byId.get(id) ?? null)
    const open = found.flatMap((i) => (i && (i.status === 'Open' || i.status === 'Partial') && i.remaining > 0n ? [i] : []))
    const planner: PlannerInvoice[] = open.map((i) => ({ id: i.id, debtor: i.debtor, creditor: i.creditor, remaining: i.remaining, version: i.version }))
    const funds = Object.fromEntries(parsed.wallets.map((x) => [x, 0n]))
    const netting = planner.length ? planNetwork(planner, funds) : null
    const groupPlans = plans.filter((p) => p.members.length > 0 && p.members.every((m) => wallets.has(m)))
    return { wallets, found, open, netting, groupPlans, total: parsed.invoices.length }
  }, [parsed, all, plans])

  if ('error' in parsed) {
    return (
      <>
        <PageHead title="Group invite" />
        <Notice tone="error">{parsed.error}</Notice>
      </>
    )
  }
  if (!view) return null

  const shareUrl = `${window.location.origin}${window.location.pathname}${window.location.hash}`
  const missing = view.found.filter((i) => i === null).length

  return (
    <>
      <PageHead
        title="Group invite"
        lead="A group someone shared with you. Everything below is read from the contract in your browser. Opening this link signs nothing: each wallet reviews and approves from its own account."
        actions={
          <button
            className="btn btn--ghost"
            onClick={() => {
              void navigator.clipboard.writeText(shareUrl).then(() => {
                setCopied(true)
                window.setTimeout(() => setCopied(false), 1600)
              })
            }}
          >
            {copied ? 'Link copied' : 'Copy this link'}
          </button>
        }
      />
      {!w.address && (
        <Notice tone="info">
          Connect a Testnet wallet to approve a plan. You can also <ViewDemoA className="link-btn" label="view demo wallet A" /> to see the same data.
        </Notice>
      )}
      {missing > 0 && <Notice tone="warn">{missing} invoice(s) in this invite are not on this contract, so they are left out.</Notice>}

      <Card title={`Wallets (${view.wallets.size})`}>
        <ul className="plain-list">
          {[...view.wallets].map((a) => (
            <li key={a}>
              <Short value={a} />
              {a === w.address && <span className="tag">you</span>}
            </li>
          ))}
        </ul>
      </Card>

      <Card title={`Invoices in this group (${view.total})`}>
        {view.found.every((i) => i === null) ? (
          <Empty title="None of these invoices is on this contract." />
        ) : (
          <div className="table-wrap">
            <table className="table table--cards">
              <caption className="sr-only">Invoices in the group</caption>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Debtor → Creditor</th>
                  <th className="num">Remaining</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {view.found.map((i, k) =>
                  i ? (
                    <tr key={i.id}>
                      <td data-label="Invoice" className="mono">
                        {i.id.slice(0, 8)}…
                      </td>
                      <td data-label="Parties">
                        <Short value={i.debtor} copy={false} /> → <Short value={i.creditor} copy={false} />
                      </td>
                      <td data-label="Remaining" className="num">
                        <Amount units={i.remaining} />
                      </td>
                      <td data-label="Status">
                        <StatusBadge status={i.status} />
                      </td>
                    </tr>
                  ) : (
                    <tr key={`missing-${k}`}>
                      <td data-label="Invoice" className="mono">
                        {parsed.invoices[k].slice(0, 8)}…
                      </td>
                      <td data-label="Parties" colSpan={3} className="muted">
                        Not on this contract ({DEPLOYMENT.flownet_contract_id.slice(0, 6)}…)
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Netting estimate">
        {view.netting ? (
          <>
            <p>
              Without any vault cash, the open invoices above net to <Amount units={view.netting.cleared} /> across {view.netting.plans.length} plan(s).
            </p>
            <p className="field-hint">
              An estimate computed in this browser from the on-chain invoices. The contract checks every plan again when it is proposed.
            </p>
          </>
        ) : (
          <Empty title="No open invoice in this group." />
        )}
      </Card>

      <Card title="Plans for this group">
        {view.groupPlans.length === 0 ? (
          <Empty title="No plan has been proposed for exactly these wallets yet.">
            Propose one from the <Link to="/simulator">simulator</Link>, then share its link so each wallet can review it.
          </Empty>
        ) : (
          <ul className="row-list">
            {view.groupPlans.map((p) => (
              <li key={p.hash}>
                <Link to={`/settlements/${p.hash}`} className="row-link">
                  <StatusBadge status={p.status} />
                  <Short value={p.hash} copy={false} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

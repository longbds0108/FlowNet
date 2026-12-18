import { useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import type { InvoiceStatusName } from '@flownet/schema'

import { demoSteps, nextStep } from '../guide'
import { FaucetButton } from '../Faucet'
import { useInvoices, usePlans, useVault } from '../data'
import { Link } from '../router'
import { useChain, useWallet } from '../state'
import { ViewDemoA } from '../WalletActions'
import { Amount, Card, Empty, Notice, PageHead, Short, Stat, StatusBadge } from '../ui'
import { Bars, CountUp, type Bar } from '../charts'

/** Bar order and colour for the status chart. Colour only where the status means risk or completion. */
const STATUS_ORDER: [InvoiceStatusName, Bar['tone']][] = [
  ['Pending', 'warn'],
  ['Open', 'ink'],
  ['Partial', 'ink'],
  ['Paid', 'ok'],
  ['Disputed', 'error'],
  ['Rejected', 'muted'],
  ['Voided', 'muted'],
]

export default function Overview() {
  const w = useWallet()
  const chain = useChain()
  const { all, unknown } = useInvoices()
  const plans = usePlans()
  const { vault } = useVault(w.address)
  // Before the first successful read, totals are unknown: show a dash, never a zero.
  const ready = chain.data !== null
  const [counterparty, setCounterparty] = useState('')

  const open = all.filter((i) => i.status === 'Open' || i.status === 'Partial')
  const mine = useMemo(() => (w.address ? open.filter((i) => i.creditor === w.address || i.debtor === w.address) : []), [open, w.address])
  const counterparties = useMemo(() => [...new Set(mine.map((i) => (i.creditor === w.address ? i.debtor : i.creditor)))], [mine, w.address])
  const view = counterparty ? mine.filter((i) => i.creditor === counterparty || i.debtor === counterparty) : mine
  const payables = view.filter((i) => i.debtor === w.address).reduce((s, i) => s + i.remaining, 0n)
  const receivables = view.filter((i) => i.creditor === w.address).reduce((s, i) => s + i.remaining, 0n)
  const groupOutstanding = open.reduce((s, i) => s + i.remaining, 0n)
  const openPlans = plans.filter((p) => ['Proposed', 'Approving', 'Ready'].includes(p.status))
  const myOpenPlans = w.address ? openPlans.filter((p) => p.members.includes(w.address!)) : []
  const steps = demoSteps({ connected: !!w.address, invoices: all, plans, vault })
  const next = nextStep(steps)
  const done = steps.filter((st) => st.done).length

  return (
    <>
      <PageHead
        title="Overview"
        lead={
          w.address
            ? 'Your wallet position next to the totals of every invoice this contract holds. Every number is read from the contract.'
            : 'Totals for every invoice this contract holds. Connect a wallet or enter an address to see one wallet.'
        }
        actions={!w.address ? <ViewDemoA /> : undefined}
      />
      {chain.data?.historyGap && (
        <Notice tone="warn">Part of the contract history is older than the RPC retention window. Lists may be incomplete; balances are still read live.</Notice>
      )}
      {unknown.length > 0 && (
        <Notice tone="warn">{unknown.length} invoice(s) could not be read (archived or unreadable) and are shown as Unknown, not zero.</Notice>
      )}

      <div className="ds-bento">
        <Card title="Whole contract (all groups you can see)" className="span-8">
          <dl className="stats stats--bento">
            <Stat label="Outstanding" hero hint={ready ? 'Still owed on open and partly paid invoices' : undefined}>
              {ready ? <Amount units={groupOutstanding} /> : '—'}
            </Stat>
            <Stat label="Open invoices">{ready ? <CountUp value={open.length} /> : '—'}</Stat>
            <Stat label="Open plans">{ready ? <CountUp value={openPlans.length} /> : '—'}</Stat>
            <Stat label="Settled plans">{ready ? <CountUp value={plans.filter((p) => p.status === 'Settled').length} /> : '—'}</Stat>
          </dl>
        </Card>

        <Card title="Invoices by status" className="span-4" actions={<span className="muted">{ready ? `${all.length} in total` : ''}</span>}>
          {!ready ? (
            <p className="muted">—</p>
          ) : all.length === 0 ? (
            <Empty title="No invoice yet." />
          ) : (
            <Bars
              label="Invoices by status"
              rows={STATUS_ORDER.map(([status, tone]) => {
                const n = all.filter((i) => i.status === status).length
                return { label: status, value: n, display: n, tone }
              }).filter((r) => r.value > 0)}
            />
          )}
        </Card>

        {w.address && (
          <Card
            className="span-12"
            title="This wallet"
            actions={
              counterparties.length > 0 && (
                <label className="inline-field">
                  Counterparty
                  <select className="input input--sm" value={counterparty} onChange={(e) => setCounterparty(e.target.value)}>
                    <option value="">All</option>
                    {counterparties.map((c) => (
                      <option key={c} value={c}>
                        {c.slice(0, 6)}…{c.slice(-4)}
                      </option>
                    ))}
                  </select>
                </label>
              )
            }
          >
            <dl className="stats">
              <Stat label="Outstanding payables">{ready ? <Amount units={payables} /> : '—'}</Stat>
              <Stat label="Outstanding receivables">{ready ? <Amount units={receivables} /> : '—'}</Stat>
              <Stat label="Net position" hint={ready ? (receivables - payables >= 0n ? 'You are owed on balance' : 'You owe on balance') : undefined}>
                {ready ? <Amount units={receivables - payables} /> : '—'}
              </Stat>
              <Stat label="Vault available">{vault ? <Amount units={vault.available} /> : '—'}</Stat>
              <Stat label="Vault locked" hint={myOpenPlans.length ? `${myOpenPlans.length} open plan(s)` : undefined}>
                {vault ? <Amount units={vault.locked} /> : '—'}
              </Stat>
            </dl>
          </Card>
        )}

        <Card
          className="span-7"
          title="Guided demo"
          actions={
            <span className="muted">
              {done} of {steps.length} done
            </span>
          }
        >
          <div className="ds-progress" role="progressbar" aria-label="Guided demo progress" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
            <div className="ds-progress__fill" style={{ width: `${(done / steps.length) * 100}%` }} />
          </div>
          <p className="muted">
            Each step is checked against the contract, not stored in the browser. Use it as a checklist for a Testnet run.
            {next ? (
              <>
                {' '}
                Next: <strong>{next.title}</strong>.
              </>
            ) : (
              ' Every step is done.'
            )}
          </p>
          {next && ['connect', 'invoice', 'deposit'].includes(next.id) && <FaucetButton className="guide-faucet" />}
          <ol className="guide-steps">
            {steps.map((st, i) => (
              <li key={st.id} className={st.done ? 'guide-step guide-step--done' : st.id === next?.id ? 'guide-step guide-step--next' : 'guide-step'}>
                <span className="guide-step__mark" aria-hidden="true">
                  {st.done ? <Check size={14} /> : i + 1}
                </span>
                <div className="guide-step__body">
                  <div className="guide-step__title">
                    {st.title}
                    {st.done && <span className="sr-only"> (done)</span>}
                  </div>
                  <p className="muted">{st.detail}</p>
                </div>
                <Link to={st.to} className={st.id === next?.id ? 'btn btn--primary btn--sm' : 'btn btn--ghost btn--sm'}>
                  {st.done ? 'Open' : 'Go'}
                </Link>
              </li>
            ))}
          </ol>
        </Card>

        <Card
          className="span-5"
          title="Open plans"
          actions={
            <Link to="/settlements" className="link-btn">
              All settlements
            </Link>
          }
        >
          {openPlans.length === 0 ? (
            <Empty
              title="No plan is waiting for approval."
              action={
                <Link to="/simulator" className="btn btn--ghost btn--sm">
                  Compute a plan
                </Link>
              }
            />
          ) : (
            <ul className="row-list">
              {openPlans.map((p) => (
                <li key={p.hash}>
                  <Link to={`/settlements/${p.hash}`} className="row-link">
                    <StatusBadge status={p.status} />
                    <Short value={p.hash} copy={false} />
                    <span className="muted">
                      {p.members.length} wallets · {p.lines.length} lines
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  )
}

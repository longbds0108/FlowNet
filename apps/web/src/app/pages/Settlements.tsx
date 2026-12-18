import { Check, Clock } from 'lucide-react'
import { toJson, type PlanView } from '@flownet/schema'

import { download, nowSec, usePlans } from '../data'
import { Link } from '../router'
import { useWallet } from '../state'
import { alias, Card, Empty, PageHead, Short, StatusBadge, relative, time } from '../ui'
import { NoWalletPrimary } from '../WalletActions'

export function Approvals({ plan }: { plan: PlanView }) {
  return (
    <ul className="approvals" aria-label="Approvals">
      {plan.members.map((m, i) => {
        const ok = (plan.approvals & (1 << i)) !== 0
        return (
          <li key={m} className={`approval ${ok ? 'is-ok' : ''}`}>
            {ok ? <Check size={14} aria-hidden="true" /> : <Clock size={14} aria-hidden="true" />}
            <span>{alias(m) ?? `${m.slice(0, 5)}…${m.slice(-3)}`}</span>
            <span className="sr-only">{ok ? 'approved' : 'not yet approved'}</span>
          </li>
        )
      })}
    </ul>
  )
}

function reason(p: PlanView): string {
  const now = nowSec()
  if (p.status === 'Settled') return 'Settled'
  if (p.status === 'Cancelled') return 'Cancelled by a member; funds released'
  if (p.status === 'Expired') return 'Expired; funds released'
  if (now >= p.expiresAt) return 'Deadline passed: anyone can expire it to release locked funds'
  if (p.status === 'Ready') return 'All approvals stored: anyone can settle before the deadline'
  const missing = p.members.filter((_, i) => (p.approvals & (1 << i)) === 0)
  return `Waiting for ${missing.length} approval(s): ${missing.map((m) => alias(m) ?? `${m.slice(0, 5)}…`).join(', ')}`
}

/** Three lines: status and hash; approvals; what happens next and the deadline. */
function Row({ p }: { p: PlanView }) {
  const partial = p.status === 'Approving'
  const n = p.members.length
  const approved = p.members.filter((_, i) => (p.approvals & (1 << i)) !== 0).length
  const size = `${p.lines.length} lines · ${n} wallets`
  return (
    <li className="plan-row">
      <Link to={`/settlements/${p.hash}`} className="plan-row__link">
        <div className="plan-row__top">
          <StatusBadge status={p.status} />
          {partial && <span className="tag tag--warn">Partial approvals</span>}
          <Short value={p.hash} copy={false} />
          <span className="muted plan-row__size">{size}</span>
        </div>
        <Approvals plan={p} />
        <p className="muted plan-row__count">
          {size} · {approved}/{n} approved
        </p>
        <p className="plan-row__reason">
          {p.status === 'Settled' ? '' : `${reason(p)} · `}
          <span className="muted" title={time(p.expiresAt)}>
            Deadline {relative(p.expiresAt)}
          </span>
        </p>
      </Link>
    </li>
  )
}

export default function Settlements() {
  const plans = usePlans()
  const w = useWallet()
  const mine = (p: PlanView) => !w.address || p.members.includes(w.address)
  const open = plans.filter((p) => ['Proposed', 'Approving', 'Ready'].includes(p.status) && mine(p))
  const settled = plans.filter((p) => p.status === 'Settled' && mine(p))
  const closed = plans.filter((p) => (p.status === 'Cancelled' || p.status === 'Expired') && mine(p))

  return (
    <>
      <PageHead
        title="Settlements"
        lead={
          w.address
            ? 'Plans that include this wallet. Each group settles atomically and independently.'
            : 'All plans on this contract. Each group settles atomically and independently.'
        }
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => download('flownet-plans.json', toJson(plans))} disabled={plans.length === 0}>
              Export
            </button>
            <NoWalletPrimary />
            <Link to="/simulator" className={w.canSign ? 'btn btn--primary' : 'btn btn--secondary'}>
              Create plan
            </Link>
          </>
        }
      />
      <Card title={`Open (${open.length})`}>
        {open.length ? (
          <ul className="plan-list">
            {open.map((p) => (
              <Row key={p.hash} p={p} />
            ))}
          </ul>
        ) : (
          <Empty
            title="No open plan."
            action={
              <Link to="/simulator" className="btn btn--ghost btn--sm">
                Compute one
              </Link>
            }
          />
        )}
      </Card>
      <Card title={`Settled (${settled.length})`}>
        {settled.length ? (
          <ul className="plan-list">
            {settled.map((p) => (
              <Row key={p.hash} p={p} />
            ))}
          </ul>
        ) : (
          <Empty title="No settled plan yet." />
        )}
      </Card>
      <Card title={`Cancelled or expired (${closed.length})`}>
        {closed.length ? (
          <ul className="plan-list">
            {closed.map((p) => (
              <Row key={p.hash} p={p} />
            ))}
          </ul>
        ) : (
          <Empty title="None." />
        )}
      </Card>
    </>
  )
}

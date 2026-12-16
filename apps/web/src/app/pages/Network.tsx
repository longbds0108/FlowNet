import { useMemo, useState } from 'react'
import { formatAmountShort, type InvoiceView } from '@flownet/schema'

import { referenceOf, useInvoices, usePlans } from '../data'
import { Link, navigate, useSearch } from '../router'
import { useWallet } from '../state'
import { alias, Amount, Card, Empty, Notice, PageHead, StatusBadge } from '../ui'
import { buildInvite, INVITE_MAX_INVOICES } from '../invite'

/** Copies a link with the open invoices of this view: the group travels in the URL fragment only. */
function CopyGroupInvite({ invoices }: { invoices: InvoiceView[] }) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle')
  const [message, setMessage] = useState('')
  return (
    <button
      className="btn btn--ghost"
      disabled={invoices.length === 0}
      title={invoices.length === 0 ? 'No open invoice to share' : undefined}
      onClick={() => {
        try {
          const wallets = [...new Set(invoices.flatMap((i) => [i.debtor, i.creditor]))]
          const url = buildInvite(window.location.origin, import.meta.env.BASE_URL, {
            wallets,
            invoices: invoices.slice(0, INVITE_MAX_INVOICES).map((i) => i.id),
          })
          void navigator.clipboard.writeText(url).then(
            () => setState('copied'),
            () => setState('error'),
          )
          if (invoices.length > INVITE_MAX_INVOICES) setMessage(`Only the first ${INVITE_MAX_INVOICES} invoices fit in one link.`)
        } catch (e) {
          setState('error')
          setMessage(e instanceof Error ? e.message : String(e))
        }
      }}
    >
      {state === 'copied' ? 'Group link copied' : 'Copy group invite'}
      {state === 'error' && <span className="sr-only"> {message}</span>}
    </button>
  )
}

interface Edge {
  key: string
  debtor: string
  creditor: string
  amount: bigint
  invoices: { inv: InvoiceView; amount: bigint }[]
}

const label = (a: string, me: string | null) => (a === me ? 'You' : (alias(a) ?? `${a.slice(0, 4)}…${a.slice(-3)}`))

function edgesOf(rows: { inv: InvoiceView; amount: bigint }[]): Edge[] {
  const m = new Map<string, Edge>()
  for (const r of rows) {
    if (r.amount === 0n) continue
    const key = `${r.inv.debtor}>${r.inv.creditor}`
    const e = m.get(key) ?? { key, debtor: r.inv.debtor, creditor: r.inv.creditor, amount: 0n, invoices: [] }
    e.amount += r.amount
    e.invoices.push(r)
    m.set(key, e)
  }
  return [...m.values()]
}

function Graph({
  nodes,
  edges,
  me,
  selected,
  onSelect,
}: {
  nodes: string[]
  edges: Edge[]
  me: string | null
  selected: string | null
  onSelect: (k: string | null) => void
}) {
  const W = 560
  const H = 380
  const R = Math.min(W, H) / 2 - 64
  const pos = new Map(
    nodes.map((n, i) => {
      const a = (2 * Math.PI * i) / nodes.length - Math.PI / 2
      return [n, { x: W / 2 + R * Math.cos(a), y: H / 2 + R * Math.sin(a) }]
    }),
  )
  const max = edges.reduce((s, e) => (e.amount > s ? e.amount : s), 1n)
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="net-graph"
      role="img"
      aria-label={`Debt graph: ${nodes.length} wallets, ${edges.length} debts. The table below lists the same data.`}
    >
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
        </marker>
      </defs>
      {edges.map((e) => {
        const a = pos.get(e.debtor)!
        const b = pos.get(e.creditor)!
        const back = edges.some((x) => x.debtor === e.creditor && x.creditor === e.debtor)
        const dx = b.x - a.x
        const dy = b.y - a.y
        const len = Math.hypot(dx, dy) || 1
        const ux = dx / len
        const uy = dy / len
        const off = back ? 10 : 0
        const sx = a.x + ux * 30 - uy * off
        const sy = a.y + uy * 30 + ux * off
        const tx = b.x - ux * 32 - uy * off
        const ty = b.y - uy * 32 + ux * off
        const w = 1.5 + (4 * Number((e.amount * 1000n) / max)) / 1000
        const active = selected === e.key
        return (
          <g key={e.key} className={`net-edge ${active ? 'is-active' : ''}`} onClick={() => onSelect(active ? null : e.key)}>
            <line x1={sx} y1={sy} x2={tx} y2={ty} strokeWidth={w} markerEnd="url(#arrow)" />
            <line x1={sx} y1={sy} x2={tx} y2={ty} strokeWidth={18} className="net-edge__hit" />
            <text x={(sx + tx) / 2 - uy * 12} y={(sy + ty) / 2 + ux * 12} textAnchor="middle" className="net-edge__label">
              {formatAmountShort(e.amount)}
            </text>
          </g>
        )
      })}
      {nodes.map((n) => {
        const p = pos.get(n)!
        const active = selected === n
        return (
          <g key={n} className={`net-node ${n === me ? 'is-me' : ''} ${active ? 'is-active' : ''}`} onClick={() => onSelect(active ? null : n)}>
            <circle cx={p.x} cy={p.y} r={26} />
            <text x={p.x} y={p.y + 4} textAnchor="middle">
              {label(n, me)}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export default function NetworkPage() {
  const w = useWallet()
  const me = w.address
  const { all } = useInvoices()
  const plans = usePlans()
  const search = useSearch()
  const planHash = search.get('plan')
  const plan = plans.find((p) => p.hash === planHash) ?? null
  const [phase, setPhase] = useState<'before' | 'after'>('before')
  const [selected, setSelected] = useState<string | null>(null)

  const byId = useMemo(() => new Map(all.map((i) => [i.id, i])), [all])
  const rows = useMemo(() => {
    if (plan) {
      const settled = plan.status === 'Settled'
      return plan.lines.flatMap((l) => {
        const inv = byId.get(l.invoiceId)
        // a settled line moved exactly one version; if it moved again we cannot rebuild "before"
        if (!inv || (settled && inv.version !== l.expectedVersion + 1n)) return []
        const before = settled ? inv.remaining + l.applied : inv.remaining
        return [{ inv, amount: phase === 'before' ? before : before - l.applied }]
      })
    }
    return all.filter((i) => i.status === 'Open' || i.status === 'Partial').map((inv) => ({ inv, amount: inv.remaining }))
  }, [plan, all, byId, phase])
  const edges = edgesOf(rows)
  const nodes = plan ? plan.members : [...new Set(rows.flatMap((r) => [r.inv.debtor, r.inv.creditor]))].sort()
  const total = edges.reduce((s, e) => s + e.amount, 0n)
  const sel = selected ? (edges.find((e) => e.key === selected) ?? null) : null
  const selNode = selected && nodes.includes(selected) ? selected : null

  return (
    <>
      <PageHead
        title="Network"
        lead="Who owes whom. Arrows point from debtor to creditor; line width follows the amount still owed."
        actions={<CopyGroupInvite invoices={all.filter((i) => i.status === 'Open' || i.status === 'Partial')} />}
      />
      <Card
        title={plan ? 'Plan view' : 'All open invoices'}
        actions={
          <div className="inline-controls">
            <label className="inline-field">
              <span>Show</span>
              <select
                className="input input--sm"
                value={planHash ?? ''}
                onChange={(e) => navigate(e.target.value ? `/network?plan=${e.target.value}` : '/network', { replace: true })}
              >
                <option value="">All open invoices</option>
                {plans.map((p) => (
                  <option key={p.hash} value={p.hash}>
                    Plan {p.hash.slice(0, 8)}… ({p.status})
                  </option>
                ))}
              </select>
            </label>
            {plan && (
              <div className="segmented" role="group" aria-label="Before or after the plan">
                <button className={phase === 'before' ? 'is-active' : ''} aria-pressed={phase === 'before'} onClick={() => setPhase('before')}>
                  Before
                </button>
                <button className={phase === 'after' ? 'is-active' : ''} aria-pressed={phase === 'after'} onClick={() => setPhase('after')}>
                  After
                </button>
              </div>
            )}
          </div>
        }
      >
        {plan && (
          <p className="muted">
            <StatusBadge status={plan.status} />{' '}
            {phase === 'after' && plan.status !== 'Settled' ? 'Projected: this is what the plan would leave if it settles.' : null}{' '}
            <Link to={`/settlements/${plan.hash}`}>Open plan</Link>
          </p>
        )}
        {nodes.length === 0 ? (
          <Empty
            title="No open invoices to draw."
            action={
              <Link to="/invoices" className="btn btn--ghost btn--sm">
                Go to invoices
              </Link>
            }
          />
        ) : (
          <div className="net-layout">
            <Graph nodes={nodes} edges={edges} me={me} selected={selected} onSelect={setSelected} />
            <aside className="net-panel" aria-live="polite">
              <p className="net-panel__total">
                Total owed: <Amount units={total} />
              </p>
              {sel ? (
                <>
                  <h3>
                    {label(sel.debtor, me)} → {label(sel.creditor, me)}
                  </h3>
                  <ul className="plain-list">
                    {sel.invoices.map(({ inv, amount }) => (
                      <li key={inv.id}>
                        <span className="mono">{referenceOf(inv.id) ?? `${inv.id.slice(0, 10)}…`}</span> <Amount units={amount} />{' '}
                        <StatusBadge status={inv.status} />
                      </li>
                    ))}
                  </ul>
                </>
              ) : selNode ? (
                <>
                  <h3>{label(selNode, me)}</h3>
                  <p>
                    Owes <Amount units={edges.filter((e) => e.debtor === selNode).reduce((s, e) => s + e.amount, 0n)} />
                  </p>
                  <p>
                    Is owed <Amount units={edges.filter((e) => e.creditor === selNode).reduce((s, e) => s + e.amount, 0n)} />
                  </p>
                  {plan && (
                    <p>
                      Plan net:{' '}
                      {(() => {
                        const n = plan.nets[plan.members.indexOf(selNode)]
                        return n > 0n ? (
                          <>
                            pays <Amount units={n} />
                          </>
                        ) : n < 0n ? (
                          <>
                            receives <Amount units={-n} />
                          </>
                        ) : (
                          'nothing moves'
                        )
                      })()}
                    </p>
                  )}
                </>
              ) : (
                <p className="muted">Select a wallet or an arrow for details.</p>
              )}
            </aside>
          </div>
        )}
      </Card>

      <Card title="Same data as a table">
        {plan && plan.status === 'Settled' && (
          <Notice tone="info">
            For a settled plan, "before" is rebuilt from the current amount plus what the plan applied. Invoices changed again since then are left out.
          </Notice>
        )}
        <div className="table-wrap">
          <table className="table table--cards">
            <thead>
              <tr>
                <th>Debtor</th>
                <th>Creditor</th>
                <th className="num">Amount owed</th>
                <th className="num">Invoices</th>
              </tr>
            </thead>
            <tbody>
              {edges.map((e) => (
                <tr key={e.key}>
                  <td data-label="Debtor">{label(e.debtor, me)}</td>
                  <td data-label="Creditor">{label(e.creditor, me)}</td>
                  <td data-label="Amount owed" className="num">
                    <Amount units={e.amount} />
                  </td>
                  <td data-label="Invoices" className="num">
                    {e.invoices.length}
                  </td>
                </tr>
              ))}
              {edges.length === 0 && (
                <tr>
                  <td colSpan={4} className="muted">
                    Nothing owed.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

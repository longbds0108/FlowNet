import { useRef } from 'react'
import { ArrowRight, Check, CircleDashed, Clock, Lock, ShieldCheck, Users, Wallet } from 'lucide-react'
import { SectionHeading } from '../ui/SectionHeading'
import { Reveal } from '../ui/Reveal'
import { exampleInvoices, runScenario, type ScenarioResult } from '../../data/settlementExample'
import { fmt } from '../../lib/format'
import { useInViewport } from '../../hooks/useInViewport'

const full = runScenario(3_000)
const short = runScenario(1_000)

export function FeatureBento() {
  return (
    <section className="section bento-section" id="product" aria-labelledby="features-title">
      <div className="container">
        <SectionHeading
          id="features-title"
          eyebrow="Product"
          title="Built for real-world settlement challenges."
          description="Designed for groups where funds are uneven, approvals arrive at different times and every party needs its own proof."
        />

        <div className="bento">
          <Reveal className="bento-card bento-card--adaptive" as="article">
            <CardText
              kicker="Adaptive settlement"
              title="A short participant shrinks the plan, not the whole settlement."
              body="When funds fall short, the solver recalculates to the largest reduction the deposits allow and lists what is left."
            />
            <AdaptiveArt />
          </Reveal>

          <Reveal className="bento-card bento-card--vault" as="article" delay={0.06}>
            <CardText
              kicker="Pre-funded vault"
              title="Deposit once. Use only what you approve."
              body="Available and locked funds are tracked separately. Unlocked funds can be withdrawn at any time."
            />
            <VaultArt />
          </Reveal>

          <Reveal className="bento-card bento-card--approval" as="article">
            <ApprovalArt />
            <CardText
              kicker="Multi-party approval"
              title="Nothing moves until everyone signs."
              body="Each member approves the same plan hash, including members with a zero net position."
              compact
            />
          </Reveal>

          <Reveal className="bento-card bento-card--verify" as="article" delay={0.06}>
            <TerminalArt />
            <CardText
              kicker="Independent verification"
              title="Recompute the result yourself."
              body="A verifier rebuilds totals and hashes from raw inputs instead of trusting the solver."
              compact
            />
          </Reveal>

          <Reveal className="bento-card bento-card--resilience" as="article" delay={0.12}>
            <ResilienceArt />
            <CardText
              kicker="Settlement resilience"
              title="One stalled group never blocks another."
              body="Each group has its own invoices, approvals and transaction. Atomicity stops at the group boundary."
              compact
            />
          </Reveal>

          <Reveal className="bento-card bento-card--receipt" as="article">
            <div className="receipt-layout">
              <CardText
                kicker="Financial transparency"
                title="A receipt every participant can read line by line."
                body="Before, applied and after for each invoice, the net cash each party moved, and the order in which approvals arrived."
              />
              <ReceiptArt />
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  )
}

function CardText({ kicker, title, body, compact }: { kicker: string; title: string; body: string; compact?: boolean }) {
  return (
    <div className={`bento-card__text${compact ? ' is-compact' : ''}`}>
      <p className="bento-card__kicker mono">{kicker}</p>
      <h3 className="card-title">{title}</h3>
      <p className="bento-card__body">{body}</p>
    </div>
  )
}

function MiniGraph({ r, label, tone }: { r: ScenarioResult; label: string; tone: 'plan' | 'recalc' }) {
  const pts = { A: [46, 40], B: [196, 62], C: [112, 150] } as const
  return (
    <figure className={`mini-graph mini-graph--${tone}`}>
      <svg viewBox="0 0 240 190" aria-hidden="true">
        {exampleInvoices.map((inv, i) => {
          const [x1, y1] = pts[inv.debtor]
          const [x2, y2] = pts[inv.creditor]
          const left = r.residual[i]
          return (
            <line
              key={inv.id}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              className={`mini-graph__edge${left === 0 ? ' is-paid' : ''}`}
              style={{ strokeWidth: left === 0 ? 1.5 : 1.5 + (left / 10_000) * 8 }}
            />
          )
        })}
        {(Object.entries(pts) as [keyof typeof pts, readonly [number, number]][]).map(([id, [x, y]]) => {
          const d = r.netDebit[id]
          return (
            <g key={id} transform={`translate(${x} ${y})`} className="mini-graph__node">
              <circle r="17" className={d > 0 ? 'is-pay' : d < 0 ? 'is-recv' : ''} />
              <text y="5" textAnchor="middle">
                {id}
              </text>
            </g>
          )
        })}
      </svg>
      <figcaption>
        <span className="mini-graph__label">{label}</span>
        <span className="financial-number">
          A funds {fmt(r.liquidity)} · {fmt(r.cleared)} cleared
        </span>
        <span className="mini-graph__left financial-number">{r.remaining === 0 ? 'Nothing left' : `${fmt(r.remaining)} left on A→B`}</span>
      </figcaption>
    </figure>
  )
}

function AdaptiveArt() {
  return (
    <div className="adaptive-art" aria-label="Plan before and after recalculation" role="img">
      <MiniGraph r={full} label="Full plan" tone="plan" />
      <div className="adaptive-art__arrow" aria-hidden="true">
        <span className="mono">A has 1,000</span>
        <ArrowRight size={18} strokeWidth={1.8} />
        <span className="mono">recalculate</span>
      </div>
      <MiniGraph r={short} label="Recalculated" tone="recalc" />
    </div>
  )
}

function VaultArt() {
  const ref = useRef<HTMLDivElement>(null)
  const seen = useInViewport(ref, { once: true, threshold: 0.4 })
  // Spec T27: A deposits 3, approves a plan that uses 1. After settlement, 2 stay available.
  const rows = [
    { k: 'available', label: 'Available', v: 2_000, icon: Wallet },
    { k: 'locked', label: 'Locked by plan', v: 1_000, icon: Lock },
    { k: 'settled', label: 'Settled', v: 0, icon: Check },
  ] as const
  const total = 3_000
  return (
    <div ref={ref} className={`vault-art${seen ? ' is-seen' : ''}`}>
      <div className="vault-art__head">
        <span>Company A · vault balance</span>
        <span className="financial-number">{fmt(total)} FUSD</span>
      </div>
      <div className="vault-art__bar" aria-hidden="true">
        <span className="vault-art__seg vault-art__seg--available" style={{ flexGrow: 2 }} />
        <span className="vault-art__seg vault-art__seg--locked" style={{ flexGrow: 1 }} />
      </div>
      <ul className="vault-art__rows">
        {rows.map((r) => {
          const Icon = r.icon
          return (
            <li key={r.k} className={`vault-art__row vault-art__row--${r.k}`}>
              <span className="vault-art__key">
                <Icon size={14} strokeWidth={1.9} aria-hidden="true" />
                {r.label}
              </span>
              <span className="financial-number">{fmt(r.v)}</span>
            </li>
          )
        })}
      </ul>
      <p className="caption">Sample: 3,000 deposited, a plan locks 1,000. Only the 2,000 available can be withdrawn now.</p>
    </div>
  )
}

function ApprovalArt() {
  const rows = [
    { id: 'A', state: 'approved', note: 'Locks 1,000' },
    { id: 'B', state: 'approved', note: 'Net 0' },
    { id: 'C', state: 'pending', note: 'Receives 1,000' },
  ] as const
  return (
    <div className="approval-art">
      <ul>
        {rows.map((r) => (
          <li key={r.id} className={`approval-art__row is-${r.state}`}>
            <span className="approval-art__avatar">{r.id}</span>
            <span className="approval-art__name">
              Company {r.id}
              <span className="caption">{r.note}</span>
            </span>
            {r.state === 'approved' ? (
              <span className="chip chip--ok">
                <Check size={11} strokeWidth={2.6} aria-hidden="true" /> Approved
              </span>
            ) : (
              <span className="chip chip--warn">
                <CircleDashed size={11} strokeWidth={2.4} className="approval-art__spin" aria-hidden="true" /> Pending
              </span>
            )}
          </li>
        ))}
      </ul>
      <div className="approval-art__foot">
        <Users size={14} strokeWidth={1.8} aria-hidden="true" /> 2 of 3 approvals · settle unlocks at 3 of 3
      </div>
    </div>
  )
}

function TerminalArt() {
  const ref = useRef<HTMLDivElement>(null)
  const seen = useInViewport(ref, { once: true, threshold: 0.4 })
  const lines = [
    { t: 'cmd', s: 'verify ./evidence/sample' },
    { t: 'ok', s: 'inputs parsed       3 invoices' },
    { t: 'ok', s: 'net positions sum   0' },
    { t: 'ok', s: 'G 23,000 · L 1,000  recomputed' },
    { t: 'warn', s: 'on-chain receipt    NOT_RUN' },
    { t: 'dim', s: 'exit 2 · evidence incomplete' },
  ]
  return (
    <div ref={ref} className={`terminal${seen ? ' is-seen' : ''}`}>
      <div className="terminal__bar">
        <span className="terminal__dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="terminal__title">verifier</span>
        <span className="terminal__demo">Demo</span>
      </div>
      <pre className="terminal__body" aria-label="Demo verifier output on sample data. On-chain receipt not checked.">
        {lines.map((l, i) => (
          <span key={i} className={`terminal__line terminal__line--${l.t}`} style={{ animationDelay: `${i * 140}ms` }}>
            {l.t === 'cmd' ? '$ ' : l.t === 'ok' ? '✓ ' : l.t === 'warn' ? '… ' : '  '}
            {l.s}
            {'\n'}
          </span>
        ))}
      </pre>
    </div>
  )
}

function ResilienceArt() {
  return (
    <div className="resilience-art">
      <div className="group-tile group-tile--done">
        <div className="group-tile__nodes" aria-hidden="true">
          <span>A</span>
          <span>B</span>
          <span>C</span>
        </div>
        <p className="group-tile__name">Group 1</p>
        <span className="chip chip--ok">
          <ShieldCheck size={11} strokeWidth={2.2} aria-hidden="true" /> Settled
        </span>
      </div>
      <div className="group-tile group-tile--wait">
        <div className="group-tile__nodes" aria-hidden="true">
          <span>D</span>
          <span>E</span>
        </div>
        <p className="group-tile__name">Group 2</p>
        <span className="chip chip--warn">
          <Clock size={11} strokeWidth={2.2} aria-hidden="true" /> Awaiting E
        </span>
      </div>
    </div>
  )
}

function ReceiptArt() {
  const timeline = ['Plan proposed', 'A approved', 'B approved', 'C approved', 'Settled in one call']
  return (
    <div className="receipt-art">
      <div className="receipt-art__table-wrap">
        <div className="receipt-art__head">
          <span>Settlement receipt</span>
          <span className="receipt-art__tag">Sample · not an on-chain record</span>
        </div>
        <table className="receipt-table">
          <caption className="sr-only">Sample settlement receipt for the 1,000 FUSD scenario</caption>
          <thead>
            <tr>
              <th scope="col">Invoice</th>
              <th scope="col">Route</th>
              <th scope="col">Before</th>
              <th scope="col">Applied</th>
              <th scope="col">After</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {exampleInvoices.map((inv, i) => (
              <tr key={inv.id}>
                <th scope="row" className="mono">
                  {inv.ref}
                </th>
                <td>
                  {inv.debtor} → {inv.creditor}
                </td>
                <td className="financial-number">{fmt(inv.amount)}</td>
                <td className="financial-number">−{fmt(short.applied[i])}</td>
                <td className="financial-number">{fmt(short.residual[i])}</td>
                <td>{short.residual[i] === 0 ? <span className="chip chip--ok">Paid</span> : <span className="chip chip--warn">Partial</span>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={2}>
                Net cash
              </th>
              <td colSpan={4} className="financial-number">
                A −{fmt(short.netDebit.A)} · B {fmt(Math.abs(short.netDebit.B))} · C +{fmt(-short.netDebit.C)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <ol className="timeline">
        {timeline.map((t, i) => (
          <li key={t} className={i === timeline.length - 1 ? 'is-final' : ''}>
            <span className="timeline__dot" aria-hidden="true" />
            <span className="timeline__n mono">{String(i + 1).padStart(2, '0')}</span>
            <span>{t}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

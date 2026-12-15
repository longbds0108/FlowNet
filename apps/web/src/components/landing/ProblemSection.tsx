import { useRef } from 'react'
import { CalendarClock, Check, FileSpreadsheet, Lock, X, type LucideIcon } from 'lucide-react'
import { SectionHeading } from '../ui/SectionHeading'
import { CompanyGlyph } from './CompanyGlyph'
import { problems } from '../../data/landingContent'
import { exampleInvoices, totalObligations } from '../../data/settlementExample'
import { useActiveIndex } from '../../hooks/useActiveIndex'
import { useInViewport } from '../../hooks/useInViewport'
import { fmt } from '../../lib/format'

const icons: LucideIcon[] = [Lock, CalendarClock, FileSpreadsheet]

export function ProblemSection() {
  const { active, setActive, register } = useActiveIndex(problems.length)
  const artRef = useRef<HTMLDivElement>(null)
  const artInView = useInViewport(artRef)
  const scenes = [<LockedCapital key="locked" />, <CircularWait key="wait" />, <Reconciliation key="recon" />]

  return (
    <section className="section problem" aria-labelledby="problem-title">
      <div className="container problem__grid">
        <div className="problem__copy">
          <SectionHeading
            id="problem-title"
            eyebrow="The problem"
            title="Money gets stuck between invoices."
            description="Businesses often owe money to one another while waiting for their own invoices to be paid."
          />
          <ol className="problem__list">
            {problems.map((p, i) => {
              const Icon = icons[i]
              return (
                <li
                  key={p.n}
                  ref={register(i)}
                  className={`problem-item${active === i ? ' is-active' : ''}`}
                  onMouseEnter={() => setActive(i)}
                >
                  <button type="button" className="problem-item__btn" aria-pressed={active === i} onClick={() => setActive(i)}>
                    <span className="problem-item__n mono">{p.n}</span>
                    <span className="problem-item__icon">
                      <Icon size={20} strokeWidth={1.6} aria-hidden="true" />
                    </span>
                    <span className="problem-item__text">
                      <span className="problem-item__title">{p.title}</span>
                      <span className="problem-item__body">{p.body}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </div>

        <div className="problem__art-wrap">
          <div ref={artRef} className="problem__art" data-paused={!artInView}>
            <div className="window-bar">
              <span className="window-bar__dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="window-bar__title">Accounts payable · sample</span>
              <span className="window-bar__tag">Illustration</span>
            </div>
            <div className="problem__tabs" aria-hidden="true">
              {problems.map((p, i) => (
                <span key={p.n} className={active === i ? 'is-active' : ''}>
                  <span className="label-full">{p.title}</span>
                  <span className="label-short">{p.short}</span>
                </span>
              ))}
            </div>
            {/* All scenes share one grid cell, so the panel height never changes while scrolling. */}
            <div className="problem__stage">
              {scenes.map((scene, i) => (
                <div key={i} className={`problem__scene${active === i ? ' is-active' : ''}`} aria-hidden={active !== i}>
                  {scene}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function LockedCapital() {
  return (
    <div className="scene-locked">
      <ul className="inv-rows">
        {exampleInvoices.map((inv, i) => (
          <li key={inv.id} className="inv-row" style={{ animationDelay: `${i * 70}ms` }}>
            <CompanyGlyph id={inv.debtor} size={24} />
            <span className="inv-row__ref mono">{inv.ref}</span>
            <span className="inv-row__route">
              {inv.debtor} owes {inv.creditor}
            </span>
            <span className="inv-row__amount financial-number">{fmt(inv.amount)}</span>
            <span className="chip chip--warn">
              <Lock size={11} strokeWidth={2.2} aria-hidden="true" /> Unpaid
            </span>
          </li>
        ))}
      </ul>
      <div className="locked-total">
        <div>
          <p className="caption">Value waiting on other invoices</p>
          <p className="locked-total__value financial-number">
            {fmt(totalObligations)} <span>USDC</span>
          </p>
        </div>
        <div className="locked-bar" aria-hidden="true">
          {exampleInvoices.map((inv) => (
            <span key={inv.id} className={`locked-bar__seg locked-bar__seg--${inv.debtor}`} style={{ flexGrow: inv.amount }} />
          ))}
        </div>
        <p className="caption">Every company is owed money and owes money at the same time.</p>
      </div>
    </div>
  )
}

function CircularWait() {
  const lines = [
    { who: 'A', text: 'waits for C’s 7,000 before paying B' },
    { who: 'B', text: 'waits for A’s 10,000 before paying C' },
    { who: 'C', text: 'waits for B’s 8,000 before paying A' },
  ] as const
  return (
    <div className="scene-wait">
      <svg viewBox="0 0 220 200" className="wait-loop" aria-hidden="true">
        <defs>
          <marker id="wait-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M1 1 L8 5 L1 9" fill="none" stroke="#b76b00" strokeWidth="1.6" strokeLinecap="round" />
          </marker>
        </defs>
        <circle cx="110" cy="104" r="66" className="wait-loop__ring" />
        <path d="M132.6 42 A66 66 0 0 1 175 115.5" className="wait-loop__arc" markerEnd="url(#wait-arrow)" />
        <path d="M152.4 154.6 A66 66 0 0 1 67.6 154.6" className="wait-loop__arc" markerEnd="url(#wait-arrow)" />
        <path d="M45 115.5 A66 66 0 0 1 87.4 42" className="wait-loop__arc" markerEnd="url(#wait-arrow)" />
        {(
          [
            ['A', 110, 38],
            ['B', 167.2, 137],
            ['C', 52.8, 137],
          ] as const
        ).map(([id, x, y]) => (
          <g key={id} transform={`translate(${x} ${y})`}>
            <circle r="17" className="wait-loop__node" />
            <text y="5" textAnchor="middle" className="wait-loop__label">
              {id}
            </text>
          </g>
        ))}
        <text x="110" y="100" textAnchor="middle" className="wait-loop__center">
          Circular
        </text>
        <text x="110" y="116" textAnchor="middle" className="wait-loop__center">
          wait
        </text>
      </svg>
      <ul className="wait-lines">
        {lines.map((l) => (
          <li key={l.who}>
            <CompanyGlyph id={l.who} size={22} />
            <span>
              <strong>{l.who}</strong> {l.text}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Reconciliation() {
  const rows = [
    { ref: 'INV-001', a: '10,000', b: '10,000', c: '—', ok: true },
    { ref: 'INV-002', a: '—', b: '8,000', c: '8,000', ok: true },
    { ref: 'INV-003', a: '7,000', b: '—', c: '6,500', ok: false },
  ]
  return (
    <div className="scene-recon">
      <table className="recon-table">
        <caption className="sr-only">Illustrative reconciliation across three separate ledgers</caption>
        <thead>
          <tr>
            <th scope="col">Ref</th>
            {(['A', 'B', 'C'] as const).map((who) => (
              <th key={who} scope="col">
                <span className="label-full">{who}’s books</span>
                <span className="label-short" aria-hidden="true">
                  {who}
                </span>
              </th>
            ))}
            <th scope="col">
              <span className="label-full">Status</span>
              <span className="label-short sr-only">Status</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.ref} className={r.ok ? '' : 'is-bad'}>
              <th scope="row" className="mono">
                <span className="recon-prefix">INV-</span>
                {r.ref.slice(4)}
              </th>
              <td className="financial-number">{r.a}</td>
              <td className="financial-number">{r.b}</td>
              <td className="financial-number">{r.c}</td>
              <td>
                {r.ok ? (
                  <span className="chip chip--ok">
                    <Check size={11} strokeWidth={2.6} aria-hidden="true" />
                    <span className="recon-status">Matched</span>
                  </span>
                ) : (
                  <span className="chip chip--bad">
                    <X size={11} strokeWidth={2.6} aria-hidden="true" />
                    <span className="recon-status">Mismatch</span>
                  </span>
                )}
              </td>
            </tr>
          ))}
          <tr className="is-pending">
            <th scope="row" className="mono">
              Offset
            </th>
            <td colSpan={3}>Partial offset agreed by email</td>
            <td>
              <span className="chip chip--warn">Unsigned</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p className="caption">Three ledgers, three versions of the truth. Each partial offset needs another round of email.</p>
    </div>
  )
}

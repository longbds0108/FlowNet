import { ArrowDown, ArrowRight, Check, FileCheck2, Lock } from 'lucide-react'
import { CompanyGlyph } from './CompanyGlyph'
import { FlowNetMark } from '../ui/Logo'
import { companies, exampleInvoices, heroScenario } from '../../data/settlementExample'
import { fmt } from '../../lib/format'

const result = heroScenario
const net = (id: 'A' | 'B' | 'C') => result.netDebit[id]

/** One illustration per How-it-works step, all on the sample 10/8/7 data. */
export function StepArtwork({ step }: { step: number }) {
  return (
    <div className="step-art" data-step={step}>
      <div className="step-art__head">
        <span className="mono">Step {String(step + 1).padStart(2, '0')}</span>
        <span className="step-art__tag">Sample data</span>
      </div>
      <div className="step-art__body">
        {step === 0 && <Register />}
        {step === 1 && <Fund />}
        {step === 2 && <Calculate />}
        {step === 3 && <Approve />}
        {step === 4 && <Settle />}
        {step === 5 && <Verify />}
      </div>
    </div>
  )
}

function Register() {
  return (
    <div className="sa-register">
      {exampleInvoices.map((inv, i) => (
        <div key={inv.id} className="sa-invoice" style={{ animationDelay: `${i * 90}ms` }}>
          <div className="sa-invoice__top">
            <span className="mono">{inv.ref}</span>
            <span className="chip chip--ok">
              <Check size={11} strokeWidth={2.6} aria-hidden="true" /> Confirmed by {inv.debtor}
            </span>
          </div>
          <div className="sa-invoice__mid">
            <span>
              {inv.creditor} invoices {inv.debtor}
            </span>
            <span className="financial-number">{fmt(inv.amount)} FUSD</span>
          </div>
          <div className="sa-invoice__foot">
            <FileCheck2 size={13} strokeWidth={1.8} aria-hidden="true" /> Document hash matches on both sides
          </div>
        </div>
      ))}
    </div>
  )
}

function Fund() {
  const rows = companies.map((c) => ({ ...c, available: c.id === 'A' ? result.liquidity : 0 }))
  return (
    <div className="sa-fund">
      <div className="sa-fund__wallet">
        <CompanyGlyph id="A" size={28} />
        <div>
          <p className="sa-label">Company A wallet</p>
          <p className="financial-number">−{fmt(result.liquidity)} FUSD</p>
        </div>
      </div>
      <div className="sa-fund__arrow" aria-hidden="true">
        <ArrowDown size={18} strokeWidth={1.8} />
        <span className="mono">deposit</span>
      </div>
      <div className="sa-vault">
        <div className="sa-vault__head">
          <Lock size={14} strokeWidth={1.9} aria-hidden="true" />
          <span>Settlement vault</span>
        </div>
        {rows.map((r) => (
          <div key={r.id} className="sa-vault__row">
            <span>{r.name}</span>
            <span className="sa-vault__bar">
              <span style={{ transform: `scaleX(${r.available / result.liquidity || 0})` }} />
            </span>
            <span className="financial-number">{fmt(r.available)}</span>
          </div>
        ))}
        <p className="caption">B and C deposit nothing in this example.</p>
      </div>
    </div>
  )
}

function Calculate() {
  const pts = { A: [60, 46], B: [250, 70], C: [150, 176] } as const
  const edges = exampleInvoices.map((inv, i) => ({ ...inv, x: result.applied[i] }))
  return (
    <div className="sa-calc">
      <svg viewBox="0 0 310 220" className="sa-calc__graph" aria-hidden="true">
        {edges.map((e) => {
          const [x1, y1] = pts[e.debtor]
          const [x2, y2] = pts[e.creditor]
          const mx = (x1 + x2) / 2
          const my = (y1 + y2) / 2
          return (
            <g key={e.id}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} className="sa-calc__edge" />
              <rect x={mx - 30} y={my - 11} width="60" height="22" rx="11" className="sa-calc__pill" />
              <text x={mx} y={my + 4} textAnchor="middle" className="sa-calc__pill-text">
                {fmt(e.x)}
              </text>
            </g>
          )
        })}
        {Object.entries(pts).map(([id, [x, y]]) => (
          <g key={id} transform={`translate(${x} ${y})`}>
            <circle r="18" className="sa-calc__node" />
            <text y="5" textAnchor="middle" className="sa-calc__node-text">
              {id}
            </text>
          </g>
        ))}
      </svg>
      <dl className="sa-calc__out">
        <div>
          <dt>Cleared (G)</dt>
          <dd className="financial-number">{fmt(result.cleared)}</dd>
        </div>
        <div>
          <dt>Money moved (L)</dt>
          <dd className="financial-number">{fmt(result.netFunding)}</dd>
        </div>
        <div>
          <dt>Left over</dt>
          <dd className="financial-number">{fmt(result.remaining)}</dd>
        </div>
      </dl>
    </div>
  )
}

function Approve() {
  const rows = [
    { id: 'A' as const, what: `Locks ${fmt(net('A'))} FUSD`, sub: 'Payable to B drops 10,000 → 2,000' },
    { id: 'B' as const, what: 'No funds locked', sub: 'Payable and receivable both drop by 8,000' },
    { id: 'C' as const, what: `Receives ${fmt(-net('C'))} FUSD`, sub: 'Receivable from B cleared, payable to A cleared' },
  ]
  return (
    <div className="sa-approve">
      <div className="sa-approve__plan">
        <span className="sa-label">Plan under review</span>
        <span className="mono">One plan hash · signed by all three</span>
      </div>
      <ul>
        {rows.map((r, i) => (
          <li key={r.id} className="sa-approve__row" style={{ animationDelay: `${i * 120}ms` }}>
            <CompanyGlyph id={r.id} size={26} />
            <div className="sa-approve__text">
              <p>{r.what}</p>
              <p className="caption">{r.sub}</p>
            </div>
            <span className="chip chip--ok">
              <Check size={11} strokeWidth={2.6} aria-hidden="true" /> Approved
            </span>
          </li>
        ))}
      </ul>
      <div className="sa-approve__meter" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <p className="caption">3 of 3 approvals recorded. B approves even though it moves no money.</p>
    </div>
  )
}

function Settle() {
  const ops = [
    ...exampleInvoices.map((inv, i) => ({
      k: inv.id,
      text: `${inv.ref}: reduce by ${fmt(result.applied[i])}`,
      out: result.residual[i] === 0 ? 'Paid' : `${fmt(result.residual[i])} left`,
    })),
    { k: 'pay', text: `Vault pays C ${fmt(-net('C'))} FUSD`, out: 'Transfer' },
  ]
  return (
    <div className="sa-settle">
      <div className="sa-settle__call">
        <FlowNetMark size={20} />
        <span className="mono">settle(plan)</span>
        <span className="chip chip--brand">1 invocation</span>
      </div>
      <ol className="sa-settle__ops">
        {ops.map((o, i) => (
          <li key={o.k} style={{ animationDelay: `${i * 110}ms` }}>
            <span className="sa-settle__idx mono">{i + 1}</span>
            <span>{o.text}</span>
            <span className="sa-settle__out mono">{o.out}</span>
          </li>
        ))}
      </ol>
      <div className="sa-settle__atomic">
        <span className="sa-settle__bracket" aria-hidden="true" />
        <p>All steps succeed together, or the whole call reverts.</p>
      </div>
    </div>
  )
}

function Verify() {
  return (
    <div className="sa-verify">
      <table className="mini-table">
        <caption className="sr-only">Sample receipt for the 1,000 FUSD scenario</caption>
        <thead>
          <tr>
            <th scope="col">Invoice</th>
            <th scope="col">Before</th>
            <th scope="col">Applied</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          {exampleInvoices.map((inv, i) => (
            <tr key={inv.id}>
              <th scope="row" className="mono">
                {inv.debtor} <ArrowRight size={11} aria-hidden="true" /> {inv.creditor}
              </th>
              <td className="financial-number">{fmt(inv.amount)}</td>
              <td className="financial-number">−{fmt(result.applied[i])}</td>
              <td className="financial-number">{fmt(result.residual[i])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="sa-verify__checks">
        <li>
          <Check size={13} strokeWidth={2.6} aria-hidden="true" /> Net positions sum to zero
        </li>
        <li>
          <Check size={13} strokeWidth={2.6} aria-hidden="true" /> Every member approved the same plan
        </li>
        <li>
          <Check size={13} strokeWidth={2.6} aria-hidden="true" /> Payout matches the plan: C +{fmt(-net('C'))}
        </li>
      </ul>
      <p className="caption">Local recomputation of sample data. Not an on-chain receipt.</p>
    </div>
  )
}

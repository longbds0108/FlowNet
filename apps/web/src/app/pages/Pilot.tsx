/**
 * /pilot: who a FlowNet pilot would suit, the four-week process, what is public
 * on chain and what stays off chain, a contact form that only opens an email
 * draft, and a liquidity estimate that runs on the user's own CSV.
 */
import { useState } from 'react'
import { formatAmount, parseAmount, planNetwork, previewCsv, UNIT, type PlannerInvoice } from '@flownet/schema'

import { DEPLOYMENT } from '../config'
import { Amount, Card, Notice, PageHead, Stat } from '../ui'

/** Set VITE_PILOT_EMAIL at build time. Without it the form stays disabled: no fake address. */
const PILOT_EMAIL = (import.meta.env.VITE_PILOT_EMAIL as string | undefined)?.trim() || ''

const WHO = [
  { title: 'Supplier chains', text: 'A buyer and its suppliers who invoice each other for the same products or services.' },
  { title: 'SME clusters', text: 'Small firms in one industrial area or market that owe each other for subcontracted work.' },
  { title: 'Trade associations', text: 'Members who already trust a shared association, and who would consent to share invoices among themselves.' },
]

const WEEKS = [
  {
    week: 1,
    title: 'Agree',
    text: 'Confirm the participants, the purpose and what is shared. Each participant consents in writing and creates a Testnet wallet.',
  },
  {
    week: 2,
    title: 'Load and accept',
    text: 'Each creditor imports its invoices from a CSV, checks the preview and signs each row. Each debtor accepts or rejects its own invoices.',
  },
  {
    week: 3,
    title: 'Plan and settle',
    text: 'The planner proposes plans in order. Every participant reviews its own change and approves the same hash. Settlement moves FUSD test tokens only.',
  },
  {
    week: 4,
    title: 'Review',
    text: 'Verify every settlement from its evidence bundle, record what was hard to do, and decide whether to continue. Nothing here touches real money.',
  },
]

const PUBLIC_ON_CHAIN = [
  'Wallet addresses (pseudonymous, but anyone who knows who owns one can link it)',
  'Invoice amounts, due dates and remaining balances',
  'Invoice commitments: a salted hash of the document, not the document',
  'Plan hashes, approvals, settlements and the receipt digest',
]
const OFF_CHAIN = [
  'The invoice documents, line items and contract terms',
  'Invoice reference text and any name or label you attach',
  'The CSV file itself, which stays in the browser',
  'Which real company a wallet belongs to',
]

export default function Pilot() {
  const [name, setName] = useState('')
  const [org, setOrg] = useState('')
  const [role, setRole] = useState('')
  const [msg, setMsg] = useState('')

  const subject = encodeURIComponent('FlowNet pilot enquiry (Testnet only)')
  const body = encodeURIComponent(
    `Name: ${name}\nOrganisation: ${org}\nRole: ${role}\n\n${msg}\n\n(Sent from the FlowNet pilot page. Testnet only, no real money.)`,
  )

  return (
    <>
      <PageHead
        title="Pilot"
        lead="A four-week trial on Stellar Testnet with a small group that already owes each other money. It is a test with FUSD test tokens, not a commercial service."
      />
      <Notice tone="warn">
        No pilot has been run. There are 0 pilot partners and 0 interviews so far. The groups below are candidates to approach, not customers.
      </Notice>

      <Card title="Who it might suit">
        <ul className="plain-list">
          {WHO.map((w) => (
            <li key={w.title}>
              <strong>{w.title}.</strong> {w.text}
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Four weeks, step by step">
        <ol className="guide-steps">
          {WEEKS.map((s) => (
            <li key={s.week} className="guide-step">
              <span className="guide-step__mark" aria-hidden="true">
                {s.week}
              </span>
              <div className="guide-step__body">
                <div className="guide-step__title">{s.title}</div>
                <p className="muted">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <div className="pilot-grid">
        <Card title="Public on chain">
          <ul className="plain-list">
            {PUBLIC_ON_CHAIN.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </Card>
        <Card title="Kept off chain">
          <ul className="plain-list">
            {OFF_CHAIN.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </Card>
      </div>
      <p className="muted">
        Privacy in one line: the chain shows amounts between wallets, not what the invoices are for. Anyone with the wallet addresses can still see the amounts,
        so only share addresses with consenting parties.
      </p>

      <Card title="Get in touch">
        {PILOT_EMAIL ? (
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault()
              window.location.href = `mailto:${PILOT_EMAIL}?subject=${subject}&body=${body}`
            }}
          >
            <label>
              Name
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </label>
            <label>
              Organisation
              <input className="input" value={org} onChange={(e) => setOrg(e.target.value)} />
            </label>
            <label>
              Role
              <input className="input" value={role} onChange={(e) => setRole(e.target.value)} />
            </label>
            <label>
              What would you test?
              <textarea className="input" rows={4} value={msg} onChange={(e) => setMsg(e.target.value)} />
            </label>
            <button className="btn btn--primary" type="submit">
              Open an email draft
            </button>
            <p className="field-hint">This opens your own email app with the text filled in. Nothing is collected or stored by FlowNet.</p>
          </form>
        ) : (
          <Notice tone="info">TODO (human): set VITE_PILOT_EMAIL at build time to enable the contact form. It stays disabled until then.</Notice>
        )}
      </Card>

      <LiquidityEstimate />
    </>
  )
}

/** Estimate on the user's own CSV. It is not market data and not a saving claim. */
function LiquidityEstimate() {
  const [rows, setRows] = useState<PlannerInvoice[] | null>(null)
  const [errors, setErrors] = useState(0)
  const [liquidity, setLiquidity] = useState('0')
  const [fileName, setFileName] = useState('')

  const amount = (() => {
    try {
      return parseAmount(liquidity)
    } catch {
      return null
    }
  })()

  const result =
    rows && amount !== null
      ? planNetwork(rows, Object.fromEntries([...new Set(rows.flatMap((r) => [r.debtor, r.creditor]))].map((w) => [w, amount * UNIT])))
      : null
  const face = rows?.reduce((s, r) => s + r.remaining, 0n) ?? 0n

  const onFile = async (file: File) => {
    const preview = previewCsv(await file.text(), { asset: DEPLOYMENT.asset.code })
    setFileName(file.name)
    setErrors(preview.errors.length)
    setRows(preview.accepted.map((r) => ({ id: r.reference, debtor: r.debtor, creditor: r.creditor, remaining: r.amount, version: 0n })))
  }

  return (
    <Card title="Liquidity estimate on your own invoices">
      <p className="muted">
        Upload your invoices in the same CSV format as /invoices. The estimate runs in this browser and nothing is sent. It is an estimate on the data you
        enter, not market data, and not a promise of savings.
      </p>
      <input
        className="input"
        type="file"
        accept=".csv,text/csv"
        aria-label="Invoices CSV for the estimate"
        onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
      />
      <label className="field-row">
        <span>Cash each wallet can put into the vault (FUSD)</span>
        <input
          className="input input--sm mono"
          inputMode="decimal"
          value={liquidity}
          onChange={(e) => setLiquidity(e.target.value)}
          aria-invalid={amount === null}
        />
      </label>
      {amount === null && <Notice tone="error">Enter a number such as 0 or 2.5.</Notice>}
      {rows && (
        <>
          <p className="muted">
            {fileName}: {rows.length} accepted row(s), {errors} row(s) with errors skipped.
          </p>
          {result && (
            <dl className="stats">
              <Stat label="Cleared (G)" hero>
                <Amount units={result.cleared} />
              </Stat>
              <Stat label="Vault cash needed (L)">
                <Amount units={result.funding} />
              </Stat>
              <Stat label="Cash not needed to move (G − L)" hint="Estimate">
                <Amount units={result.cleared - result.funding} />
              </Stat>
              <Stat label="Share of face value cleared">{face === 0n ? '—' : `${((Number(result.cleared) / Number(face)) * 100).toFixed(0)}%`}</Stat>
            </dl>
          )}
          {result && (
            <p className="muted">
              Of {formatAmount(face)} FUSD face value in your file. “Cash not needed to move” is cleared value minus the cash that must actually be funded.
            </p>
          )}
        </>
      )}
    </Card>
  )
}

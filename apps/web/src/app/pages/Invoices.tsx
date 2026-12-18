import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { StrKey } from '@stellar/stellar-sdk'
import {
  docCommitment,
  errorCsv,
  formatAmount,
  formatAmountShort,
  fromHex,
  invoiceId,
  MAX_INVOICE_UNITS,
  parseAmount,
  previewCsv,
  PRESETS,
  previewAccountingWithNames,
  toCsvPreview,
  type PresetId,
  refDigest,
  sc,
  sha256,
  toHex,
  type CsvPreview,
  type CsvRow,
  type InvoiceView,
} from '@flownet/schema'

import { getInvoice } from '../chain'
import { DEPLOYMENT } from '../config'
import { download, nowSec, referenceOf, useInvoices } from '../data'
import { setLabel, useWallet } from '../state'
import { useTx } from '../tx'
import { NoWalletPrimary, ViewDemoA, WriteButton } from '../WalletActions'
import { alias, Amount, Card, DateTime, Empty, Full, Notice, PageHead, Short, StatusBadge, bothTimes } from '../ui'
import { useScroller } from '../useScroller'

type Tab = 'payables' | 'receivables' | 'pending' | 'disputed' | 'all'

const idFor = (creditor: string, debtor: string, reference: string) =>
  invoiceId({ networkId: DEPLOYMENT.network_id, contract: DEPLOYMENT.flownet_contract_id, creditor, debtor, refDigest: refDigest(reference) })

function randomSalt(): Uint8Array {
  const s = new Uint8Array(32)
  crypto.getRandomValues(s)
  return s
}

// ---------------------------------------------------------------- create

function CreateInvoice({ onClose }: { onClose: () => void }) {
  const w = useWallet()
  const tx = useTx()
  const [debtor, setDebtor] = useState('')
  const [reference, setReference] = useState('')
  const [amount, setAmount] = useState('')
  const [due, setDue] = useState(() => new Date(Date.now() - 60_000).toISOString().slice(0, 16))
  const [partial, setPartial] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const errs: Record<string, string> = {}
    let units = 0n
    let normRef = ''
    if (!StrKey.isValidEd25519PublicKey(debtor.trim())) errs.debtor = 'Enter the debtor’s Stellar G address.'
    else if (debtor.trim() === w.address) errs.debtor = 'Creditor and debtor must be different wallets.'
    try {
      normRef = reference.trim().toUpperCase()
      refDigest(reference)
    } catch (x) {
      errs.reference = (x as Error).message
    }
    try {
      units = parseAmount(amount)
      if (units <= 0n) errs.amount = 'Amount must be greater than 0.'
      else if (units > MAX_INVOICE_UNITS) errs.amount = `At most ${formatAmount(MAX_INVOICE_UNITS)} per invoice in this MVP.`
    } catch (x) {
      errs.amount = (x as Error).message
    }
    const dueMs = Date.parse(`${due}:00Z`)
    if (Number.isNaN(dueMs)) errs.due = 'Pick a due date (UTC).'
    setErrors(errs)
    if (Object.keys(errs).length || !w.address) return

    const dueAt = BigInt(Math.floor(dueMs / 1000))
    const salt = randomSalt()
    const bytes = file
      ? new Uint8Array(await file.arrayBuffer())
      : new TextEncoder().encode([normRef, debtor.trim(), w.address, formatAmount(units), DEPLOYMENT.asset.code, `${due}:00Z`, String(partial)].join(','))
    const commitment = docCommitment(salt, bytes)
    const id = idFor(w.address, debtor.trim(), normRef)
    tx.run({
      title: 'Create invoice',
      method: 'create_invoice',
      args: [
        sc.address(w.address),
        sc.address(debtor.trim()),
        sc.bytes32(refDigest(normRef)),
        sc.bytes32(commitment),
        sc.i128(units),
        sc.u64(dueAt),
        sc.bool(partial),
      ],
      summary: [
        ['Invoice ID', <span className="mono break">{id}</span>],
        ['Reference', normRef],
        ['Debtor', <span className="mono break">{debtor.trim()}</span>],
        ['Amount', <Amount units={units} full />],
        ['Due', bothTimes(dueAt)],
        ['Partial settlement', partial ? 'allowed' : 'full amount only'],
        ['Document commitment', <span className="mono break">{commitment}</span>],
      ],
      statement:
        'The reference stays off-chain (only its SHA-256 is stored). The document and salt never leave this browser: share them with the debtor privately so both sides can check the same commitment.',
      onConfirmed: () => {
        setLabel(id, normRef)
        download(
          `${normRef}-commitment.json`,
          JSON.stringify({ invoice_id: id, reference: normRef, salt: toHex(salt), commitment, document: file?.name ?? 'normalised CSV record' }, null, 2),
        )
        onClose()
      },
    })
  }

  return (
    <Card
      title="Create invoice"
      actions={
        <button className="link-btn" onClick={onClose}>
          Close
        </button>
      }
    >
      <form className="form-grid" onSubmit={submit} noValidate>
        <label className="field">
          <span>Debtor address</span>
          <input className="input mono" value={debtor} onChange={(e) => setDebtor(e.target.value)} placeholder="G…" aria-invalid={!!errors.debtor} />
          {errors.debtor && <span className="field-error">{errors.debtor}</span>}
        </label>
        <label className="field">
          <span>Reference agreed with the debtor</span>
          <input
            className="input mono"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="INV-001"
            aria-invalid={!!errors.reference}
          />
          {errors.reference ? (
            <span className="field-error">{errors.reference}</span>
          ) : (
            <span className="field-hint">Trimmed and upper-cased. A–Z 0–9 . _ / - only.</span>
          )}
        </label>
        <label className="field">
          <span>Amount ({DEPLOYMENT.asset.code})</span>
          <input
            className="input mono"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="10.0000000"
            aria-invalid={!!errors.amount}
          />
          {errors.amount ? (
            <span className="field-error">{errors.amount}</span>
          ) : (
            <span className="field-hint">Up to 7 decimals. No separators or exponents.</span>
          )}
        </label>
        <label className="field">
          <span>Due (UTC)</span>
          <input className="input" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} aria-invalid={!!errors.due} />
          {errors.due && <span className="field-error">{errors.due}</span>}
        </label>
        <label className="field">
          <span>Document (optional)</span>
          <input className="input" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <span className="field-hint">Hashed with a random salt in the browser. Not uploaded.</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={partial} onChange={(e) => setPartial(e.target.checked)} /> Allow partial settlement
        </label>
        <div className="form-actions">
          <WriteButton type="submit" purpose="create invoices">
            Review and sign
          </WriteButton>
        </div>
      </form>
    </Card>
  )
}

/** A demo name when the address has one, else a shortened address. */
const partyName = (a: string) => alias(a) ?? `${a.slice(0, 4)}…${a.slice(-4)}`

// ---------------------------------------------------------------- CSV import

/** Stands for our own side in an accounting export; mapped to the connected wallet like any alias. */
const OWN_ALIAS = '(your wallet)'

function ImportCsv({ onClose }: { onClose: () => void }) {
  const w = useWallet()
  const tx = useTx()
  const [preview, setPreview] = useState<CsvPreview | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [reviewed, setReviewed] = useState(false)
  const [progress, setProgress] = useState<{ done: number; skipped: number; total: number; current: string | null } | null>(null)
  const [format, setFormat] = useState<'generic' | PresetId>('generic')
  const [fileText, setFileText] = useState<string | null>(null)

  const aliases = useMemo(() => [...new Set(preview?.accepted.flatMap((r) => [r.debtor, r.creditor]) ?? [])].sort(), [preview])
  const mapped = (a: string) => mapping[a]?.trim() ?? ''
  const mappingOk = aliases.every((a) => StrKey.isValidEd25519PublicKey(mapped(a)))
  const mine = (preview?.accepted ?? []).filter((r) => mapped(r.creditor) === w.address)

  const run = (text: string, f: 'generic' | PresetId) => {
    // Accounting exports name customers, not wallets: the names become aliases to map below.
    const p =
      f === 'generic'
        ? previewCsv(text, { asset: DEPLOYMENT.asset.code })
        : toCsvPreview(previewAccountingWithNames(text, { preset: f, ownWallet: OWN_ALIAS, asset: DEPLOYMENT.asset.code }))
    setPreview(p)
    setReviewed(false)
    setProgress(null)
  }

  const load = async (f: File) => {
    const text = await f.text()
    setFileText(text)
    run(text, format)
  }

  const runQueue = async (rows: CsvRow[], i = 0, done = 0, skipped = 0) => {
    if (i >= rows.length) return setProgress({ done, skipped, total: rows.length, current: null })
    const r = rows[i]
    const creditor = mapped(r.creditor)
    const debtor = mapped(r.debtor)
    const id = idFor(creditor, debtor, r.reference)
    setProgress({ done, skipped, total: rows.length, current: r.reference })
    // Resume by ID: never create the same invoice twice after a reload.
    const existing = await getInvoice(id)
    if (existing) {
      setLabel(id, r.reference)
      return runQueue(rows, i + 1, done, skipped + 1)
    }
    const commitment = docCommitment(randomSalt(), new TextEncoder().encode(preview!.normalized.split('\n')[preview!.accepted.indexOf(r)]))
    tx.run({
      title: `Create ${r.reference} (${i + 1} of ${rows.length})`,
      method: 'create_invoice',
      args: [
        sc.address(creditor),
        sc.address(debtor),
        sc.bytes32(refDigest(r.reference)),
        sc.bytes32(commitment),
        sc.i128(r.amount),
        sc.u64(r.dueAt),
        sc.bool(r.partialOk),
      ],
      summary: [
        ['CSV line', String(r.line)],
        ['Debtor', <span className="mono break">{debtor}</span>],
        ['Amount', <Amount units={r.amount} full />],
        ['Due', bothTimes(r.dueAt)],
      ],
      onConfirmed: () => {
        setLabel(id, r.reference)
        runQueue(rows, i + 1, done + 1, skipped)
      },
    })
  }

  return (
    <Card
      title="Import CSV"
      actions={
        <button className="link-btn" onClick={onClose}>
          Close
        </button>
      }
    >
      <label className="field">
        <span>File format</span>
        <select
          className="input"
          value={format}
          onChange={(e) => {
            const f = e.target.value as 'generic' | PresetId
            setFormat(f)
            if (fileText !== null) run(fileText, f)
          }}
        >
          <option value="generic">Generic CSV (reference,debtor,creditor,amount,asset,due_at,partial_ok)</option>
          {Object.values(PRESETS).map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      {format === 'generic' ? (
        <p className="muted">
          Header: <code>reference,debtor,creditor,amount,asset,due_at,partial_ok</code>. Preview checks every row and sends nothing. Up to 1,000 rows.
        </p>
      ) : (
        <p className="field-hint">
          {PRESETS[format].source} Column names are not yet checked against a real export. Customer or vendor names are mapped to wallets below; your side is
          the &quot;{OWN_ALIAS}&quot; row. Due dates must be YYYY-MM-DD. Preview sends nothing.
        </p>
      )}
      <input className="input" type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} aria-label="CSV file" />
      {preview && (
        <>
          <dl className="stats stats--inline">
            <div className="stat">
              <dt className="stat__label">Accepted</dt>
              <dd className="stat__value">{preview.accepted.length}</dd>
            </div>
            <div className="stat">
              <dt className="stat__label">Errors</dt>
              <dd className="stat__value">{preview.errors.length}</dd>
            </div>
            <div className="stat">
              <dt className="stat__label">Duplicates in file</dt>
              <dd className="stat__value">{preview.duplicates.length}</dd>
            </div>
          </dl>
          {preview.digest && (
            <p className="muted">
              Digest of accepted rows: <span className="mono break">{preview.digest}</span>
            </p>
          )}
          {preview.errors.length > 0 && (
            <>
              <div className="table-wrap">
                <table className="table">
                  <caption className="sr-only">Rows with errors</caption>
                  <thead>
                    <tr>
                      <th>Line</th>
                      <th>Field</th>
                      <th>Problem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.errors.map((e, k) => (
                      <tr key={k}>
                        <td>{e.line}</td>
                        <td>{e.field}</td>
                        <td>{e.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button className="btn btn--ghost btn--sm" onClick={() => download('flownet-import-errors.csv', errorCsv(preview), 'text/csv')}>
                Download error file
              </button>
            </>
          )}
          {preview.duplicates.map((d) => (
            <p key={d.line} className="field-error">
              Line {d.line} repeats line {d.firstLine} ({d.key}); skipped.
            </p>
          ))}
          {aliases.length > 0 && (
            <>
              <h3 className="sub-title">Map aliases to verified wallets</h3>
              <div className="form-grid">
                {aliases.map((a) => (
                  <label className="field" key={a}>
                    <span>{a}</span>
                    <input
                      className="input mono"
                      placeholder="G…"
                      value={mapping[a] ?? ''}
                      onChange={(e) => {
                        setMapping({ ...mapping, [a]: e.target.value })
                        setReviewed(false)
                      }}
                      aria-invalid={!!mapping[a] && !StrKey.isValidEd25519PublicKey(mapped(a))}
                    />
                  </label>
                ))}
              </div>
              {mappingOk && (
                <div className="table-wrap">
                  <table className="table">
                    <caption>Review after mapping</caption>
                    <thead>
                      <tr>
                        <th>Line</th>
                        <th>Reference</th>
                        <th>Debtor</th>
                        <th>Creditor</th>
                        <th className="num">Amount</th>
                        <th>Due</th>
                        <th>Partial</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.accepted.map((r) => (
                        <tr key={r.line}>
                          <td>{r.line}</td>
                          <td className="mono">{r.reference}</td>
                          <td>
                            <Short value={mapped(r.debtor)} copy={false} />
                          </td>
                          <td>
                            <Short value={mapped(r.creditor)} copy={false} />
                          </td>
                          <td className="num">
                            <Amount units={r.amount} />
                          </td>
                          <td>
                            <DateTime sec={r.dueAt} />
                          </td>
                          <td>{r.partialOk ? 'yes' : 'no'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <label className="check">
                <input type="checkbox" checked={reviewed} disabled={!mappingOk} onChange={(e) => setReviewed(e.target.checked)} /> I reviewed the mapped rows
              </label>
              <div className="form-actions">
                <button
                  className="btn btn--primary"
                  disabled={!reviewed || !w.canSign || mine.length === 0 || (progress !== null && progress.current !== null)}
                  onClick={() => runQueue(mine)}
                >
                  Create {mine.length} invoice(s) as creditor
                </button>
                <span className="field-hint">Only rows where your wallet is the creditor can be created by you. One transaction per invoice.</span>
              </div>
              {progress && (
                <p role="status" className="muted">
                  {progress.current ? `Working on ${progress.current}… ` : 'Finished. '}
                  {progress.done} created, {progress.skipped} already on chain (skipped), of {progress.total}.
                </p>
              )}
            </>
          )}
        </>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- inspect

function Inspect({ inv, onClose }: { inv: InvoiceView; onClose: () => void }) {
  const [salt, setSalt] = useState('')
  const [result, setResult] = useState<string | null>(null)
  const [expected, setExpected] = useState('')
  const anchor = useRef<HTMLDivElement>(null)
  // Opened from a card lower on the page (phones): bring the details into view and move focus there.
  useEffect(() => {
    const el = anchor.current
    if (!el) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
    el.focus({ preventScroll: true })
  }, [inv.id])
  const check = async (f: File) => {
    try {
      const c = docCommitment(fromHex(salt.trim(), 32), new Uint8Array(await f.arrayBuffer()))
      setResult(c)
    } catch (e) {
      setResult(`error: ${(e as Error).message}`)
    }
  }
  return (
    <div ref={anchor} tabIndex={-1} className="scroll-anchor">
      <Card
        title="Invoice details"
        actions={
          <button className="link-btn" onClick={onClose}>
            Close
          </button>
        }
      >
        <dl className="kv">
          <div>
            <dt>Invoice ID</dt>
            <dd>
              <Full value={inv.id} />
            </dd>
          </div>
          <div>
            <dt>Reference (this browser)</dt>
            <dd>{referenceOf(inv.id) ?? <span className="muted">not known here (only its hash is on-chain)</span>}</dd>
          </div>
          <div>
            <dt>Creditor</dt>
            <dd>
              <Full value={inv.creditor} />
            </dd>
          </div>
          <div>
            <dt>Debtor</dt>
            <dd>
              <Full value={inv.debtor} />
            </dd>
          </div>
          <div>
            <dt>Face</dt>
            <dd>
              <Amount units={inv.face} full />
            </dd>
          </div>
          <div>
            <dt>Remaining</dt>
            <dd>
              <Amount units={inv.remaining} full />
            </dd>
          </div>
          <div>
            <dt>Due</dt>
            <dd>
              <DateTime sec={inv.dueAt} />
            </dd>
          </div>
          <div>
            <dt>Partial</dt>
            <dd>{inv.partialOk ? 'allowed' : 'full amount only'}</dd>
          </div>
          <div>
            <dt>Version</dt>
            <dd>{inv.version.toString()}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <StatusBadge status={inv.status} />
            </dd>
          </div>
          <div>
            <dt>Locked by plan</dt>
            <dd>{inv.lockPlan ? <Short value={inv.lockPlan} /> : 'no'}</dd>
          </div>
        </dl>
        <h3 className="sub-title">Check a document against the commitment (T03)</h3>
        <p className="muted">
          The commitment is not readable from the invoice view; paste the commitment both parties received at creation, the salt, and the file.
        </p>
        <div className="form-grid">
          <label className="field">
            <span>Expected commitment</span>
            <input className="input mono" value={expected} onChange={(e) => setExpected(e.target.value)} />
          </label>
          <label className="field">
            <span>Salt (hex, 32 bytes)</span>
            <input className="input mono" value={salt} onChange={(e) => setSalt(e.target.value)} />
          </label>
          <label className="field">
            <span>Document</span>
            <input className="input" type="file" onChange={(e) => e.target.files?.[0] && check(e.target.files[0])} />
          </label>
        </div>
        {result && (
          <Notice tone={result === expected.trim().toLowerCase() ? 'ok' : 'error'}>
            {result.startsWith('error')
              ? result
              : result === expected.trim().toLowerCase()
                ? 'Match: same file and salt. Approval may proceed.'
                : `Different commitment ${result.slice(0, 16)}…: the document changed. Do not approve.`}
          </Notice>
        )}
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- page

export default function Invoices() {
  const w = useWallet()
  const tx = useTx()
  const { all } = useInvoices()
  const [tab, setTab] = useState<Tab>(w.address ? 'payables' : 'all')
  const tabBar = useScroller<HTMLDivElement>(tab)
  const [panel, setPanel] = useState<'create' | 'import' | null>(null)
  const [inspect, setInspect] = useState<InvoiceView | null>(null)

  /** Accept, reject, void or dispute: only for a wallet that can sign and is a party. */
  const rowActions = (i: InvoiceView) => {
    const isDebtor = i.debtor === w.address
    const isCreditor = i.creditor === w.address
    if (!w.canSign) return null
    return (
      <>
        {w.canSign && i.status === 'Pending' && isDebtor && (
          <>
            <button className="btn btn--primary btn--sm" onClick={() => act(i, 'accept')}>
              Accept
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => act(i, 'reject')}>
              Reject
            </button>
          </>
        )}
        {w.canSign && i.status === 'Pending' && isCreditor && (
          <button className="btn btn--ghost btn--sm" onClick={() => act(i, 'void')}>
            Void
          </button>
        )}
        {w.canSign && (i.status === 'Open' || i.status === 'Partial') && !i.lockPlan && (isDebtor || isCreditor) && (
          <button className="btn btn--ghost btn--sm" onClick={() => act(i, 'dispute')}>
            Dispute
          </button>
        )}
      </>
    )
  }

  const rows = all.filter((i) => {
    if (tab === 'payables') return i.debtor === w.address && i.status !== 'Pending' && i.status !== 'Disputed'
    if (tab === 'receivables') return i.creditor === w.address && i.status !== 'Pending' && i.status !== 'Disputed'
    if (tab === 'pending') return i.status === 'Pending' && (!w.address || i.creditor === w.address || i.debtor === w.address)
    if (tab === 'disputed') return i.status === 'Disputed' && (!w.address || i.creditor === w.address || i.debtor === w.address)
    return true
  })

  const act = (inv: InvoiceView, kind: 'accept' | 'reject' | 'void' | 'dispute') => {
    const label = referenceOf(inv.id) ?? `${inv.id.slice(0, 10)}…`
    if (kind === 'dispute') {
      const reason = window.prompt('Reason for the dispute (only its SHA-256 goes on-chain):')
      if (!reason) return
      return tx.run({
        title: `Dispute ${label}`,
        method: 'dispute',
        args: [sc.bytes32(inv.id), sc.address(w.address!), sc.bytes32(toHex(sha256(reason)))],
        summary: [
          ['Invoice', <span className="mono break">{inv.id}</span>],
          ['Remaining', <Amount units={inv.remaining} full />],
        ],
        statement: 'Disputed invoices stop being planned. Nothing is erased: resolution happens outside FlowNet.',
      })
    }
    tx.run({
      title: `${kind === 'accept' ? 'Accept' : kind === 'reject' ? 'Reject' : 'Void'} ${label}`,
      method: kind === 'void' ? 'void_pending' : 'respond_invoice',
      args: kind === 'void' ? [sc.bytes32(inv.id)] : [sc.bytes32(inv.id), sc.bool(kind === 'accept')],
      summary: [
        ['Invoice', <span className="mono break">{inv.id}</span>],
        ['Creditor', <span className="mono break">{inv.creditor}</span>],
        ['Amount', <Amount units={inv.face} full />],
        ['Due', bothTimes(inv.dueAt)],
        ['Partial', inv.partialOk ? 'allowed' : 'full amount only'],
      ],
      statement:
        kind === 'accept'
          ? 'You confirm all terms of this invoice as the debtor. It can then be used in settlement plans that you approve one by one.'
          : undefined,
    })
  }

  const tabs: [Tab, string][] = [
    ['payables', 'Payables'],
    ['receivables', 'Receivables'],
    ['pending', 'Pending'],
    ['disputed', 'Disputed'],
    ['all', 'All'],
  ]

  return (
    <>
      <PageHead
        title="Invoices"
        lead="Bilateral obligations held by the contract. The creditor issues, only the debtor can confirm."
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => setPanel('import')}>
              Import CSV
            </button>
            <NoWalletPrimary />
            <WriteButton purpose="create invoices" onClick={() => setPanel('create')}>
              Create invoice
            </WriteButton>
          </>
        }
      />
      {panel === 'create' && <CreateInvoice onClose={() => setPanel(null)} />}
      {panel === 'import' && <ImportCsv onClose={() => setPanel(null)} />}
      {inspect && <Inspect inv={inspect} onClose={() => setInspect(null)} />}

      <div className="tabs" role="tablist" aria-label="Invoice lists" ref={tabBar}>
        {tabs.map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={`tab ${tab === k ? 'is-active' : ''}`}
            onClick={() => setTab(k)}
            disabled={!w.address && k !== 'all' && k !== 'pending' && k !== 'disputed'}
          >
            {l}
          </button>
        ))}
      </div>

      <Card>
        {rows.length === 0 ? (
          <Empty
            title="Nothing here yet."
            action={
              w.canSign ? (
                <button className="btn btn--ghost btn--sm" onClick={() => setPanel('create')}>
                  Create an invoice
                </button>
              ) : !w.address ? (
                <ViewDemoA />
              ) : undefined
            }
          >
            {w.address ? 'No invoice in this list for this wallet.' : 'Connect a wallet to see payables and receivables.'}
          </Empty>
        ) : (
          <div className="mlist-host">
            <ul className="mlist" aria-label="Invoices">
              {rows.map((i) => {
                const left = i.face > 0n ? Number((i.remaining * 1000n) / i.face) / 10 : 0
                const actions = rowActions(i)
                return (
                  <li key={i.id} className="mcard">
                    <button type="button" className="mcard__hit" onClick={() => setInspect(i)}>
                      <span className="mcard__line">
                        <span className="mcard__title">
                          {partyName(i.debtor)} → {partyName(i.creditor)}
                        </span>
                        <StatusBadge status={i.status} />
                      </span>
                      <span className="mcard__line">
                        <span className="num">
                          {formatAmountShort(i.remaining)} / {formatAmountShort(i.face)} {DEPLOYMENT.asset.code} left
                        </span>
                        <span className="meter" aria-hidden="true">
                          <span className="meter__fill" style={{ width: `${left}%` }} />
                        </span>
                      </span>
                      <span className="mcard__line mcard__meta">
                        <span>
                          Due <DateTime sec={i.dueAt} />
                        </span>
                        <span className="mono">{referenceOf(i.id) ?? i.id.slice(0, 8)}</span>
                      </span>
                    </button>
                    {actions && <div className="mcard__actions">{actions}</div>}
                  </li>
                )
              })}
            </ul>
            <div className="table-wrap">
              <table className="table table--cards table--sticky-first">
                <caption className="sr-only">Invoices</caption>
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Debtor → Creditor</th>
                    <th className="num">Face</th>
                    <th className="num">Remaining</th>
                    <th>Due</th>
                    <th className="num">Ver.</th>
                    <th>Status</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((i) => {
                    const overdue = i.dueAt <= nowSec()
                    return (
                      <tr key={i.id}>
                        <td data-label="Invoice">
                          <button className="link-btn mono" onClick={() => setInspect(i)}>
                            {referenceOf(i.id) ?? `${i.id.slice(0, 8)}…`}
                          </button>
                        </td>
                        <td data-label="Parties">
                          <span className="party-pair">
                            <Short value={i.debtor} copy={false} /> → <Short value={i.creditor} copy={false} />
                          </span>
                        </td>
                        <td data-label="Face" className="num">
                          <Amount units={i.face} />
                        </td>
                        <td data-label="Remaining" className="num">
                          <Amount units={i.remaining} />
                        </td>
                        <td data-label="Due">
                          <DateTime sec={i.dueAt} />
                          {!overdue && <span className="tag">not due</span>}
                        </td>
                        <td data-label="Version" className="num">
                          {i.version.toString()}
                        </td>
                        <td data-label="Status">
                          <StatusBadge status={i.status} />
                          {i.lockPlan && <span className="tag">locked</span>}
                        </td>
                        <td className="row-actions">{rowActions(i)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>
    </>
  )
}

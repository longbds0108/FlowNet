import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { formatAmountShort, planHash, sc, toJson, walletChanges, type InvoiceView, type PlanView } from '@flownet/schema'

import { accountInfo, getInvoice, getPlan, type AccountInfo } from '../chain'
import { DEPLOYMENT, explorerTx } from '../config'
import { exportSettledPlan, recordBeforeSettle } from '../evidenceExport'
import { download, nowSec, referenceOf, useVault } from '../data'
import { Link, useSearch } from '../router'
import { useChain, useWallet } from '../state'
import { useTx } from '../tx'
import { alias, Amount, Card, DateTime, Full, Notice, PageHead, StatusBadge, relative, time } from '../ui'
import { Approvals } from './Settlements'

const who = (a: string, me: string | null) => (a === me ? 'you' : (alias(a) ?? `${a.slice(0, 5)}…${a.slice(-3)}`))
const code = DEPLOYMENT.asset.code

/** Spec §8.1: what this approval changes for this wallet, in words. */
function Statement({ plan, invoices, me, past = false }: { plan: PlanView; invoices: Map<string, InvoiceView>; me: string; past?: boolean }) {
  const idx = plan.members.indexOf(me)
  const net = plan.nets[idx]
  const parts: string[] = []
  const drops = past ? 'dropped' : 'drops'
  if (past) parts.push(net > 0n ? `You paid ${formatAmountShort(net)} ${code} from your locked vault balance.` : 'You paid nothing.')
  else if (net > 0n) parts.push(`You will lock ${formatAmountShort(net)} ${code}.`)
  else parts.push('You will not lock any money.')
  for (const l of plan.lines) {
    const inv = invoices.get(l.invoiceId)
    if (!inv) continue
    const before = inv.remaining
    const after = inv.remaining - l.applied
    if (inv.debtor === me) parts.push(`Your payable to ${who(inv.creditor, me)} ${drops} from ${formatAmountShort(before)} to ${formatAmountShort(after)}.`)
    if (inv.creditor === me)
      parts.push(`Your receivable from ${who(inv.debtor, me)} ${drops} from ${formatAmountShort(before)} to ${formatAmountShort(after)}.`)
  }
  plan.members.forEach((m, i) => {
    if (plan.nets[i] < 0n)
      parts.push(
        `${m === me ? (past ? 'You received' : 'You receive') : `${who(m, me)} ${past ? 'received' : 'receives'}`} ${formatAmountShort(-plan.nets[i])} ${code} from the vault.`,
      )
  })
  if (!past) parts.push('Your approval applies only to this plan. Anyone can execute it once all parties approve and before expiry.')
  return <p className="statement">{parts.join(' ')}</p>
}

/** Copies /plan/<hash>: the other parties open it and approve from their own wallet. */
function ShareLink({ hash }: { hash: string }) {
  const [copied, setCopied] = useState(false)
  const url = `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}/plan/${hash}`
  return (
    <button
      className="btn btn--ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url)
          setCopied(true)
        } catch {
          window.prompt('Copy this link', url)
        }
      }}
    >
      {copied ? 'Link copied' : 'Share link'}
    </button>
  )
}

export default function PlanDetail({ hash }: { hash: string }) {
  const w = useWallet()
  // ?review=1 comes from a shared link (or an MCP agent): the page explains, the wallet still signs.
  const review = useSearch().get('review') === '1'
  const chain = useChain()
  const tx = useTx()
  const [plan, setPlan] = useState<PlanView | 'unknown' | null | undefined>(undefined)
  const [invoices, setInvoices] = useState<Map<string, InvoiceView>>(new Map())
  const [acct, setAcct] = useState<AccountInfo | null>(null)
  const { vault } = useVault(w.address)
  const receipt = chain.data?.receipts.get(hash) ?? null
  const [busy, setBusy] = useState<'settle' | 'export' | null>(null)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error' | 'warn'; text: string } | null>(null)
  const [publishExport, setPublishExport] = useState(false)
  const settleEvent = chain.data?.events.find((e) => e.type === 'settled' && e.key === hash)
  const proposeEvent = chain.data?.events.find((e) => e.type === 'proposed' && e.key === hash)

  useEffect(() => {
    let live = true
    getPlan(hash).then(async (p) => {
      if (!live) return
      setPlan(p)
      if (p && p !== 'unknown') {
        const rows = await Promise.all(p.lines.map((l) => getInvoice(l.invoiceId)))
        if (live) setInvoices(new Map(rows.filter((r): r is InvoiceView => !!r && r !== 'unknown').map((r) => [r.id, r])))
      }
    })
    return () => {
      live = false
    }
  }, [hash, chain.data?.syncedAt])

  useEffect(() => {
    if (!w.address) return
    accountInfo(w.address)
      .then(setAcct)
      .catch(() => setAcct(null))
  }, [w.address])

  if (plan === undefined) return <PageHead title="Settlement" lead="Loading from the contract…" />
  if (plan === null)
    return (
      <>
        <PageHead title="Settlement" />
        <Notice tone="error">
          No plan with hash {hash} on contract {DEPLOYMENT.flownet_contract_id}.
        </Notice>
      </>
    )
  if (plan === 'unknown')
    return (
      <>
        <PageHead title="Settlement" />
        <Notice tone="warn">This plan cannot be read right now (archived or RPC error). Its state is Unknown, not empty.</Notice>
      </>
    )

  // Independent recomputation of the hash from the stored content (spec §5.2).
  const recomputed = planHash({
    networkId: DEPLOYMENT.network_id,
    contract: DEPLOYMENT.flownet_contract_id,
    token: DEPLOYMENT.expected_sac_id,
    proposer: plan.proposer,
    nonce: plan.nonce,
    expiresAt: plan.expiresAt,
    lines: plan.lines,
  })
  const hashOk = recomputed === hash
  const settled = plan.status === 'Settled'

  /** Reads the state the settlement will change, then sends Settle. The record is local and is used by the export. */
  const settleNow = async () => {
    setBusy('settle')
    setMessage(null)
    try {
      await recordBeforeSettle(plan)
    } catch (e) {
      setBusy(null)
      setMessage({
        tone: 'error',
        text: `Settle was not sent. The state before settlement could not be read from Testnet: ${e instanceof Error ? e.message : String(e)}`,
      })
      return
    }
    setBusy(null)
    tx.run({
      title: 'Settle plan',
      method: 'settle',
      args: [sc.bytes32(hash)],
      summary: [
        ['Plan hash', <span className="mono break">{hash}</span>],
        [
          'Payouts',
          plan.members
            .filter((_, i) => plan.nets[i] < 0n)
            .map((m) => `${who(m, me)} ${formatAmountShort(-plan.nets[plan.members.indexOf(m)])} ${code}`)
            .join(', ') || 'none (netting only)',
        ],
      ],
      statement: 'All invoices and transfers succeed together or nothing changes. You pay only the network fee.',
    })
  }

  const exportNow = async () => {
    setBusy('export')
    setMessage(null)
    try {
      const name = await exportSettledPlan(plan, publishExport ? 'public' : 'private')
      setMessage({ tone: 'ok', text: `Downloaded ${name}. Check it with npm run verify -- ${name}, or on the Verify page.` })
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(null)
    }
  }
  const now = nowSec()
  const expired = now >= plan.expiresAt
  const open = ['Proposed', 'Approving', 'Ready'].includes(plan.status)
  const me = w.address
  const idx = me ? plan.members.indexOf(me) : -1
  const member = idx >= 0
  const approved = member && (plan.approvals & (1 << idx)) !== 0
  const debit = member && plan.nets[idx] > 0n ? plan.nets[idx] : 0n
  const receives = member && plan.nets[idx] < 0n

  // Before/After per line. For a settled plan the invoice moved exactly one version;
  // if it moved again later we cannot reconstruct "before" from current state, so say Unknown.
  const rows = plan.lines.map((l) => {
    const inv = invoices.get(l.invoiceId)
    const before = !inv ? null : !settled ? inv.remaining : inv.version === l.expectedVersion + 1n ? inv.remaining + l.applied : null
    return { l, inv, before, after: before === null ? null : before - l.applied }
  })
  const stale =
    !settled &&
    rows.some(
      (r) => !r.inv || r.inv.version !== r.l.expectedVersion || (r.inv.lockPlan && r.inv.lockPlan !== hash) || !['Open', 'Partial'].includes(r.inv.status),
    )
  const beforeMap = new Map(rows.filter((r) => r.inv && r.before !== null).map((r) => [r.l.invoiceId, { ...r.inv!, remaining: r.before! }]))
  const changes = rows.every((r) => r.before !== null) ? walletChanges(plan.lines, beforeMap) : []

  const approveBlock = !w.canSign
    ? 'Connect a Stellar wallet on Testnet.'
    : !hashOk
      ? 'The hash recomputed in this browser does not match. Do not approve.'
      : !member
        ? 'This wallet is not a participant.'
        : approved
          ? 'You already approved. No new signature is needed.'
          : !['Proposed', 'Approving'].includes(plan.status)
            ? `Plan is ${plan.status}.`
            : expired
              ? 'The deadline passed.'
              : stale
                ? 'An invoice changed since the plan was made (stale version, lock or status). Cancel and recompute.'
                : chain.error
                  ? 'Data is not current (RPC unreachable).'
                  : chain.fromCache
                    ? 'Syncing with Testnet; writes resume when the data is current.'
                    : vault && vault.available < debit
                      ? `You need ${formatAmountShort(debit - vault.available)} ${code} more available in the vault. Deposit first.`
                      : receives && acct && (!acct.trustline || !acct.trustline.authorized)
                        ? `You receive ${code} but have no authorised trustline to ${DEPLOYMENT.asset.issuer.slice(0, 6)}…. Add the trustline in your wallet first.`
                        : null

  const approve = () =>
    tx.run({
      title: 'Approve this plan',
      method: 'approve',
      args: [sc.bytes32(hash), sc.address(me!)],
      summary: [
        ['Plan hash', <span className="mono break">{hash}</span>],
        ['Locks', debit > 0n ? <Amount units={debit} full /> : 'nothing'],
        ['Expires', `${time(plan.expiresAt)} (${relative(plan.expiresAt)})`],
        ['Cancel path', 'Any member can cancel before settle; anyone can expire after the deadline. Locked funds then return to available.'],
      ],
      statement: <Statement plan={plan} invoices={beforeMap} me={me!} />,
    })

  return (
    <>
      <PageHead
        title="Settlement plan"
        lead={
          <>
            Proposed by {who(plan.proposer, me)}
            {proposeEvent ? (
              <>
                {' '}
                ·{' '}
                <a href={explorerTx(proposeEvent.txHash)} target="_blank" rel="noreferrer">
                  propose tx <ExternalLink size={12} />
                </a>
              </>
            ) : null}
          </>
        }
        actions={
          <>
            <Link to={`/verify?plan=${hash}`} className="btn btn--ghost">
              Verify
            </Link>
            <ShareLink hash={hash} />
            <button className="btn btn--ghost" onClick={() => download(`plan-${hash.slice(0, 12)}.json`, toJson({ hash, plan, receipt }))}>
              Export
            </button>
          </>
        }
      />
      {settled && receipt && (
        <section className="settled-banner" aria-label="Settlement result">
          <div>
            <p className="settled-banner__label">Settled</p>
            <p className="settled-banner__time">
              <DateTime sec={receipt.settledAt} /> · ledger {receipt.ledger}
            </p>
          </div>
          <dl className="settled-banner__stats">
            <div>
              <dt>Cleared</dt>
              <dd>
                <Amount units={receipt.totalApplied} />
              </dd>
            </div>
            <div>
              <dt>Paid from vault</dt>
              <dd>
                <Amount units={receipt.totalPaid} />
              </dd>
            </div>
          </dl>
          {settleEvent && (
            <a className="btn btn--ghost btn--sm" href={explorerTx(settleEvent.txHash)} target="_blank" rel="noreferrer">
              Settle transaction <ExternalLink size={12} aria-hidden="true" />
              <span className="sr-only">(opens StellarExpert)</span>
            </a>
          )}
        </section>
      )}
      {review && open && (
        <Notice tone="info">
          You opened this plan to review it. Read the statement under Approve, then approve from your own wallet. Opening the link signs nothing and moves no
          money.
        </Notice>
      )}
      {!hashOk && <Notice tone="error">Hash mismatch: this browser computes {recomputed}. Approval is disabled.</Notice>}
      {stale && open && (
        <Notice tone="warn">
          An invoice in this plan changed after it was proposed. It cannot become Ready; cancel it (or wait for expiry) and recompute.
        </Notice>
      )}

      <Card title="Plan">
        <dl className="kv">
          <div>
            <dt>Plan hash</dt>
            <dd>
              <Full value={hash} />
            </dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <StatusBadge status={plan.status} />{' '}
              {hashOk && (
                <span
                  className="tag tag--ok"
                  title="This browser computed the plan hash again from the stored plan. It matches the hash in the link, so the content is the one that was approved."
                >
                  ✓ Hash matches (recomputed in this browser)
                </span>
              )}
            </dd>
          </div>
          {!settled && (
            <div>
              <dt>Deadline</dt>
              <dd>
                {time(plan.expiresAt)} ({relative(plan.expiresAt)})
              </dd>
            </div>
          )}
          <div>
            <dt>Contract</dt>
            <dd className="mono break">{DEPLOYMENT.flownet_contract_id}</dd>
          </div>
          <div>
            <dt>Asset</dt>
            <dd>
              {code} · <span className="mono break">{DEPLOYMENT.asset.issuer}</span>
              {DEPLOYMENT.asset.simulated && <span className="tag tag--warn">simulated</span>}
            </dd>
          </div>
          <div>
            <dt>Approvals</dt>
            <dd>
              <Approvals plan={plan} />
            </dd>
          </div>
        </dl>
      </Card>

      {me && member && (open || settled) && rows.every((r) => r.before !== null) && (
        <Card title={settled ? 'What it changed for you' : 'What changes for you'}>
          <Statement plan={plan} invoices={beforeMap} me={me} past={settled} />
        </Card>
      )}

      <Card title="Before · Apply · After">
        <div className="table-wrap">
          <table className="table table--cards table--sticky-first">
            <caption className="sr-only">Invoice lines</caption>
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Debtor → Creditor</th>
                <th className="num">Version</th>
                <th className="num">Before</th>
                <th className="num">Apply</th>
                <th className="num">After</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ l, inv, before, after }) => (
                <tr key={l.invoiceId}>
                  <td data-label="Invoice" className="mono">
                    {referenceOf(l.invoiceId) ?? `${l.invoiceId.slice(0, 10)}…`}
                  </td>
                  <td data-label="Parties">{inv ? `${who(inv.debtor, me)} → ${who(inv.creditor, me)}` : 'Unknown'}</td>
                  <td data-label="Version" className="num">
                    {l.expectedVersion.toString()}
                    {inv && !settled && inv.version !== l.expectedVersion && <span className="tag tag--warn">now {inv.version.toString()}</span>}
                  </td>
                  <td data-label="Before" className="num">
                    {before === null ? 'Unknown' : <Amount units={before} />}
                  </td>
                  <td data-label="Apply" className="num">
                    <Amount units={l.applied} />
                  </td>
                  <td data-label="After" className="num">
                    {after === null ? 'Unknown' : <Amount units={after} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="table-wrap">
          <table className="table table--cards table--sticky-first">
            <caption>Per wallet</caption>
            <thead>
              <tr>
                <th>Wallet</th>
                <th className="num">Net</th>
                <th className="num">Locked for plan</th>
                <th className="num">Payables</th>
                <th className="num">Receivables</th>
              </tr>
            </thead>
            <tbody>
              {plan.members.map((m, i) => {
                const c = changes.find((x) => x.address === m)
                return (
                  <tr key={m}>
                    <td data-label="Wallet">{who(m, me)}</td>
                    <td data-label="Net" className="num">
                      {plan.nets[i] > 0n ? 'pays ' : plan.nets[i] < 0n ? 'receives ' : ''}
                      <Amount units={plan.nets[i] < 0n ? -plan.nets[i] : plan.nets[i]} />
                    </td>
                    <td data-label="Locked for plan" className="num">
                      <Amount units={plan.reserved[i]} />
                    </td>
                    <td data-label="Payables" className="num">
                      {c ? (
                        <>
                          <Amount units={c.payableBefore} code={false} /> → <Amount units={c.payableAfter} />
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td data-label="Receivables" className="num">
                      {c ? (
                        <>
                          <Amount units={c.receivableBefore} code={false} /> → <Amount units={c.receivableAfter} />
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {receipt && (
        <Card
          title="Receipt"
          actions={
            <Link to={`/verify?plan=${hash}`} className="link-btn">
              Verify this settlement
            </Link>
          }
        >
          <dl className="kv">
            <div>
              <dt>Cleared</dt>
              <dd>
                <Amount units={receipt.totalApplied} full />
              </dd>
            </div>
            <div>
              <dt>Paid out of the vault</dt>
              <dd>
                <Amount units={receipt.totalPaid} full />
              </dd>
            </div>
            <div>
              <dt>Settled</dt>
              <dd>
                <DateTime sec={receipt.settledAt} /> · ledger {receipt.ledger}
              </dd>
            </div>
            <div>
              <dt>Digest</dt>
              <dd>
                <Full value={receipt.digest} />
              </dd>
            </div>
            {settleEvent && (
              <div>
                <dt>Settle transaction</dt>
                <dd>
                  <a href={explorerTx(settleEvent.txHash)} target="_blank" rel="noreferrer" className="mono">
                    {settleEvent.txHash.slice(0, 16)}… <ExternalLink size={12} />
                  </a>
                </dd>
              </div>
            )}
          </dl>
          <div className="export-row">
            <button className="btn btn--ghost" disabled={busy !== null} onClick={() => void exportNow()}>
              {busy === 'export' ? 'Reading Testnet…' : 'Export evidence bundle'}
            </button>
            <label className="check">
              <input type="checkbox" checked={publishExport} onChange={(e) => setPublishExport(e.target.checked)} /> Mark as public (share: public), so the next
              evidence publish includes it
            </label>
            <p className="field-hint">
              One JSON file, signed in the web UI. It contains addresses, invoice references and amounts. Check it with the verifier before you share it.
            </p>
          </div>
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
        </Card>
      )}

      {open && (
        <div className="action-bar">
          <button
            className="btn btn--primary"
            disabled={!!approveBlock && w.canSign}
            onClick={w.canSign ? (approveBlock ? undefined : approve) : () => void w.connect()}
            title={approveBlock ?? undefined}
          >
            Approve
          </button>
          {plan.status === 'Ready' && !expired && (
            <button className="btn btn--primary" disabled={!w.canSign || busy !== null} onClick={() => void settleNow()}>
              {busy === 'settle' ? 'Reading state…' : 'Settle'}
            </button>
          )}
          {member && (
            <button
              className="btn btn--ghost"
              disabled={!w.canSign}
              onClick={() =>
                tx.run({
                  title: 'Cancel plan',
                  method: 'cancel',
                  args: [sc.bytes32(hash), sc.address(me!)],
                  summary: [['Plan hash', <span className="mono break">{hash}</span>]],
                  statement: 'Cancels the whole plan for everyone and returns every locked amount to available.',
                })
              }
            >
              Cancel plan
            </button>
          )}
          {expired && (
            <button
              className="btn btn--ghost"
              disabled={!w.canSign}
              onClick={() =>
                tx.run({
                  title: 'Expire plan',
                  method: 'expire',
                  args: [sc.bytes32(hash)],
                  summary: [['Plan hash', <span className="mono break">{hash}</span>]],
                  statement: 'Releases every reservation after the deadline. Anyone may do this.',
                })
              }
            >
              Expire
            </button>
          )}
          {approveBlock && <span className="action-bar__why">{approveBlock}</span>}
        </div>
      )}
    </>
  )
}

import { useEffect, useState, type ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { rpc } from '@stellar/stellar-sdk'
import { participants, planHash, receiptDigest } from '@flownet/schema'
import { bundleFrom, verifyBundle, type Check, type Verdict } from '@flownet/verifier'

import { getInvoice, getPlan, getReceipt } from '../chain'
import { DEPLOYMENT, explorerTx } from '../config'
import { fetchBundleFiles, loadIndex, VERDICT_TONE, type BundleEntry } from '../evidence'
import { Link, navigate, useSearch } from '../router'
import { useChain } from '../state'
import { Card, Notice, PageHead } from '../ui'

type Row = { id: string; status: Check['status']; detail: ReactNode }

function Checks({ rows }: { rows: Row[] }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Result</th><th>Check</th><th>Detail</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.id}-${i}`}>
              <td><span className={`status status--${r.status === 'PASS' ? 'ok' : r.status === 'FAIL' ? 'error' : r.status === 'MISSING' ? 'warn' : 'muted'}`}>{r.status}</span></td>
              <td className="mono">{r.id}</td>
              <td>{r.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function VerdictView({ v, title }: { v: Verdict; title: string }) {
  return (
    <Card title={title} actions={<span className={`status status--${VERDICT_TONE[v.label] ?? 'muted'}`}>{v.label}</span>}>
      <p className="muted">
        Exit code {v.exit} · plan status {v.plan_status ?? 'unknown'}
        {v.flags.length > 0 && <> · <span className="mono">{v.flags.join(' · ')}</span></>}
      </p>
      <Checks rows={v.checks.map((c) => ({ id: `${c.source}:${c.id}`, status: c.status, detail: c.detail }))} />
    </Card>
  )
}

// ------------------------------------------------------------------ by plan hash

async function checkPlan(hash: string): Promise<{ rows: Row[] }> {
  const rows: Row[] = []
  const add = (id: string, status: Check['status'], detail: ReactNode) => rows.push({ id, status, detail })
  const plan = await getPlan(hash)
  if (plan === null) {
    add('plan.exists', 'FAIL', `No plan with this hash on contract ${DEPLOYMENT.flownet_contract_id}.`)
    return { rows }
  }
  if (plan === 'unknown') {
    add('plan.exists', 'MISSING', 'The plan entry cannot be read (archived or RPC error). Use its evidence bundle instead.')
    return { rows }
  }
  add('plan.exists', 'PASS', `Status ${plan.status}, ${plan.lines.length} lines, ${plan.members.length} wallets.`)
  const recomputed = planHash({ networkId: DEPLOYMENT.network_id, contract: DEPLOYMENT.flownet_contract_id, token: DEPLOYMENT.expected_sac_id, proposer: plan.proposer, nonce: plan.nonce, expiresAt: plan.expiresAt, lines: plan.lines })
  add('plan.hash', recomputed === hash ? 'PASS' : 'FAIL', recomputed === hash ? 'Recomputed in this browser from the stored plan (FN/PLAN/1).' : `Browser computes ${recomputed}.`)

  const invs = await Promise.all(plan.lines.map((l) => getInvoice(l.invoiceId)))
  const known = invs.every((i) => i && i !== 'unknown')
  if (known) {
    const byId = new Map(invs.map((i) => [(i as Exclude<typeof i, null | 'unknown'>).id, i as Exclude<typeof i, null | 'unknown'>]))
    const p = participants(plan.lines, byId)
    const same = p.members.every((m) => {
      const j = plan.members.indexOf(m)
      return j >= 0 && plan.nets[j] === p.nets[p.members.indexOf(m)]
    }) && p.members.length === plan.members.length
    add('plan.nets', same ? 'PASS' : 'FAIL', same ? 'Per-wallet nets recomputed from the invoices match the stored plan.' : 'Stored nets differ from the invoices.')
  } else {
    add('plan.nets', 'MISSING', 'Some invoices cannot be read.')
  }
  const sum = plan.nets.reduce((s, n) => s + n, 0n)
  add('plan.balance', sum === 0n ? 'PASS' : 'FAIL', `Σ nets = ${sum}`)

  if (plan.status !== 'Settled') {
    add('receipt', 'SKIP', `Plan is ${plan.status}: no settlement to verify.`)
    return { rows }
  }
  const r = await getReceipt(hash)
  if (!r) {
    add('receipt', 'FAIL', 'Plan says Settled but no receipt is stored.')
    return { rows }
  }
  const applied = plan.lines.reduce((s, l) => s + l.applied, 0n)
  const paid = plan.nets.reduce((s, n) => (n > 0n ? s + n : s), 0n)
  add('receipt.totals', r.totalApplied === applied && r.totalPaid === paid ? 'PASS' : 'FAIL', `Cleared ${r.totalApplied} (lines ${applied}), paid ${r.totalPaid} (positive nets ${paid}).`)
  if (known) {
    const now = invs as Exclude<(typeof invs)[number], null | 'unknown'>[]
    const untouched = plan.lines.every((l, i) => now[i].version === l.expectedVersion + 1n)
    if (untouched) {
      const d = receiptDigest({ plan: hash, settledAt: r.settledAt, totalApplied: r.totalApplied, totalPaid: r.totalPaid, outcome: plan.lines.map((l, i) => ({ invoiceId: l.invoiceId, applied: l.applied, remainingAfter: now[i].remaining, versionAfter: now[i].version })) })
      add('receipt.digest', d === r.digest ? 'PASS' : 'FAIL', d === r.digest ? 'Recomputed from current invoice state (FN/RCPT/1).' : `Browser computes ${d}.`)
    } else {
      add('receipt.digest', 'UNCHECKED', 'An invoice changed again after this settlement; use the evidence bundle to check the digest.')
    }
  }
  return { rows }
}

function ByPlan({ initial }: { initial: string }) {
  const chain = useChain()
  const [hash, setHash] = useState(initial)
  const [state, setState] = useState<{ rows: Row[]; tx: string | null; bundle: BundleEntry | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (h: string) => {
    if (!/^[0-9a-f]{64}$/.test(h)) {
      setError('A plan hash is 64 lowercase hex characters.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const [{ rows }, index] = await Promise.all([checkPlan(h), loadIndex().catch(() => null)])
      const tx = chain.data?.events.find((e) => e.type === 'settled' && e.key === h)?.txHash ?? null
      setState({ rows, tx, bundle: index?.bundles.find((b) => b.plan_hash === h) ?? null })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (!initial) return
    const t = window.setTimeout(() => run(initial), 0)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial])
  return (
    <Card title="By plan hash">
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); navigate(`/verify?plan=${hash.trim().toLowerCase()}`, { replace: true }); run(hash.trim().toLowerCase()) }}>
        <label htmlFor="v-plan" className="sr-only">Plan hash</label>
        <input id="v-plan" className="input mono" placeholder="64-character plan hash" value={hash} onChange={(e) => setHash(e.target.value)} />
        <button className="btn btn--primary" disabled={busy}>{busy ? 'Checking…' : 'Check'}</button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
      {state && (
        <>
          <Checks rows={state.rows} />
          <p className="muted">
            {state.tx && <><a href={explorerTx(state.tx)} target="_blank" rel="noreferrer">Settle transaction <ExternalLink size={11} /></a> · </>}
            <Link to={`/settlements/${hash.trim().toLowerCase()}`}>Open plan</Link>
            {state.bundle && <> · <Link to={`/verify?bundle=${encodeURIComponent(state.bundle.path)}`}>Verify its evidence bundle</Link></>}
          </p>
        </>
      )}
    </Card>
  )
}

// ------------------------------------------------------------------ by tx hash

function ByTx() {
  const chain = useChain()
  const [hash, setHash] = useState('')
  const [out, setOut] = useState<{ rows: Row[]; bundle: BundleEntry | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    const h = hash.trim().toLowerCase()
    setBusy(true)
    const rows: Row[] = []
    try {
      if (!/^[0-9a-f]{64}$/.test(h)) {
        rows.push({ id: 'format', status: 'FAIL', detail: 'A transaction hash is 64 hex characters.' })
        setOut({ rows, bundle: null })
        return
      }
      const r = await new rpc.Server(DEPLOYMENT.rpc_url).getTransaction(h)
      if (r.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
        rows.push({ id: 'rpc.transaction', status: 'MISSING', detail: `Not found. Either it never reached Testnet or it is older than the RPC window (ledger ${r.oldestLedger} onwards). Check the explorer or an evidence bundle.` })
      } else {
        rows.push({ id: 'rpc.transaction', status: r.status === rpc.Api.GetTransactionStatus.SUCCESS ? 'PASS' : 'FAIL', detail: `${r.status} in ledger ${r.ledger} at ${new Date(Number(r.createdAt) * 1000).toISOString()}` })
        const evs = chain.data?.events.filter((e) => e.txHash === h) ?? []
        rows.push({ id: 'contract.events', status: evs.length ? 'PASS' : 'SKIP', detail: evs.length ? `FlowNet events: ${evs.map((e) => e.type).join(', ')}` : 'No FlowNet event in this transaction (it may be a token transfer or another contract).' })
      }
      const index = await loadIndex().catch(() => null)
      setOut({ rows, bundle: index?.bundles.find((b) => b.tx_hashes.includes(h)) ?? null })
    } catch (e) {
      rows.push({ id: 'rpc', status: 'MISSING', detail: e instanceof Error ? e.message : String(e) })
      setOut({ rows, bundle: null })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card title="By transaction hash">
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); run() }}>
        <label htmlFor="v-tx" className="sr-only">Transaction hash</label>
        <input id="v-tx" className="input mono" placeholder="64-character transaction hash" value={hash} onChange={(e) => setHash(e.target.value)} />
        <button className="btn btn--primary" disabled={busy}>{busy ? 'Checking…' : 'Check'}</button>
      </form>
      {out && (
        <>
          <Checks rows={out.rows} />
          <p className="muted">
            <a href={explorerTx(hash.trim().toLowerCase())} target="_blank" rel="noreferrer">Explorer <ExternalLink size={11} /></a>
            {out.bundle && <> · part of <Link to={`/verify?bundle=${encodeURIComponent(out.bundle.path)}`}>{out.bundle.run_id}</Link></>}
          </p>
        </>
      )}
    </Card>
  )
}

// ------------------------------------------------------------------ bundle

function ByBundle({ initial }: { initial: string | null }) {
  const [offline, setOffline] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ v: Verdict; name: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const runEntries = async (name: string, entries: [string, Uint8Array][]) => {
    setBusy(true)
    setError(null)
    try {
      const v = await verifyBundle(bundleFrom(name, entries), { offline, rpcUrl: DEPLOYMENT.rpc_url })
      setResult({ v, name })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!initial) return
    let live = true
    loadIndex()
      .then(async (idx) => {
        const entry = idx.bundles.find((b) => b.path === initial)
        if (!entry) throw new Error(`No published bundle at ${initial}`)
        const files = await fetchBundleFiles(entry)
        if (live) await runEntries(entry.run_id, files)
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial])

  return (
    <>
      <Card title="Evidence bundle">
        <p>Select every file of one bundle folder (manifest.json, SHA256SUMS and the rest). Files are read in this browser and never uploaded anywhere.</p>
        <div className="inline-form">
          <label className="btn btn--ghost">
            Choose files
            <input
              type="file"
              multiple
              className="sr-only"
              onChange={async (e) => {
                const list = [...(e.target.files ?? [])]
                if (!list.length) return
                const entries = await Promise.all(list.map(async (f) => [f.name, new Uint8Array(await f.arrayBuffer())] as [string, Uint8Array]))
                runEntries('uploaded bundle', entries)
                e.target.value = ''
              }}
            />
          </label>
          <label className="check">
            <input type="checkbox" checked={offline} onChange={(e) => setOffline(e.target.checked)} /> Offline (bundle only, no RPC; best result is VERIFIED_LOCAL)
          </label>
        </div>
        {busy && <p className="muted" role="status">Verifying…</p>}
        {error && <Notice tone="error">{error}</Notice>}
      </Card>
      {result && <VerdictView v={result.v} title={`Result: ${result.name}`} />}
    </>
  )
}

export default function Verify() {
  const search = useSearch()
  const plan = search.get('plan') ?? ''
  const bundle = search.get('bundle')
  return (
    <>
      <PageHead
        title="Verify"
        lead="Check a settlement without trusting this site: hashes are recomputed in your browser from contract state, and bundles are checked file by file against SHA256SUMS and the network. The same checks run from the command line: npm run verify -- <bundle-dir>."
      />
      <Notice tone="info">
        Labels: VERIFIED_ONCHAIN (bundle matches Testnet), VERIFIED_LOCAL (bundle consistent, network not consulted), PARTIAL (something is missing or the plan did not settle), ARCHIVE_ONLY (history is older than the RPC window), DATA_MISMATCH (something disagrees). This is a testnet prototype and has not been audited.
      </Notice>
      <ByPlan initial={plan} />
      <ByTx />
      <ByBundle initial={bundle} />
    </>
  )
}

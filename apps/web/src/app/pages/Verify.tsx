import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { bundleFrom, entriesFromUiBundle, isUiBundleText, verifyBundle, type Verdict } from '@flownet/verifier'
import type { ArchiveManifest } from '@flownet/schema'

import { checkPlan, checkTx, type Row } from '../checks'
import { DEPLOYMENT, explorerTx } from '../config'
import { withBase } from '../../lib/base'
import { fetchBundleFiles, loadIndex, VERDICT_TONE, type BundleEntry } from '../evidence'
import { Link, navigate, useSearch } from '../router'
import { useChain } from '../state'
import { Card, Notice, PageHead } from '../ui'

function Checks({ rows }: { rows: Row[] }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Result</th>
            <th>Check</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.id}-${i}`}>
              <td>
                <span className={`status status--${r.status === 'PASS' ? 'ok' : r.status === 'FAIL' ? 'error' : r.status === 'MISSING' ? 'warn' : 'muted'}`}>
                  {r.status}
                </span>
              </td>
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
        {v.flags.length > 0 && (
          <>
            {' '}
            · <span className="mono">{v.flags.join(' · ')}</span>
          </>
        )}
      </p>
      <Checks rows={v.checks.map((c) => ({ id: `${c.source}:${c.id}`, status: c.status, detail: c.detail }))} />
    </Card>
  )
}

// ------------------------------------------------------------------ by plan hash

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
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault()
          navigate(`/verify?plan=${hash.trim().toLowerCase()}`, { replace: true })
          run(hash.trim().toLowerCase())
        }}
      >
        <label htmlFor="v-plan" className="sr-only">
          Plan hash
        </label>
        <input id="v-plan" className="input mono" placeholder="64-character plan hash" value={hash} onChange={(e) => setHash(e.target.value)} />
        <button className="btn btn--primary" disabled={busy}>
          {busy ? 'Checking…' : 'Check'}
        </button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
      {state && (
        <>
          <Checks rows={state.rows} />
          <p className="muted">
            {state.tx && (
              <>
                <a href={explorerTx(state.tx)} target="_blank" rel="noreferrer">
                  Settle transaction <ExternalLink size={11} />
                </a>{' '}
                ·{' '}
              </>
            )}
            <Link to={`/settlements/${hash.trim().toLowerCase()}`}>Open plan</Link>
            {state.bundle && (
              <>
                {' '}
                · <Link to={`/verify?bundle=${encodeURIComponent(state.bundle.path)}`}>Verify its evidence bundle</Link>
              </>
            )}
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
      rows.push(...(await checkTx(h, chain.data?.events ?? [])))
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
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault()
          run()
        }}
      >
        <label htmlFor="v-tx" className="sr-only">
          Transaction hash
        </label>
        <input id="v-tx" className="input mono" placeholder="64-character transaction hash" value={hash} onChange={(e) => setHash(e.target.value)} />
        <button className="btn btn--primary" disabled={busy}>
          {busy ? 'Checking…' : 'Check'}
        </button>
      </form>
      {out && (
        <>
          <Checks rows={out.rows} />
          <p className="muted">
            <a href={explorerTx(hash.trim().toLowerCase())} target="_blank" rel="noreferrer">
              Explorer <ExternalLink size={11} />
            </a>
            {out.bundle && (
              <>
                {' '}
                · part of <Link to={`/verify?bundle=${encodeURIComponent(out.bundle.path)}`}>{out.bundle.run_id}</Link>
              </>
            )}
          </p>
        </>
      )}
    </Card>
  )
}

// ------------------------------------------------------------------ bundle

/** The committed event archive, raw: the verifier checks its SHA-256 itself. */
async function fetchArchive(): Promise<{ text: string; manifest: ArchiveManifest } | undefined> {
  const m = await fetch(withBase('/archive/manifest.json'))
  if (!m.ok || !(m.headers.get('content-type') ?? '').includes('json')) return undefined
  const manifest = (await m.json()) as ArchiveManifest
  const text = await (await fetch(withBase('/archive/events.jsonl'))).text()
  return { text, manifest }
}

function ByBundle({ initial }: { initial: string | null }) {
  const [offline, setOffline] = useState(false)
  const [useArchive, setUseArchive] = useState(true)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ v: Verdict; name: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const runEntries = async (name: string, entries: [string, Uint8Array][]) => {
    setBusy(true)
    setError(null)
    try {
      const archive = useArchive && !offline ? await fetchArchive() : undefined
      const v = await verifyBundle(bundleFrom(name, entries), { offline, rpcUrl: DEPLOYMENT.rpc_url, archive })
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
    const load = initial.startsWith('/evidence/ui/')
      ? fetch(withBase(initial))
          .then((r) => {
            if (!r.ok) throw new Error(`No UI bundle at ${initial}`)
            return r.text()
          })
          .then((text) => {
            if (live) return runEntries(initial.split('/').pop() ?? 'ui bundle', entriesFromUiBundle(text))
          })
      : loadIndex().then(async (idx) => {
          const entry = idx.bundles.find((b) => b.path === initial)
          if (!entry) throw new Error(`No published bundle at ${initial}`)
          const files = await fetchBundleFiles(entry)
          if (live) await runEntries(entry.run_id, files)
        })
    load.catch((e) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial])

  return (
    <>
      <Card title="Evidence bundle">
        <p>
          Select every file of one bundle folder (manifest.json, SHA256SUMS and the rest), or one bundle file exported from the web app
          (flownet-ui-bundle-….json). Files are read in this browser and never uploaded anywhere.
        </p>
        <div className="inline-form">
          <label className="btn btn--ghost">
            Choose files
            <input
              type="file"
              multiple
              className="sr-only"
              onChange={async (e) => {
                const list = [...(e.target.files ?? [])]
                e.target.value = ''
                if (!list.length) return
                if (list.length === 1) {
                  const text = await list[0].text()
                  if (isUiBundleText(text)) {
                    try {
                      await runEntries(list[0].name, entriesFromUiBundle(text))
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err))
                    }
                    return
                  }
                }
                const entries = await Promise.all(list.map(async (f) => [f.name, new Uint8Array(await f.arrayBuffer())] as [string, Uint8Array]))
                runEntries('uploaded bundle', entries)
              }}
            />
          </label>
          <label className="check">
            <input type="checkbox" checked={offline} onChange={(e) => setOffline(e.target.checked)} /> Offline (bundle only, no RPC; best result is
            VERIFIED_LOCAL)
          </label>
          <label className="check">
            <input type="checkbox" checked={useArchive} disabled={offline} onChange={(e) => setUseArchive(e.target.checked)} /> Cross-check with the event
            archive (for transactions older than the RPC window; can give ARCHIVE_VERIFIED)
          </label>
        </div>
        {busy && (
          <p className="muted" role="status">
            Verifying…
          </p>
        )}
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
        Labels: VERIFIED_ONCHAIN (bundle matches Testnet), VERIFIED_LOCAL (bundle consistent, network not consulted), PARTIAL (something is missing or the plan
        did not settle), ARCHIVE_ONLY (history is older than the RPC window), DATA_MISMATCH (something disagrees). This is a testnet prototype and has not been
        audited.
      </Notice>
      <ByPlan initial={plan} />
      <ByTx />
      <ByBundle initial={bundle} />
    </>
  )
}

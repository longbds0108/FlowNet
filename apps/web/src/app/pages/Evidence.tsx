import { ExternalLink } from 'lucide-react'

import { explorerTx } from '../config'
import { useEvidenceIndex, VERDICT_TONE } from '../evidence'
import { Link } from '../router'
import { Amount, Card, Empty, Notice, PageHead, DateTime } from '../ui'
import { withBase } from '../../lib/base'

const units = (v: string | undefined) => (v === undefined ? null : BigInt(v))

export default function Evidence() {
  const { index, error } = useEvidenceIndex()
  return (
    <>
      <PageHead
        title="Evidence"
        lead="Every Testnet run writes a bundle: manifest, invoices, plan, approvals, before and after state, transactions, events, metrics and SHA256SUMS. Each one was checked by the independent verifier; re-run it yourself on the Verify page or with the CLI."
        actions={
          <Link to="/verify" className="btn btn--primary">
            Verify a bundle
          </Link>
        }
      />
      <Notice tone="info">
        All data here is synthetic (demo wallets A–E on Testnet with a simulated asset). Nothing in these bundles is a real company, invoice or payment.
      </Notice>
      {error && <Notice tone="error">Could not load the evidence index: {error}</Notice>}
      {index && index.bundles.length === 0 && (
        <Card>
          <Empty title="No bundle published yet." />
        </Card>
      )}
      {index && <p className="muted">Index generated {index.generated_at_utc.replace('T', ' ').replace(/\.\d+Z$/, ' UTC')}.</p>}
      {index && (
        <section aria-labelledby="ui-runs-title">
          <h2 id="ui-runs-title">UI runs</h2>
          <p className="muted">
            Bundles exported from the web app after a settlement, signed in a browser wallet (signed_via: web-ui). Each one is checked by the same verifier; a
            bundle appears here only after it is committed under evidence/ui/ with share public.
          </p>
          {(index.ui_runs ?? []).length === 0 && (
            <Card>
              <Empty title="No UI run published yet.">
                TODO (human): run a live settlement with two or three wallets, export the bundle, and commit it under evidence/ui/. Until then this section
                stays empty.
              </Empty>
            </Card>
          )}
          {(index.ui_runs ?? []).map((r) => (
            <Card
              key={r.file}
              title={<>Settled in the web UI{r.wallet ? ` · ${r.wallet}` : ''}</>}
              actions={
                <span
                  className={`status status--${VERDICT_TONE[r.verification.label] ?? 'muted'}`}
                  title={`checked ${r.verification.checked_at_utc} (${r.verification.mode})`}
                >
                  {r.verification.label}
                </span>
              }
            >
              <dl className="kv kv--compact">
                <div>
                  <dt>Run</dt>
                  <dd className="mono">{r.run_id}</dd>
                </div>
                <div>
                  <dt>Recorded</dt>
                  <dd>
                    <DateTime sec={Math.floor(Date.parse(r.utc) / 1000)} />
                  </dd>
                </div>
                <div>
                  <dt>Signed via</dt>
                  <dd>{r.signed_via ?? 'unknown'}</dd>
                </div>
                {r.verification.flags.length > 0 && (
                  <div>
                    <dt>Flags</dt>
                    <dd className="mono">{r.verification.flags.join(' · ')}</dd>
                  </div>
                )}
                {r.plan_hash && (
                  <div>
                    <dt>Plan</dt>
                    <dd>
                      <Link to={`/settlements/${r.plan_hash}`} className="mono">
                        {r.plan_hash.slice(0, 16)}…
                      </Link>
                    </dd>
                  </div>
                )}
              </dl>
              <div className="card__foot">
                <a href={withBase(r.path)} className="btn btn--ghost btn--sm" download>
                  Download bundle
                </a>
                <Link to={`/verify?bundle=${encodeURIComponent(r.path)}`} className="btn btn--ghost btn--sm">
                  Re-verify in this browser
                </Link>
              </div>
            </Card>
          ))}
        </section>
      )}
      {index?.bundles.map((b) => {
        const v = b.verification
        const G = units(b.metrics.cleared_units_G)
        const L = units(b.metrics.net_funding_units_L)
        const fee = b.metrics.fee_charged_stroops_total
        return (
          <Card
            key={b.path}
            title={<>{b.scenario}</>}
            actions={
              <span className={`status status--${VERDICT_TONE[v.label] ?? 'muted'}`} title={`checked ${v.checked_at_utc} (${v.mode})`}>
                {v.label}
              </span>
            }
          >
            <dl className="kv kv--compact">
              <div>
                <dt>Run</dt>
                <dd className="mono">
                  {b.epoch}/{b.run_id}
                </dd>
              </div>
              <div>
                <dt>Recorded</dt>
                <dd>
                  <DateTime sec={Math.floor(Date.parse(b.utc) / 1000)} />
                </dd>
              </div>
              {b.acceptance_cases.length > 0 && (
                <div>
                  <dt>Acceptance cases</dt>
                  <dd>{b.acceptance_cases.join(', ')}</dd>
                </div>
              )}
              {v.flags.length > 0 && (
                <div>
                  <dt>Flags</dt>
                  <dd className="mono">{v.flags.join(' · ')}</dd>
                </div>
              )}
              {G !== null && (
                <div>
                  <dt>Cleared (G)</dt>
                  <dd>
                    <Amount units={G} />
                  </dd>
                </div>
              )}
              {L !== null && (
                <div>
                  <dt>Net funding (L)</dt>
                  <dd>
                    <Amount units={L} />
                  </dd>
                </div>
              )}
              <div>
                <dt>Transactions</dt>
                <dd>
                  {b.tx_count}
                  {b.metrics.simulation_only_rejections ? ` · ${b.metrics.simulation_only_rejections} rejected in simulation (no hash, never sent)` : ''}
                </dd>
              </div>
              {fee && (
                <div>
                  <dt>Fees charged</dt>
                  <dd className="mono">{(Number(fee) / 1e7).toFixed(7)} XLM</dd>
                </div>
              )}
              {b.plan_hash && (
                <div>
                  <dt>Plan</dt>
                  <dd>
                    <Link to={`/settlements/${b.plan_hash}`} className="mono">
                      {b.plan_hash.slice(0, 16)}…
                    </Link>
                  </dd>
                </div>
              )}
            </dl>
            <details className="details">
              <summary>Files and transactions</summary>
              <ul className="file-list">
                {b.files.map((f) => (
                  <li key={f}>
                    <a href={`${b.path}${f}`} target="_blank" rel="noreferrer" className="mono">
                      {f}
                    </a>
                  </li>
                ))}
                <li>
                  <a href={`${b.path}verification.json`} target="_blank" rel="noreferrer" className="mono">
                    verification.json
                  </a>{' '}
                  <span className="muted">(verifier output, not part of the sealed bundle)</span>
                </li>
              </ul>
              <ol className="tx-list">
                {b.tx_hashes.map((h) => (
                  <li key={h}>
                    <a href={explorerTx(h)} target="_blank" rel="noreferrer" className="mono">
                      {h.slice(0, 20)}… <ExternalLink size={11} aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ol>
            </details>
            <div className="card__foot">
              <Link to={`/verify?bundle=${encodeURIComponent(b.path)}`} className="btn btn--ghost btn--sm">
                Re-verify in this browser
              </Link>
            </div>
          </Card>
        )
      })}
    </>
  )
}

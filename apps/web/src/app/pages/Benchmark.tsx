import { useEffect, useState } from 'react'

import BENCH from '../../../../../docs/benchmark-planner.json'
import { useEvidenceIndex } from '../evidence'
import { Amount, Card, Notice, PageHead } from '../ui'

interface CompareRow {
  case: string
  method: string
  cleared: number
  residual: number
  net_debit_total: number
  payment_volume_excluding_deposits: number
}

const METHODS: Record<string, string> = {
  sequential: 'Pay one by one with cash on hand',
  bilateral_then_sequential: 'Net pairs, then pay one by one',
  all_or_nothing: 'Settle the whole group only if fully funded',
  adaptive: 'FlowNet (multilateral, partial, budget-aware)',
}

function useCsv(url: string): { rows: CompareRow[]; error: string | null } {
  const [s, setS] = useState<{ rows: CompareRow[]; error: string | null }>({ rows: [], error: null })
  useEffect(() => {
    fetch(url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((t) => {
        const [head, ...lines] = t.trim().split(/\r?\n/)
        const cols = head.split(',')
        setS({
          rows: lines.map((l) => {
            const v = l.split(',')
            return Object.fromEntries(cols.map((c, i) => [c, i < 2 ? v[i] : Number(v[i])])) as unknown as CompareRow
          }),
          error: null,
        })
      })
      .catch((e) => setS({ rows: [], error: e instanceof Error ? e.message : String(e) }))
  }, [url])
  return s
}

export default function Benchmark() {
  const { rows, error } = useCsv('/data/comparison.csv')
  const { index } = useEvidenceIndex()
  const [log, setLog] = useState<string | null>(null)
  useEffect(() => {
    fetch('/data/tests.log')
      .then((r) => (r.ok ? r.text() : null))
      .then(setLog)
      .catch(() => setLog(null))
  }, [])
  const cases = [...new Set(rows.map((r) => r.case))]
  const methods = [...new Set(rows.map((r) => r.method))]
  const runs = index?.bundles.filter((b) => b.metrics.cleared_units_G) ?? []

  return (
    <>
      <PageHead
        title="Benchmark"
        lead="How much debt each method clears for the same 10 / 8 / 7 triangle as A's available cash grows. Two sources, kept apart: a local reference simulation and the real Testnet runs."
      />

      <Card title="Local reference simulation">
        <Notice tone="info">
          Computed offline by the reference solver (solver.py / compare.py) on the starter fixture. Not on chain. Amounts are fixture units: A→B 10,000, B→C
          8,000, C→A 7,000 (total 25,000). The case name is A's cash, e.g. A-1000.
        </Notice>
        {error && <Notice tone="error">comparison.csv could not be loaded: {error}</Notice>}
        {rows.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">Debt cleared per method and case</caption>
              <thead>
                <tr>
                  <th>Case (A's cash)</th>
                  {methods.map((m) => (
                    <th key={m} className="num" title={METHODS[m]}>
                      {METHODS[m] ?? m}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => {
                  const best = Math.max(...rows.filter((r) => r.case === c).map((r) => r.cleared))
                  return (
                    <tr key={c}>
                      <td className="mono">{c}</td>
                      {methods.map((m) => {
                        const r = rows.find((x) => x.case === c && x.method === m)
                        return (
                          <td key={m} className={`num ${r && r.cleared === best ? 'is-best' : ''}`}>
                            {r ? (
                              <>
                                {r.cleared.toLocaleString()}
                                <span className="cell-sub"> cleared · {r.payment_volume_excluding_deposits.toLocaleString()} moved</span>
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted">"Moved" is the cash that changes hands outside deposits. FlowNet clears the same or more while moving only the net amount.</p>
      </Card>

      <Card title="Testnet runs">
        <Notice tone="info">
          Measured on Stellar Testnet with the deployed contract and demo wallets. Amounts are in the simulated asset with 7 decimals (1 fixture unit = 0.001).
        </Notice>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Scenario</th>
                <th className="num">Cleared (G)</th>
                <th className="num">Net funding (L)</th>
                <th className="num">Transactions</th>
                <th className="num">Fees (XLM)</th>
                <th>Verifier</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((b) => (
                <tr key={b.path}>
                  <td>{b.scenario}</td>
                  <td className="num">
                    <Amount units={BigInt(b.metrics.cleared_units_G)} code={false} />
                  </td>
                  <td className="num">
                    <Amount units={BigInt(b.metrics.net_funding_units_L ?? '0')} code={false} />
                  </td>
                  <td className="num">{b.metrics.transactions_submitted ?? b.tx_count}</td>
                  <td className="num mono">{b.metrics.fee_charged_stroops_total ? (Number(b.metrics.fee_charged_stroops_total) / 1e7).toFixed(4) : '—'}</td>
                  <td className="mono">{b.verification.label}</td>
                </tr>
              ))}
              {runs.length === 0 && (
                <tr>
                  <td colSpan={6} className="muted">
                    No published run.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Planner benchmark (synthetic networks)">
        <p className="muted">
          Seeded networks, {BENCH.seeds_per_size} per size, generated {BENCH.generated_utc} by scripts/benchmark-planner.ts on {BENCH.machine.cpu}. G / bound is
          the planner's cleared value divided by the exact whole-network bound, so it can never exceed 1. Greedy and MILP-assisted run on the same networks;
          these are measurements from that run, not a claim about other machines.
        </p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Wallets</th>
                <th>Invoices (mean)</th>
                <th>Greedy plans (mean)</th>
                <th>Greedy G / bound (mean)</th>
                <th>Greedy G / bound (min)</th>
                <th>MILP G / bound (mean)</th>
                <th>MILP better / worse</th>
                <th>Greedy time p50 / p95 (ms)</th>
                <th>MILP time p50 / p95 (ms)</th>
              </tr>
            </thead>
            <tbody>
              {BENCH.summary.map((r) => (
                <tr key={r.wallets}>
                  <td>{r.wallets}</td>
                  <td>{r.invoices_mean}</td>
                  <td>{r.plans_mean}</td>
                  <td>{r.ratio_mean ?? '—'}</td>
                  <td>{r.ratio_min ?? '—'}</td>
                  <td>{r.milp_ratio_mean ?? '—'}</td>
                  <td>
                    {r.milp_better_than_greedy} / {r.milp_worse_than_greedy}
                  </td>
                  <td>
                    {r.plan_ms_p50} / {r.plan_ms_p95}
                  </td>
                  <td>
                    {r.milp_ms_p50} / {r.milp_ms_p95}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">Full write-up: docs/benchmark-planner.md. Raw rows: docs/benchmark-planner.json.</p>
      </Card>

      {log && (
        <Card title="Reference solver tests (tests.log)">
          <pre className="log">{log}</pre>
        </Card>
      )}
    </>
  )
}

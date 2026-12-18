import { useEffect, useState } from 'react'

import BENCH from '../../../../../docs/benchmark-planner.json'
import { useEvidenceIndex } from '../evidence'
import { LineChart } from '../charts'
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
  const [metric, setMetric] = useState<'cleared' | 'moved'>('cleared')
  // "scaled" is a different fixture (units of 1, not 1,000), so it stays in the table but not on the shared axis.
  // A case is charted only when every method has a row for it, so no point is ever filled in.
  const chartCases = cases.filter((c) => c !== 'scaled' && methods.every((m) => rows.some((x) => x.case === c && x.method === m)))
  const series = methods.map((m) => ({
    id: m,
    label: METHODS[m] ?? m,
    strong: m === 'adaptive',
    values: chartCases.map((c) => {
      const r = rows.find((x) => x.case === c && x.method === m)!
      return metric === 'cleared' ? r.cleared : r.payment_volume_excluding_deposits
    }),
  }))

  return (
    <>
      <PageHead
        title="Benchmark"
        lead="How much debt each method clears for the same 10 / 8 / 7 triangle as A's available cash grows. Two sources, kept apart: a local reference simulation and the real Testnet runs."
      />

      {rows.length > 0 && (
        <Card
          title="Debt cleared as A's cash grows"
          actions={
            <div className="seg" role="group" aria-label="Metric">
              <button
                className={`seg__btn ${metric === 'cleared' ? 'is-active' : ''}`}
                aria-pressed={metric === 'cleared'}
                onClick={() => setMetric('cleared')}
              >
                Cleared
              </button>
              <button className={`seg__btn ${metric === 'moved' ? 'is-active' : ''}`} aria-pressed={metric === 'moved'} onClick={() => setMetric('moved')}>
                Cash moved
              </button>
            </div>
          }
        >
          <LineChart
            title={`${metric === 'cleared' ? 'Debt cleared' : 'Cash moved outside deposits'} per method, by A's cash (fixture units, local reference simulation)`}
            xLabels={chartCases}
            series={series}
            format={(v) => v.toLocaleString()}
          />
          <p className="muted">
            Same numbers as the table below, from the local reference simulation (fixture units, not on chain). The scaled case uses different units and is in
            the table only. Hover a case to read the exact values.
          </p>
        </Card>
      )}

      <Card title="Local reference simulation">
        <Notice tone="info">
          Computed offline by the reference solver (solver.py / compare.py) on the starter fixture. Not on chain. Amounts are fixture units: A→B 10,000, B→C
          8,000, C→A 7,000 (total 25,000). The case name is A's cash, e.g. A-1000.
        </Notice>
        {error && <Notice tone="error">comparison.csv could not be loaded: {error}</Notice>}
        {rows.length > 0 && (
          <div className="table-wrap">
            <table className="table table--cards">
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
                      <td className="mono" data-label="Case (A's cash)">
                        {c}
                      </td>
                      {methods.map((m) => {
                        const r = rows.find((x) => x.case === c && x.method === m)
                        return (
                          <td key={m} className={`num ${r && r.cleared === best ? 'is-best' : ''}`} data-label={METHODS[m] ?? m}>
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
          <table className="table table--cards">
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
                  <td data-label="Scenario">{b.scenario}</td>
                  <td className="num" data-label="Cleared (G)">
                    <Amount units={BigInt(b.metrics.cleared_units_G)} code={false} />
                  </td>
                  <td className="num" data-label="Net funding (L)">
                    <Amount units={BigInt(b.metrics.net_funding_units_L ?? '0')} code={false} />
                  </td>
                  <td className="num" data-label="Transactions">
                    {b.metrics.transactions_submitted ?? b.tx_count}
                  </td>
                  <td className="num mono" data-label="Fees (XLM)">
                    {b.metrics.fee_charged_stroops_total ? (Number(b.metrics.fee_charged_stroops_total) / 1e7).toFixed(4) : '—'}
                  </td>
                  <td className="mono" data-label="Verifier">
                    {b.verification.label}
                  </td>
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
          <table className="table table--cards table--sticky-first">
            <thead>
              <tr>
                <th>Wallets</th>
                <th className="num">Invoices (mean)</th>
                <th className="num">Greedy plans (mean)</th>
                <th className="num">Greedy G / bound (mean)</th>
                <th className="num">Greedy G / bound (min)</th>
                <th className="num">MILP G / bound (mean)</th>
                <th className="num">MILP better / worse</th>
                <th className="num">Greedy time p50 / p95 (ms)</th>
                <th className="num">MILP time p50 / p95 (ms)</th>
              </tr>
            </thead>
            <tbody>
              {BENCH.summary.map((r) => (
                <tr key={r.wallets}>
                  <td data-label="Wallets">{r.wallets}</td>
                  <td className="num" data-label="Invoices (mean)">
                    {r.invoices_mean}
                  </td>
                  <td className="num" data-label="Greedy plans (mean)">
                    {r.plans_mean}
                  </td>
                  <td className="num" data-label="Greedy G / bound (mean)">
                    {r.ratio_mean ?? '—'}
                  </td>
                  <td className="num" data-label="Greedy G / bound (min)">
                    {r.ratio_min ?? '—'}
                  </td>
                  <td className="num" data-label="MILP G / bound (mean)">
                    {r.milp_ratio_mean ?? '—'}
                  </td>
                  <td className="num" data-label="MILP better / worse">
                    {r.milp_better_than_greedy} / {r.milp_worse_than_greedy}
                  </td>
                  <td className="num" data-label="Greedy time p50 / p95 (ms)">
                    {r.plan_ms_p50} / {r.plan_ms_p95}
                  </td>
                  <td className="num" data-label="MILP time p50 / p95 (ms)">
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

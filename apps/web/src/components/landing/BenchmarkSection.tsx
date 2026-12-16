import { useId, useState, type KeyboardEvent } from 'react'
import { Download } from 'lucide-react'
import { SectionHeading } from '../ui/SectionHeading'
import { Reveal } from '../ui/Reveal'
import { Button } from '../ui/Button'
import { AnimatedNumber } from '../ui/AnimatedNumber'
import { benchmarkCases, methods, metrics, type CaseId, type MetricId } from '../../data/benchmark'
import { totalObligations } from '../../data/settlementExample'
import { links } from '../../data/landingContent'
import { fmt } from '../../lib/format'

export function BenchmarkSection() {
  const [caseId, setCaseId] = useState<CaseId>('A-1000')
  const [metric, setMetric] = useState<MetricId>('cleared')
  const tabsId = useId()
  const current = benchmarkCases.find((c) => c.id === caseId)!
  const m = metrics.find((x) => x.id === metric)!

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? metrics.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + metrics.length) % metrics.length
    setMetric(metrics[next].id)
    document.getElementById(`${tabsId}-tab-${next}`)?.focus()
  }

  return (
    <section className="section bench" id="benchmark" aria-labelledby="bench-title">
      <div className="container">
        <SectionHeading
          id="bench-title"
          eyebrow="Benchmark"
          title="See the difference in numbers."
          description="Four ways to settle the same three invoices with the same opening balances. Output of compare.py, run locally."
        />

        <Reveal className="report">
          <header className="report__head">
            <div className="report__meta">
              <span className="report__badge">Local simulation</span>
              <span className="report__badge">Synthetic dataset</span>
              <span className="report__badge">Network fees excluded</span>
            </div>
            <div className="report__case" role="group" aria-label="Liquidity from Company A">
              <span className="report__case-label">Liquidity from A</span>
              <div className="report__case-opts">
                {benchmarkCases.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`report__case-btn financial-number${c.id === caseId ? ' is-active' : ''}`}
                    aria-pressed={c.id === caseId}
                    onClick={() => setCaseId(c.id)}
                  >
                    {fmt(c.liquidity)}
                  </button>
                ))}
              </div>
            </div>
          </header>

          <div className="report__tabs" role="tablist" aria-label="Metric">
            {metrics.map((x, i) => (
              <button
                key={x.id}
                id={`${tabsId}-tab-${i}`}
                role="tab"
                type="button"
                aria-selected={metric === x.id}
                aria-controls={`${tabsId}-panel`}
                tabIndex={metric === x.id ? 0 : -1}
                className={`report__tab${metric === x.id ? ' is-active' : ''}`}
                onClick={() => setMetric(x.id)}
                onKeyDown={(e) => onTabKey(e, i)}
              >
                {x.label}
              </button>
            ))}
          </div>

          <div id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-tab-${metrics.indexOf(m)}`} className="report__panel">
            <p className="report__note">
              <span className={`report__dir report__dir--${m.better}`}>{m.better === 'higher' ? 'Higher is better' : 'Lower is better'}</span>
              {m.note}
            </p>
            <ul className="bars">
              {methods.map((meth) => {
                const v = current.rows[meth.id][metric]
                const isFlow = meth.id === 'adaptive'
                return (
                  <li key={meth.id} className={`bar-row${isFlow ? ' is-flownet' : ''}`}>
                    <div className="bar-row__label">
                      <span className="bar-row__name">{meth.label}</span>
                      <span className="bar-row__desc">{meth.description}</span>
                    </div>
                    <div className="bar-row__track" aria-hidden="true">
                      <span className="bar-row__fill" style={{ transform: `scaleX(${v / totalObligations})` }} />
                    </div>
                    <span className="bar-row__value">
                      <AnimatedNumber value={v} />
                      <span className="unit"> FUSD</span>
                    </span>
                  </li>
                )
              })}
            </ul>
            <p className="report__scale caption">Bar scale: 0 to {fmt(totalObligations)} FUSD, the total face value of the three invoices.</p>
          </div>

          <div className="report__table-wrap">
            <table className="report-table">
              <caption>
                All metrics with {fmt(current.liquidity)} FUSD from Company A. Rows copied from comparison.csv.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Method</th>
                  <th scope="col">Cleared</th>
                  <th scope="col">Remaining</th>
                  <th scope="col">Payment volume</th>
                  <th scope="col">Net debit total</th>
                </tr>
              </thead>
              <tbody>
                {methods.map((meth) => {
                  const r = current.rows[meth.id]
                  return (
                    <tr key={meth.id} className={meth.id === 'adaptive' ? 'is-flownet' : ''}>
                      <th scope="row">{meth.short}</th>
                      <td data-label="Cleared" className="financial-number">
                        {fmt(r.cleared)}
                      </td>
                      <td data-label="Remaining" className="financial-number">
                        {fmt(r.residual)}
                      </td>
                      <td data-label="Payment volume" className="financial-number">
                        {fmt(r.paymentVolume)}
                      </td>
                      <td data-label="Net debit total" className="financial-number">
                        {fmt(r.netDebitTotal)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <footer className="report__foot">
            <ul className="report__footnotes">
              <li>Payment volume excludes vault deposits. For sequential methods it sums transfers between parties; for FlowNet it is the vault payout.</li>
              <li>
                With 1,000 FUSD, sequential payment that reuses received cash also clears 23,000. FlowNet’s difference here is how much money moves,
                not how much debt clears.
              </li>
              <li>Fees, signing time and transaction counts have not been measured. No cost or speed claim is made.</li>
            </ul>
            <div className="report__cta">
              <Button
                href={links.benchmarkCsv}
                variant="secondary"
                icon="arrow"
                leading={<Download size={16} strokeWidth={1.9} aria-hidden="true" className="btn__icon--lead" />}
                download="flownet-comparison.csv"
              >
                Explore Benchmarks
              </Button>
              <span className="caption">Downloads comparison.csv from the local run</span>
            </div>
          </footer>
        </Reveal>
      </div>
    </section>
  )
}

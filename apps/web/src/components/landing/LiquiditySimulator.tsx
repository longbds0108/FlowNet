import { useId, useMemo, useState, type ChangeEvent, type CSSProperties } from 'react'
import { RotateCcw } from 'lucide-react'
import { SectionHeading } from '../ui/SectionHeading'
import { Reveal } from '../ui/Reveal'
import { AnimatedNumber } from '../ui/AnimatedNumber'
import { SettlementNetwork } from './SettlementNetwork'
import {
  LIQUIDITY_DEFAULT,
  LIQUIDITY_MAX,
  LIQUIDITY_MIN,
  LIQUIDITY_PRESETS,
  LIQUIDITY_STEP,
  exampleInvoices,
  runScenario,
  totalObligations,
} from '../../data/settlementExample'
import { describeNet, fmt, fmtPct } from '../../lib/format'

const parseAmount = (raw: string): number | null => {
  const cleaned = raw.replace(/[\s,]/g, '')
  if (!/^\d+$/.test(cleaned)) return null
  const n = Number(cleaned)
  return n >= LIQUIDITY_MIN && n <= LIQUIDITY_MAX ? n : null
}

export function LiquiditySimulator() {
  const [liquidity, setLiquidity] = useState(LIQUIDITY_DEFAULT)
  const [draft, setDraft] = useState(fmt(LIQUIDITY_DEFAULT))
  const [invalid, setInvalid] = useState(false)
  const inputId = useId()
  const sliderId = useId()
  const errorId = useId()

  const result = useMemo(() => runScenario(liquidity), [liquidity])

  const commit = (n: number) => {
    setLiquidity(n)
    setDraft(fmt(n))
    setInvalid(false)
  }

  const onDraft = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    setDraft(raw)
    const n = parseAmount(raw)
    setInvalid(n === null && raw.trim() !== '')
    if (n !== null) setLiquidity(n)
  }

  const fill = ((liquidity - LIQUIDITY_MIN) / (LIQUIDITY_MAX - LIQUIDITY_MIN)) * 100
  const nets = (['A', 'B', 'C'] as const).map((id) => ({ id, ...describeNet(result.netDebit[id]) }))

  return (
    <section className="section sim" id="simulator" aria-labelledby="sim-title">
      <div className="container">
        <SectionHeading
          id="sim-title"
          eyebrow="Liquidity simulator"
          title={
            <>
              How much can you settle
              <br className="br-desktop" /> with the liquidity you have?
            </>
          }
          description="Move the slider to change how much Company A deposits. The reference solver recalculates the plan in your browser."
        />

        <Reveal className="sim-panel">
          <div className="sim-panel__grid">
            <div className="sim-panel__left">
              <div className="sim-panel__left-head">
                <span className="sim-tag">Sample network · 3 invoices · {fmt(totalObligations)} FUSD</span>
              </div>
              <SettlementNetwork result={result} />
            </div>

            <div className="sim-panel__right">
              <div className="sim-control">
                <div className="sim-control__top">
                  <label htmlFor={sliderId} className="sim-control__label">
                    Liquidity from Company A
                  </label>
                  <div className={`sim-input${invalid ? ' is-invalid' : ''}`}>
                    <label htmlFor={inputId} className="sr-only">
                      Exact liquidity in FUSD
                    </label>
                    <input
                      id={inputId}
                      inputMode="numeric"
                      autoComplete="off"
                      value={draft}
                      onChange={onDraft}
                      onBlur={() => commit(liquidity)}
                      onKeyDown={(e) => e.key === 'Enter' && commit(liquidity)}
                      aria-invalid={invalid}
                      aria-describedby={invalid ? errorId : undefined}
                      className="financial-number"
                    />
                    <span>FUSD</span>
                  </div>
                </div>
                <input
                  id={sliderId}
                  type="range"
                  min={LIQUIDITY_MIN}
                  max={LIQUIDITY_MAX}
                  step={LIQUIDITY_STEP}
                  value={liquidity}
                  onChange={(e) => commit(Number(e.target.value))}
                  className="sim-range"
                  style={{ '--fill': `${fill}%` } as CSSProperties}
                  aria-valuetext={`${fmt(liquidity)} FUSD`}
                />
                <div className="sim-range__scale mono" aria-hidden="true">
                  <span>0</span>
                  <span>{fmt(LIQUIDITY_MAX)}</span>
                </div>
                <p id={errorId} className="sim-input__error" aria-live="polite">
                  {invalid ? `Enter a whole number from 0 to ${fmt(LIQUIDITY_MAX)}.` : ''}
                </p>
                <div className="sim-presets" role="group" aria-label="Quick select liquidity">
                  {LIQUIDITY_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={`sim-preset${liquidity === p ? ' is-active' : ''}`}
                      aria-pressed={liquidity === p}
                      onClick={() => commit(p)}
                    >
                      ${fmt(p)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sim-results" aria-live="polite">
                <dl className="sim-results__main">
                  <dt>Obligations cleared</dt>
                  <dd>
                    <AnimatedNumber value={result.cleared} className="sim-results__big" />
                    <span className="sim-results__of">of {fmt(totalObligations)} FUSD</span>
                  </dd>
                  <dd className="sim-results__progress">
                    <div
                      className="progress progress--dark"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(result.clearedPct)}
                      aria-label="Share of obligations cleared"
                    >
                      <div className="progress__fill" style={{ transform: `scaleX(${result.clearedPct / 100})` }} />
                    </div>
                    <span className="financial-number">{fmtPct(result.clearedPct)}</span>
                  </dd>
                </dl>
                <dl className="sim-results__row">
                  <div>
                    <dt>Remaining debt</dt>
                    <dd>
                      <AnimatedNumber value={result.remaining} /> <span className="unit">FUSD</span>
                    </dd>
                  </div>
                  <div>
                    <dt>Money moved</dt>
                    <dd>
                      <AnimatedNumber value={result.netFunding} /> <span className="unit">FUSD</span>
                    </dd>
                  </div>
                </dl>
                <dl className="sim-nets">
                  <dt className="sr-only">Net position per company</dt>
                  {nets.map((n) => (
                    <dd key={n.id} className={`sim-nets__item sim-nets__item--${n.tone}`}>
                      <span className="sim-nets__who">{n.id}</span>
                      <span className="sim-nets__verb">{n.verb}</span>
                      <AnimatedNumber value={n.amount} className="sim-nets__amt" />
                    </dd>
                  ))}
                </dl>
              </div>

              <table className="sim-table">
                <caption className="sr-only">Per-invoice result</caption>
                <thead>
                  <tr>
                    <th scope="col">Invoice</th>
                    <th scope="col">Face</th>
                    <th scope="col">Applied</th>
                    <th scope="col">Left</th>
                  </tr>
                </thead>
                <tbody>
                  {exampleInvoices.map((inv, i) => (
                    <tr key={inv.id}>
                      <th scope="row">
                        <span className="mono">{inv.id}</span> {inv.debtor}→{inv.creditor}
                      </th>
                      <td className="financial-number">{fmt(inv.amount)}</td>
                      <td className="financial-number">{fmt(result.applied[i])}</td>
                      <td className={`financial-number${result.residual[i] === 0 ? ' is-zero' : ''}`}>{fmt(result.residual[i])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="sim-actions">
                <button type="button" className="btn btn--dark-outline btn--sm" onClick={() => commit(LIQUIDITY_DEFAULT)}>
                  <RotateCcw className="btn__icon btn__icon--lead" size={15} strokeWidth={1.9} aria-hidden="true" />
                  <span>Reset</span>
                </button>
                <button type="button" className="btn btn--mint btn--sm" disabled aria-describedby="sim-full-note">
                  <span>Open full simulator</span>
                </button>
                <span id="sim-full-note" className="sim-actions__note">
                  In development
                </span>
              </div>
            </div>
          </div>
          <p className="sim-footnote">
            Illustrative simulation using sample invoices. Network fees are excluded. The percentage is the share of invoice value cleared, not a saving. Runs
            the project’s reference solver (solver.py, ported to TypeScript) locally.
          </p>
        </Reveal>
      </div>
    </section>
  )
}

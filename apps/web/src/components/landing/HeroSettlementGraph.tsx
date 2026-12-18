import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { CompanyGlyph } from './CompanyGlyph'
import { FlowNetMark } from '../ui/Logo'
import { AnimatedNumber } from '../ui/AnimatedNumber'
import { companies, exampleInvoices, heroScenario, totalObligations, type CompanyId } from '../../data/settlementExample'
import { VIEW_H, VIEW_W, cubicAngle, cubicAt, cubicPath, edgeCurves, enginePos, nodePos, pct } from '../../lib/geometry'
import { fmt, fmtPct } from '../../lib/format'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { useInViewport } from '../../hooks/useInViewport'

/**
 * Phase 1 nodes appear · 2 obligations draw · 3 value flows · 4 engine computes
 * · 5 obligations update · 6 final result. Runs once; Replay restarts it.
 */
type Phase = 0 | 1 | 2 | 3 | 4 | 5 | 6
const SCHEDULE: [Phase, number][] = [
  [1, 120],
  [2, 820],
  [3, 1800],
  [4, 2900],
  [5, 4100],
  [6, 5000],
]

type View = 'before' | 'after'

const result = heroScenario
const appliedBy = Object.fromEntries(exampleInvoices.map((inv, i) => [inv.id, result.applied[i]])) as Record<string, number>
const residualBy = Object.fromEntries(exampleInvoices.map((inv, i) => [inv.id, result.residual[i]])) as Record<string, number>

/** Stroke width scaled by outstanding amount. */
const widthFor = (amount: number) => (amount <= 0 ? 1.25 : 1.5 + (amount / 10_000) * 4.5)

const afterStatus: Record<CompanyId, { text: string; tone: 'warn' | 'ok' }> = {
  A: { text: `Owes B ${fmt(residualBy.I1)}`, tone: 'warn' },
  B: { text: `Owed ${fmt(residualBy.I1)} by A`, tone: 'warn' },
  C: { text: 'Fully settled', tone: 'ok' },
}

function netLine(id: CompanyId) {
  const d = result.netDebit[id]
  if (d > 0) return { label: 'Net payment', value: d }
  if (d < 0) return { label: 'Net receipt', value: -d }
  return { label: 'Net payment', value: 0 }
}

export function HeroSettlementGraph() {
  const reduced = usePrefersReducedMotion()
  const rootRef = useRef<HTMLDivElement>(null)
  const inView = useInViewport(rootRef)
  const seen = useInViewport(rootRef, { threshold: 0.2, once: true })
  const [phase, setPhase] = useState<Phase>(0)
  const [override, setOverride] = useState<View | null>(null)
  const [run, setRun] = useState(0)
  const timers = useRef<number[]>([])

  const clearTimers = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
  }

  // Start once, the first time the artwork is visible, and again on Replay.
  useEffect(() => {
    if (!seen) return
    if (reduced) {
      const id = requestAnimationFrame(() => setPhase(6))
      return () => cancelAnimationFrame(id)
    }
    timers.current = SCHEDULE.map(([p, at]) => window.setTimeout(() => setPhase(p), at))
    return clearTimers
  }, [seen, reduced, run])

  const replay = useCallback(() => {
    clearTimers()
    setOverride(null)
    setPhase(0)
    setRun((r) => r + 1)
  }, [])

  const choose = (v: View) => {
    clearTimers()
    setOverride(v)
    setPhase(6)
  }

  const view: View = override ?? (phase >= 5 ? 'after' : 'before')
  const done = phase >= 6
  const showFlow = phase >= 3 && phase <= 5 && !reduced
  const sequenceRunning = phase > 0 && phase < 6

  const engineLabel = phase === 4 ? 'Calculating plan…' : phase === 5 ? 'Applying plan' : done && view === 'after' ? 'Plan applied' : 'Settlement engine'

  return (
    <div
      ref={rootRef}
      className="hero-art"
      data-phase={phase}
      data-view={view}
      data-paused={!inView}
      role="group"
      aria-label="Interactive example: three companies settle 25,000 FUSD of invoices with 1,000 FUSD of liquidity"
    >
      <div className="hero-art__toolbar">
        <span className="hero-art__tag">
          <span className="hero-art__tag-dot" aria-hidden="true" />
          Interactive example
        </span>
        <div className="hero-art__controls">
          <div className="segmented" role="radiogroup" aria-label="Settlement view">
            {(['before', 'after'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={view === v}
                className={`segmented__btn${view === v ? ' is-active' : ''}`}
                onClick={() => choose(v)}
              >
                {v === 'before' ? 'Before' : 'After'}
                <span className="label-full"> settlement</span>
              </button>
            ))}
          </div>
          <button type="button" className="icon-btn" onClick={replay} aria-label="Replay animation" title="Replay animation" disabled={sequenceRunning}>
            <RotateCcw size={16} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="hero-art__stage" style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}` }}>
        <svg className="hero-art__svg" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} aria-hidden="true">
          <defs>
            <radialGradient id="hero-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" style={{ stopColor: 'var(--accent)' }} stopOpacity="0.28" />
              <stop offset="55%" style={{ stopColor: 'var(--accent)' }} stopOpacity="0.07" />
              <stop offset="100%" style={{ stopColor: 'var(--accent)' }} stopOpacity="0" />
            </radialGradient>
            <linearGradient id="hero-edge" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" style={{ stopColor: 'var(--edge-gradient-start)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--edge-gradient-end)' }} />
            </linearGradient>
          </defs>

          <circle cx={enginePos[0]} cy={enginePos[1]} r="150" fill="url(#hero-glow)" className="hero-art__glow" />

          {/* Spokes: engine reads each node; in the final view two carry net cash. */}
          {companies.map(({ id }) => {
            const [x, y] = nodePos[id]
            const net = result.netDebit[id]
            const carriesCash = view === 'after' && done && net !== 0
            return (
              <line
                key={id}
                x1={enginePos[0]}
                y1={enginePos[1]}
                x2={x}
                y2={y}
                className={`spoke${phase >= 4 ? ' is-on' : ''}${carriesCash ? ' is-cash' : ''}`}
              />
            )
          })}

          {exampleInvoices.map((inv) => {
            const curve = edgeCurves[inv.id as keyof typeof edgeCurves]
            const amount = view === 'after' ? residualBy[inv.id] : inv.amount
            const cleared = view === 'after' && residualBy[inv.id] === 0
            const [ax, ay] = cubicAt(curve, 0.3)
            return (
              <g key={inv.id} className={`edge${phase >= 2 ? ' is-drawn' : ''}${cleared ? ' is-cleared' : ''}`}>
                <path d={cubicPath(curve)} className="edge__track" />
                <path d={cubicPath(curve)} className="edge__line" pathLength={1} style={{ strokeWidth: widthFor(amount) }} />
                <path d="M-5 -4.5 L2 0 L-5 4.5" className="edge__arrow" transform={`translate(${ax} ${ay}) rotate(${cubicAngle(curve, 0.3)})`} />
                {showFlow && (
                  <circle r="3.2" className="edge__dot">
                    <animateMotion dur="2.2s" repeatCount="indefinite" path={cubicPath(curve)} />
                  </circle>
                )}
              </g>
            )
          })}

          {/* Settlement engine: layered geometry around the mark. */}
          <g
            className={`engine${phase >= 4 ? ' is-active' : ''}${phase === 4 ? ' is-computing' : ''}`}
            transform={`translate(${enginePos[0]} ${enginePos[1]})`}
          >
            <circle r="58" className="engine__halo" />
            <g className="engine__ring">
              <rect x="-44" y="-44" width="88" height="88" rx="22" transform="rotate(45)" className="engine__layer engine__layer--1" />
            </g>
            <rect x="-38" y="-38" width="76" height="76" rx="20" className="engine__layer engine__layer--2" />
            <rect x="-30" y="-30" width="60" height="60" rx="16" className="engine__layer engine__layer--3" />
          </g>
        </svg>

        <div className="engine__mark" style={pct(enginePos)} aria-hidden="true">
          <FlowNetMark size={30} />
        </div>
        <div className={`engine__chip${phase >= 1 ? ' is-on' : ''}`} style={pct([enginePos[0], enginePos[1] + 66])} aria-live="polite">
          {engineLabel}
        </div>

        {companies.map((c, i) => {
          const net = netLine(c.id)
          const payable = exampleInvoices.find((inv) => inv.debtor === c.id)!
          const status = view === 'after' ? afterStatus[c.id] : { text: 'Outstanding', tone: 'pending' as const }
          return (
            <div
              key={c.id}
              className={`node-card node-card--${c.id}${phase >= 1 ? ' is-in' : ''}`}
              style={{ ...pct(nodePos[c.id]), transitionDelay: phase === 1 ? `${i * 140}ms` : '0ms' }}
            >
              <div className="node-card__head">
                <CompanyGlyph id={c.id} size={26} />
                <div>
                  <p className="node-card__name">{c.name}</p>
                  <p className="node-card__role">{c.role}</p>
                </div>
              </div>
              <div className="node-card__row">
                <span className="node-card__label">{view === 'after' ? net.label : 'Payable'}</span>{' '}
                <AnimatedNumber value={view === 'after' ? net.value : payable.amount} className="node-card__amount" />
              </div>
              <p className={`node-card__status node-card__status--${status.tone}`}>
                <span className="node-card__status-dot" aria-hidden="true" />
                {status.text}
              </p>
            </div>
          )
        })}

        {exampleInvoices.map((inv) => {
          const curve = edgeCurves[inv.id as keyof typeof edgeCurves]
          const remaining = residualBy[inv.id]
          const cleared = view === 'after' && remaining === 0
          return (
            <div key={inv.id} className={`edge-label${phase >= 2 ? ' is-in' : ''}${cleared ? ' is-cleared' : ''}`} style={pct(cubicAt(curve, 0.55))}>
              <span className="edge-label__route">
                {inv.debtor} → {inv.creditor}
              </span>{' '}
              {cleared ? (
                <span className="edge-label__value">
                  <Check size={13} strokeWidth={2.4} aria-hidden="true" /> Cleared
                </span>
              ) : (
                <span className="edge-label__value">
                  <AnimatedNumber value={view === 'after' ? remaining : inv.amount} />{' '}
                  <span className="edge-label__unit">{view === 'after' ? 'left' : 'FUSD'}</span>
                </span>
              )}
            </div>
          )
        })}
      </div>

      <div className="hero-summary">
        <dl className="hero-summary__cell">
          <dt>Total obligations</dt>
          <dd className="financial-number">
            {fmt(totalObligations)} <span>FUSD</span>
          </dd>
        </dl>
        <dl className="hero-summary__cell">
          <dt>Available liquidity</dt>
          <dd className="financial-number">
            {fmt(result.liquidity)} <span>FUSD</span>
          </dd>
        </dl>
        <dl className="hero-summary__cell hero-summary__cell--brand">
          <dt>Obligations cleared</dt>
          <dd className="financial-number">
            <AnimatedNumber value={phase >= 5 ? result.cleared : 0} duration={900} /> <span>FUSD</span>
          </dd>
        </dl>
        <dl className="hero-summary__cell">
          <dt>Remaining debt</dt>
          <dd className="financial-number">
            <AnimatedNumber value={phase >= 5 ? result.remaining : totalObligations} duration={900} /> <span>FUSD</span>
          </dd>
        </dl>
        <div className="hero-summary__progress">
          <div
            className="progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={phase >= 5 ? Math.round(result.clearedPct) : 0}
            aria-label="Share of obligations cleared"
          >
            <div className="progress__fill" style={{ transform: `scaleX(${phase >= 5 ? result.clearedPct / 100 : 0})` }} />
          </div>
          <p>
            <span className="financial-number hero-summary__pct">{fmtPct(phase >= 5 ? result.clearedPct : 0)}</span> of obligations cleared
            <span className="hero-summary__net">
              {' · '}A pays {fmt(netLine('A').value)}, C receives {fmt(netLine('C').value)}, B moves {fmt(netLine('B').value)}
            </span>
          </p>
        </div>
      </div>
      <p className="sr-only">
        Before settlement: A owes B 10,000, B owes C 8,000 and C owes A 7,000 FUSD. With 1,000 FUSD from A, the plan applies
        {` ${fmt(appliedBy.I1)}, ${fmt(appliedBy.I2)} and ${fmt(appliedBy.I3)} `}
        to the three invoices. Afterwards A still owes B 2,000 FUSD; the other two invoices are paid. A pays 1,000 net and C receives 1,000 net. B moves no
        money.
      </p>
    </div>
  )
}

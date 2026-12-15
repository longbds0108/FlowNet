import { useRef } from 'react'
import { Check } from 'lucide-react'
import { CompanyGlyph } from './CompanyGlyph'
import { AnimatedNumber } from '../ui/AnimatedNumber'
import { companies, exampleInvoices, type ScenarioResult } from '../../data/settlementExample'
import { VIEW_H, VIEW_W, cubicAngle, cubicAt, cubicPath, edgeCurves, enginePos, nodePos, pct } from '../../lib/geometry'
import { describeNet } from '../../lib/format'
import { useInViewport } from '../../hooks/useInViewport'

const MAX_FACE = 10_000
const edgeWidth = (remaining: number) => (remaining <= 0 ? 1.4 : 1.6 + (remaining / MAX_FACE) * 7)

/** Dark-theme obligation network whose edges and balances follow the solver output. */
export function SettlementNetwork({ result }: { result: ScenarioResult }) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInViewport(ref)

  return (
    <div ref={ref} className="sim-net" data-paused={!inView}>
      <div className="sim-net__stage" style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}` }}>
        <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="sim-net__svg" aria-hidden="true">
          <defs>
            <radialGradient id="sim-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#32d6a0" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#32d6a0" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx={enginePos[0]} cy={enginePos[1]} r="130" fill="url(#sim-glow)" />

          {/* Cash legs through the vault: deposit from payers, payout to receivers. */}
          {companies.map(({ id }) => {
            const d = result.netDebit[id]
            const [x, y] = nodePos[id]
            const active = d !== 0
            const w = active ? 1.4 + (Math.abs(d) / 3000) * 3.2 : 1
            const [x1, y1, x2, y2] = d > 0 ? [x, y, enginePos[0], enginePos[1]] : [enginePos[0], enginePos[1], x, y]
            return (
              <line
                key={id}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                className={`sim-leg${active ? ' is-active' : ''}`}
                style={{ strokeWidth: w }}
              />
            )
          })}

          {exampleInvoices.map((inv, i) => {
            const curve = edgeCurves[inv.id as keyof typeof edgeCurves]
            const remaining = result.residual[i]
            const [ax, ay] = cubicAt(curve, 0.3)
            return (
              <g key={inv.id} className={`sim-edge${remaining === 0 ? ' is-cleared' : ''}`}>
                <path d={cubicPath(curve)} className="sim-edge__track" />
                <path d={cubicPath(curve)} className="sim-edge__line" style={{ strokeWidth: edgeWidth(remaining) }} />
                <path d="M-5 -4.5 L2 0 L-5 4.5" className="sim-edge__arrow" transform={`translate(${ax} ${ay}) rotate(${cubicAngle(curve, 0.3)})`} />
              </g>
            )
          })}

          <g transform={`translate(${enginePos[0]} ${enginePos[1]})`} className="sim-vault">
            <rect x="-46" y="-46" width="92" height="92" rx="24" transform="rotate(45)" className="sim-vault__outer" />
            <rect x="-36" y="-36" width="72" height="72" rx="18" className="sim-vault__inner" />
          </g>
        </svg>

        <div className="sim-vault__label" style={pct(enginePos)}>
          <span>Vault</span>
          <AnimatedNumber value={result.netFunding} className="sim-vault__amount" />
          <span className="sim-vault__unit">USDC used</span>
        </div>

        {companies.map((c) => {
          const n = describeNet(result.netDebit[c.id])
          return (
            <div key={c.id} className={`sim-node sim-node--${n.tone}`} style={pct(nodePos[c.id])}>
              <div className="sim-node__head">
                <CompanyGlyph id={c.id} size={24} dark />
                <span className="sim-node__name">{c.name}</span>
              </div>
              <div className="sim-node__net">
                <span className="sim-node__verb">{n.verb}</span>{' '}
                <AnimatedNumber value={n.amount} className="sim-node__amount" />
              </div>
            </div>
          )
        })}

        {exampleInvoices.map((inv, i) => {
          const curve = edgeCurves[inv.id as keyof typeof edgeCurves]
          const remaining = result.residual[i]
          return (
            <div key={inv.id} className={`sim-label${remaining === 0 ? ' is-cleared' : ''}`} style={pct(cubicAt(curve, 0.55))}>
              <span className="sim-label__route mono">
                {inv.debtor}→{inv.creditor}
              </span>{' '}
              {remaining === 0 ? (
                <span className="sim-label__value">
                  <Check size={12} strokeWidth={2.6} aria-hidden="true" /> Paid
                </span>
              ) : (
                <span className="sim-label__value">
                  <AnimatedNumber value={remaining} /> <span className="sim-label__unit">left</span>
                </span>
              )}
            </div>
          )
        })}
      </div>
      <ul className="sim-net__legend" aria-hidden="true">
        <li>
          <span className="legend-swatch legend-swatch--debt" /> Line width = debt still owed
        </li>
        <li>
          <span className="legend-swatch legend-swatch--cash" /> Cash through the vault
        </li>
      </ul>
    </div>
  )
}

import { useRef } from 'react'
import { Button } from '../ui/Button'
import { Reveal } from '../ui/Reveal'
import { FlowNetMark } from '../ui/Logo'
import { links } from '../../data/landingContent'
import { useInViewport } from '../../hooks/useInViewport'

/**
 * Lines from the card's edges converge on the mark. The SVG is centred on the
 * emblem itself, so the convergence point stays on the logo at every width.
 */
const W = 1600
const H = 1400
const CX = W / 2
const CY = H / 2
const origins: [number, number][] = [
  [0, 520],
  [0, 700],
  [0, 860],
  [0, 1020],
  [0, 1180],
  [1600, 560],
  [1600, 740],
  [1600, 900],
  [1600, 1060],
  [1600, 1220],
  [260, 1400],
  [560, 1400],
  [1040, 1400],
  [1340, 1400],
  [420, 0],
  [1180, 0],
]
const paths = origins.map(([x, y]) => {
  const c1x = x + (CX - x) * 0.6
  const c2x = CX + (x - CX) * 0.16
  const c2y = CY + (y - CY) * 0.1
  return `M${x} ${y} C${c1x} ${y}, ${c2x} ${c2y}, ${CX} ${CY}`
})

export function FinalCTA() {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInViewport(ref)
  const appTitle = links.appIsLive ? undefined : 'The full app is in development. Opens the in-page simulator.'

  return (
    <section className="final" aria-labelledby="final-title">
      <div className="container">
        <div ref={ref} className="final__card" data-paused={!inView}>
          <div className="final__glow" aria-hidden="true" />
          <Reveal className="final__content">
            <div className="final__emblem" aria-hidden="true">
              <svg className="final__art" viewBox={`0 0 ${W} ${H}`}>
                {paths.map((d, i) => (
                  <g key={i}>
                    <path d={d} className="final__line" />
                    <path d={d} className="final__line-flow" style={{ animationDelay: `${(i % 8) * -0.7}s` }} />
                  </g>
                ))}
                <circle cx={CX} cy={CY} r="62" className="final__ring" />
                <circle cx={CX} cy={CY} r="104" className="final__ring final__ring--2" />
              </svg>
              <span className="final__mark">
                <FlowNetMark size={40} tone="light" />
              </span>
            </div>
            <h2 id="final-title" className="section-heading final__title">
              Put your liquidity to better use.
            </h2>
            <p className="final__lede">Explore how FlowNet can simplify settlement across your business network.</p>
            <div className="final__ctas">
              <Button href={links.simulator} variant="mint" size="lg" icon="arrow">
                Try the Simulator
              </Button>
              <Button href={links.app} variant="dark-outline" size="lg" icon="arrow" title={appTitle}>
                Open Testnet App
              </Button>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  )
}

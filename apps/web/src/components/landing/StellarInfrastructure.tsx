import { useRef } from 'react'
import { FileCheck2, KeyRound, Layers, Network, Receipt, ShieldCheck, Vault, Wallet, type LucideIcon } from 'lucide-react'
import { SectionHeading } from '../ui/SectionHeading'
import { Reveal } from '../ui/Reveal'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { deployment, links, stellarPoints } from '../../data/landingContent'
import { useInViewport } from '../../hooks/useInViewport'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'

const layers: { title: string; sub: string; icon: LucideIcon }[] = [
  { title: 'Business wallets', sub: 'Each company signs with its own Stellar account', icon: Wallet },
  { title: 'Settlement vault', sub: 'Available and locked balances per owner', icon: Vault },
  { title: 'Soroban smart contract', sub: 'Invoices · vault · plans · settlement', icon: Layers },
  { title: 'Stellar network', sub: 'Testnet · test asset via the Stellar Asset Contract', icon: Network },
  { title: 'Settlement receipt', sub: 'Bounded receipt, events and checksums', icon: Receipt },
]

const pointIcons: LucideIcon[] = [Layers, KeyRound, FileCheck2, ShieldCheck]

const ROW = 84
const TOP = 34

export function StellarInfrastructure() {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInViewport(ref)
  const reduced = usePrefersReducedMotion()
  const h = TOP * 2 + ROW * (layers.length - 1)
  const spine = `M28 ${TOP} V${TOP + ROW * (layers.length - 1)}`

  return (
    <section className="section stellar" id="developers" aria-labelledby="stellar-title">
      <div className="stellar__grid-bg" aria-hidden="true" />
      <div className="container stellar__grid">
        <div className="stellar__copy">
          <SectionHeading
            id="stellar-title"
            eyebrow="Built on Stellar"
            tone="dark"
            title="Settlement you can independently verify."
            description="One Soroban contract holds the vault, the plans and the receipts. The web app only prepares proposals; every write is signed in the participant’s own wallet."
          />
          <ul className="stellar__points">
            {stellarPoints.map((p, i) => {
              const Icon = pointIcons[i]
              return (
                <Reveal as="li" key={p.title} className="stellar-point" delay={i * 0.06}>
                  <span className="stellar-point__icon">
                    <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="stellar-point__title">{p.title}</h3>
                    <p className="stellar-point__body">{p.body}</p>
                  </div>
                </Reveal>
              )
            })}
          </ul>
          <div className="stellar__ctas">
            {links.evidence ? (
              <Button href={links.evidence} variant="mint" icon="arrow">
                View Evidence
              </Button>
            ) : (
              <button type="button" className="btn btn--mint btn--md" disabled aria-describedby="evidence-status">
                <span>View Evidence</span>
              </button>
            )}
            <Button href={links.verify} variant="dark-outline" icon="arrow">
              Verify a settlement
            </Button>
            <Button href={links.stellarDocs} variant="dark-outline" icon="external">
              Explore Stellar Documentation
            </Button>
          </div>
          <p id="evidence-status" className="stellar__status">
            <Badge tone="outline-dark" dot>
              {deployment.stage}
            </Badge>
            <span>{deployment.statusLabel}.</span>
          </p>
        </div>

        <Reveal className="arch" delay={0.1}>
          <div ref={ref} className="arch__panel" data-paused={!inView}>
            <div className="arch__head">
              <span className="mono">Settlement path</span>
              <span className="arch__net mono">{deployment.network}</span>
            </div>
            <div className="arch__body">
              <svg className="arch__svg" viewBox={`0 0 56 ${h}`} preserveAspectRatio="xMidYMin meet" aria-hidden="true" style={{ height: h }}>
                <path d={spine} className="arch__spine" />
                <path d={spine} className="arch__spine-flow" />
                {layers.map((_, i) => (
                  <circle key={i} cx="28" cy={TOP + i * ROW} r="5" className="arch__joint" />
                ))}
                {!reduced && inView && (
                  <circle r="4" className="arch__packet">
                    <animateMotion dur="4.8s" repeatCount="indefinite" path={spine} keyTimes="0;1" calcMode="linear" />
                  </circle>
                )}
              </svg>
              <ol className="arch__layers" style={{ ['--row' as string]: `${ROW}px`, ['--top' as string]: `${TOP}px` }}>
                {layers.map((l, i) => {
                  const Icon = l.icon
                  return (
                    <li key={l.title} className={`arch-layer${i === 2 ? ' is-core' : ''}`}>
                      <span className="arch-layer__icon">
                        <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
                      </span>
                      <span className="arch-layer__text">
                        <span className="arch-layer__title">{l.title}</span>
                        <span className="arch-layer__sub">{l.sub}</span>
                      </span>
                    </li>
                  )
                })}
              </ol>
            </div>
            <p className="arch__foot">Architecture as specified. {deployment.contractDeployed ? 'Contract live on Testnet.' : 'Contract not yet deployed.'}</p>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

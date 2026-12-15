import { motion } from 'motion/react'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { HeroSettlementGraph } from './HeroSettlementGraph'
import { deployment, links } from '../../data/landingContent'

const enter = (i: number) => ({
  initial: { opacity: 0, y: 24 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.7, ease: [0.22, 1, 0.36, 1] as const, delay: 0.05 + i * 0.08 },
})

export function Hero() {
  return (
    <section className="hero" id="top" aria-labelledby="hero-title">
      <div className="hero__backdrop" aria-hidden="true" />
      <div className="container hero__grid">
        <div className="hero__copy">
          <motion.div {...enter(0)}>
            <Badge tone="brand" dot>
              {deployment.contractDeployed ? 'Built on Stellar' : 'Designed for Stellar'}
            </Badge>
          </motion.div>
          <motion.h1 id="hero-title" className="display-hero hero__title" {...enter(1)}>
            Settle more.
            <br />
            <span className="hero__title-accent">With less liquidity.</span>
          </motion.h1>
          <motion.p className="lede hero__lede" {...enter(2)}>
            FlowNet helps businesses clear outstanding invoices with less money moving between accounts, even when some participants
            cannot fully fund their obligations.
          </motion.p>
          <motion.div className="hero__ctas" {...enter(3)}>
            <Button href={links.simulator} size="lg" icon="arrow">
              Try the Simulator
            </Button>
            <Button href={links.howItWorks} size="lg" variant="secondary">
              Explore FlowNet
            </Button>
          </motion.div>
          <motion.p className="hero__micro caption" {...enter(4)}>
            Explore a settlement scenario. No wallet required.
          </motion.p>
        </div>

        <motion.div
          className="hero__art"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1], delay: 0.18 }}
        >
          <HeroSettlementGraph />
        </motion.div>
      </div>
    </section>
  )
}

import { ProblemSection } from './ProblemSection'
import { HowItWorks } from './HowItWorks'
import { LiquiditySimulator } from './LiquiditySimulator'
import { FeatureBento } from './FeatureBento'
import { BenchmarkSection } from './BenchmarkSection'
import { StellarInfrastructure } from './StellarInfrastructure'
import { FAQ } from './FAQ'
import { FinalCTA } from './FinalCTA'

/** Everything after the hero, split into its own chunk so the first paint ships less JS. */
export default function BelowFold() {
  return (
    <>
      <ProblemSection />
      <HowItWorks />
      <LiquiditySimulator />
      <FeatureBento />
      <BenchmarkSection />
      <StellarInfrastructure />
      <FAQ />
      <FinalCTA />
    </>
  )
}

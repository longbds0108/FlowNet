import { AnimatePresence, motion } from 'motion/react'
import { SectionHeading } from '../ui/SectionHeading'
import { StepArtwork } from './StepArtwork'
import { steps } from '../../data/landingContent'
import { useActiveIndex } from '../../hooks/useActiveIndex'

export function HowItWorks() {
  const { active, register } = useActiveIndex(steps.length)
  const progress = (active + 1) / steps.length

  return (
    <section className="section how" id="how-it-works" aria-labelledby="how-title">
      <div className="container">
        <SectionHeading
          id="how-title"
          eyebrow="How it works"
          title={
            <>
              From outstanding invoices
              <br className="br-desktop" /> to a shared settlement.
            </>
          }
          description="Six steps, each one visible to every participant. Nothing settles until everyone has approved the same plan."
        />

        <div className="how__grid">
          <div className="how__sticky" aria-hidden="true">
            <div className="how__visual">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={active}
                  initial={{ opacity: 0, y: 14, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -10, scale: 0.985 }}
                  transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                >
                  <StepArtwork step={active} />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          <div className="how__steps-wrap" style={{ ['--how-progress' as string]: progress }}>
            <span className="how__rail" aria-hidden="true">
              <span className="how__rail-fill" />
            </span>
            <ol className="how__steps">
              {steps.map((s, i) => (
                <li key={s.n} ref={register(i)} className={`how-step${active === i ? ' is-active' : ''}${i < active ? ' is-done' : ''}`}>
                  <span className="how-step__num mono" aria-hidden="true">
                    {s.n}
                  </span>
                  <div className="how-step__content">
                    <div className="how-step__mobile-art" aria-hidden="true">
                      <StepArtwork step={i} />
                    </div>
                    <h3 className="how-step__title">
                      <span className="sr-only">Step {i + 1}: </span>
                      {s.title}
                    </h3>
                    <p className="how-step__body">{s.body}</p>
                    <p className="how-step__detail">{s.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  )
}

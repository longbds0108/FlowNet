import { useId, useState } from 'react'
import { Plus } from 'lucide-react'
import { Reveal } from '../ui/Reveal'
import { faqs } from '../../data/landingContent'

export function FAQ() {
  const [open, setOpen] = useState<number | null>(0)
  const base = useId()

  return (
    <section className="section faq" id="faq" aria-labelledby="faq-title">
      <div className="container faq__grid">
        <Reveal className="faq__intro">
          <p className="eyebrow">FAQ</p>
          <h2 id="faq-title" className="section-heading">
            Frequently asked questions.
          </h2>
          <p className="lede">
            Straight answers about how FlowNet works, what it does not do yet, and what is visible on a public network.
          </p>
        </Reveal>

        <div className="faq__list">
          {faqs.map((f, i) => {
            const isOpen = open === i
            const btnId = `${base}-q-${i}`
            const panelId = `${base}-a-${i}`
            return (
              <div key={f.q} className={`faq-item${isOpen ? ' is-open' : ''}`}>
                <h3 className="faq-item__h">
                  <button
                    id={btnId}
                    type="button"
                    className="faq-item__btn"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpen(isOpen ? null : i)}
                  >
                    <span className="faq-item__n mono">{String(i + 1).padStart(2, '0')}</span>
                    <span className="faq-item__q">{f.q}</span>
                    <span className="faq-item__icon" aria-hidden="true">
                      <Plus size={18} strokeWidth={1.8} />
                    </span>
                  </button>
                </h3>
                <div id={panelId} role="region" aria-labelledby={btnId} className="faq-item__panel" inert={!isOpen}>
                  <div className="faq-item__inner">
                    <p>{f.a}</p>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

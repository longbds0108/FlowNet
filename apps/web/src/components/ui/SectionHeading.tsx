import type { ReactNode } from 'react'
import { Reveal } from './Reveal'

export function SectionHeading({
  id,
  eyebrow,
  title,
  description,
  align = 'left',
  tone = 'light',
  className,
}: {
  id: string
  eyebrow?: string
  title: ReactNode
  description?: ReactNode
  align?: 'left' | 'center'
  tone?: 'light' | 'dark'
  className?: string
}) {
  return (
    <Reveal className={['section-head', `section-head--${align}`, `section-head--${tone}`, className].filter(Boolean).join(' ')}>
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h2 id={id} className="section-heading">
        {title}
      </h2>
      {description && <p className="lede">{description}</p>}
    </Reveal>
  )
}

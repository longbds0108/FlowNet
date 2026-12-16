import type { ReactNode } from 'react'

/** A labelled financial figure. Numbers use tabular figures so columns align. */
export function FinancialCard({
  label,
  value,
  unit = 'FUSD',
  tone = 'default',
  hint,
}: {
  label: string
  value: ReactNode
  unit?: string
  tone?: 'default' | 'brand' | 'muted' | 'warning'
  hint?: ReactNode
}) {
  return (
    <div className={`fin-card fin-card--${tone}`}>
      <dt className="fin-card__label">{label}</dt>
      <dd className="fin-card__value">
        <span className="financial-number">{value}</span>
        {unit && <span className="fin-card__unit">{unit}</span>}
      </dd>
      {hint && <dd className="fin-card__hint">{hint}</dd>}
    </div>
  )
}

import { useId } from 'react'

/**
 * FlowNet mark: three businesses on a closed ring of obligations. The arcs are
 * offset so the ring reads as circulating flow; the centre dot is the engine
 * where the cycle resolves.
 */
export function FlowNetMark({
  size = 32,
  tone = 'brand',
  className,
  title,
}: {
  size?: number
  tone?: 'brand' | 'light' | 'mono'
  className?: string
  title?: string
}) {
  const id = useId()
  const stroke = tone === 'light' ? 'var(--accent-mint)' : tone === 'mono' ? 'currentColor' : `url(#${id}-g)`
  const node = tone === 'light' ? 'var(--dark-text)' : tone === 'mono' ? 'currentColor' : 'var(--text-primary)'
  const core = tone === 'light' ? 'var(--accent)' : tone === 'mono' ? 'currentColor' : 'var(--primary)'
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <defs>
        <linearGradient id={`${id}-g`} x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop style={{ stopColor: 'var(--accent)' }} />
          <stop offset="1" style={{ stopColor: 'var(--primary)' }} />
        </linearGradient>
      </defs>
      {/* Ring of three arcs, each leaving one node and arriving at the next. */}
      <path d="M19.6 6.7 A10.4 10.4 0 0 1 25.9 19.3" style={{ stroke }} strokeWidth="2.6" strokeLinecap="round" />
      <path d="M22.6 24.9 A10.4 10.4 0 0 1 9.4 24.9" style={{ stroke }} strokeWidth="2.6" strokeLinecap="round" />
      <path d="M6.1 19.3 A10.4 10.4 0 0 1 12.4 6.7" style={{ stroke }} strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="16" cy="5.6" r="2.7" style={{ fill: node }} />
      <circle cx="25" cy="21.2" r="2.7" style={{ fill: node }} />
      <circle cx="7" cy="21.2" r="2.7" style={{ fill: node }} />
      <circle cx="16" cy="16.4" r="2.2" style={{ fill: core }} />
    </svg>
  )
}

export function FlowNetLogo({ tone = 'brand' }: { tone?: 'brand' | 'light' }) {
  return (
    <span className={`logo logo--${tone}`}>
      <FlowNetMark size={30} tone={tone} />
      <span className="logo__word">FlowNet</span>
    </span>
  )
}

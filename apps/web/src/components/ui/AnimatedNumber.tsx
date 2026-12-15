import { useEffect, useRef, useState } from 'react'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { fmt } from '../../lib/format'

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3

/**
 * Interpolates between values with an ease-out curve that never overshoots and
 * always lands on the exact target. Screen readers get the final value only.
 */
export function AnimatedNumber({
  value,
  duration = 520,
  format = fmt,
  suffix,
  className,
}: {
  value: number
  duration?: number
  format?: (n: number) => string
  suffix?: string
  className?: string
}) {
  const reduced = usePrefersReducedMotion()
  const [display, setDisplay] = useState(value)
  const from = useRef(value)
  const frame = useRef(0)

  useEffect(() => {
    if (reduced || from.current === value) {
      from.current = value
      frame.current = requestAnimationFrame(() => setDisplay(value))
      return () => cancelAnimationFrame(frame.current)
    }
    const start = performance.now()
    const a = from.current
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const v = t >= 1 ? value : a + (value - a) * easeOutCubic(t)
      from.current = v
      setDisplay(v)
      if (t < 1) frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame.current)
  }, [value, duration, reduced])

  return (
    <span className={['financial-number', className].filter(Boolean).join(' ')}>
      <span aria-hidden="true">
        {format(display)}
        {suffix}
      </span>
      <span className="sr-only">
        {format(value)}
        {suffix}
      </span>
    </span>
  )
}

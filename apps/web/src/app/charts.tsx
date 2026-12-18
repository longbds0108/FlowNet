/**
 * Small chart pieces for the app. They draw only the numbers they are given:
 * no sampling, no smoothing of values, no invented points. Smoothing applies
 * to the line between real points only, and the tooltip shows the exact value.
 */
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { motion } from 'motion/react'

const EASE = [0.22, 1, 0.36, 1] as const

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/** An integer that counts up to its value. Screen readers get the final value only. */
export function CountUp({ value, duration = 700 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(0)
  const from = useRef(0)
  const still = reducedMotion()
  useEffect(() => {
    if (still) return
    const start = performance.now()
    const a = from.current
    let raf = 0
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / duration)
      setShown(Math.round(a + (value - a) * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(tick)
      else from.current = value
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, duration, still])
  return (
    <>
      <span aria-hidden="true">{(still ? value : shown).toLocaleString()}</span>
      <span className="sr-only">{value.toLocaleString()}</span>
    </>
  )
}

export interface Bar {
  label: string
  value: number
  display: ReactNode
  tone?: 'ink' | 'ok' | 'warn' | 'error' | 'muted'
}

/** Horizontal bars that share one scale. Each row reads label, bar, value. */
export function Bars({ rows, label }: { rows: Bar[]; label: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="ds-bars" aria-label={label}>
      {rows.map((r) => (
        <li key={r.label} className="ds-bar">
          <span>{r.label}</span>
          <span className="ds-bar__track" aria-hidden="true">
            <span className={`ds-bar__fill ds-bar__fill--${r.tone ?? 'ink'}`} style={{ display: 'block', width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="ds-bar__value">{r.display}</span>
        </li>
      ))}
    </ul>
  )
}

export interface Series {
  id: string
  label: string
  values: number[]
  /** The series to draw strongest; the others are drawn in greys and dashes. */
  strong?: boolean
}

/** Monotone cubic path through real points: the curve never overshoots a value. */
function smoothPath(pts: [number, number][]): string {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : ''
  const n = pts.length
  const dx: number[] = []
  const m: number[] = []
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0])
    m.push((pts[i + 1][1] - pts[i][1]) / dx[i])
  }
  const t: number[] = [m[0]]
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2)
  t.push(m[n - 2])
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0
      t[i + 1] = 0
      continue
    }
    const a = t[i] / m[i]
    const b = t[i + 1] / m[i]
    const h = a * a + b * b
    if (h > 9) {
      const s = 3 / Math.sqrt(h)
      t[i] = s * a * m[i]
      t[i + 1] = s * b * m[i]
    }
  }
  let d = `M${pts[0][0]},${pts[0][1]}`
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3
    d += ` C${pts[i][0] + h},${pts[i][1] + t[i] * h} ${pts[i + 1][0] - h},${pts[i + 1][1] - t[i + 1] * h} ${pts[i + 1][0]},${pts[i + 1][1]}`
  }
  return d
}

function niceMax(v: number) {
  if (v <= 0) return 1
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const f = v / p
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p
}

/** Width of an element in CSS pixels, so chart text stays at its real size. */
function useWidth(ref: RefObject<HTMLElement | null>, fallback: number) {
  const [w, setW] = useState(fallback)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return w
}

const DASH = ['', '6 4', '2 4', '10 4 2 4']
const SHADE = ['var(--ds-icon)', 'var(--ds-text-2)', 'var(--ds-border-strong)']

/** Stroke and dash per series: the strong series in full ink, the others in greys and dashes. */
function styleSeries(series: Series[]) {
  const weak = series.map((s) => !s.strong)
  return series.map((s, i) => {
    if (s.strong) return { stroke: 'var(--ds-text)', dash: '' }
    const n = weak.slice(0, i).filter(Boolean).length
    return { stroke: SHADE[n % SHADE.length], dash: DASH[(n % (DASH.length - 1)) + 1] }
  })
}

/**
 * Line chart with a subtle grid, a crosshair and a tooltip. Values animate
 * when the series change (for example when a segmented control switches the metric).
 */
export function LineChart({
  xLabels,
  series,
  format,
  title,
  height = 280,
}: {
  xLabels: string[]
  series: Series[]
  format: (v: number) => string
  title: string
  height?: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const W = useWidth(box, 720)
  const H = height
  const pad = { l: 52, r: 12, t: 12, b: 30 }
  const [hover, setHover] = useState<number | null>(null)
  const id = useId()
  const max = useMemo(() => niceMax(Math.max(0, ...series.flatMap((s) => s.values))), [series])
  const x = (i: number) => pad.l + (xLabels.length < 2 ? 0 : (i * (W - pad.l - pad.r)) / (xLabels.length - 1))
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => k * max)
  // On narrow screens, label every second or third point so the case names never collide.
  const spacing = xLabels.length < 2 ? W : (W - pad.l - pad.r) / (xLabels.length - 1)
  const labelStep = Math.max(1, Math.ceil(64 / spacing))
  const looks = styleSeries(series)

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    let best = 0
    for (let i = 1; i < xLabels.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i
    setHover(best)
  }

  const tipLeft = hover === null ? 0 : (x(hover) / W) * 100

  return (
    <figure className="chart">
      <div className="chart__plot" ref={box}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${id}-t`} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          <title id={`${id}-t`}>{title}</title>
          <g className="chart__grid">
            {ticks.map((v) => (
              <line key={v} x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} />
            ))}
          </g>
          <g className="chart__axis">
            {ticks.map((v) => (
              <text key={v} x={pad.l - 10} y={y(v) + 4} textAnchor="end">
                {format(v)}
              </text>
            ))}
            {xLabels.map((l, i) => (
              <text
                key={l}
                x={x(i)}
                visibility={i % labelStep === 0 || i === xLabels.length - 1 ? undefined : 'hidden'}
                y={H - 8}
                textAnchor={i === 0 ? 'start' : i === xLabels.length - 1 ? 'end' : 'middle'}
              >
                {l}
              </text>
            ))}
          </g>
          {hover !== null && <line className="chart__crosshair" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} />}
          {series.map((s, si) => {
            const d = smoothPath(s.values.map((v, i) => [x(i), y(v)]))
            const { stroke, dash } = looks[si]
            return (
              <g key={s.id}>
                <motion.path
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={s.strong ? 2.5 : 1.75}
                  strokeDasharray={dash}
                  strokeLinecap="round"
                  initial={{ pathLength: 0, opacity: 0 }}
                  animate={{ d, pathLength: 1, opacity: 1 }}
                  transition={{ duration: 0.6, ease: EASE, delay: si * 0.05 }}
                />
                {hover !== null && (
                  <circle cx={x(hover)} cy={y(s.values[hover])} r={s.strong ? 4.5 : 3.5} fill="var(--ds-card)" stroke={stroke} strokeWidth="2" />
                )}
              </g>
            )
          })}
          <rect x={pad.l} y={pad.t} width={W - pad.l - pad.r} height={H - pad.t - pad.b} fill="transparent" />
        </svg>
        {hover !== null && (
          <div className="chart__tip" style={{ left: `clamp(0px, calc(${tipLeft}% - 90px), calc(100% - 200px))`, top: 0 }} aria-hidden="true">
            <p className="chart__tip-title">{xLabels[hover]}</p>
            {series.map((s) => (
              <div key={s.id} className="chart__tip-row">
                <span className={s.strong ? '' : 'muted'}>{s.label}</span>
                <strong>{format(s.values[hover])}</strong>
              </div>
            ))}
          </div>
        )}
      </div>
      <figcaption className="chart__legend">
        {series.map((s, si) => (
          <span key={s.id}>
            <svg width="22" height="6" aria-hidden="true">
              <line
                x1="1"
                x2="21"
                y1="3"
                y2="3"
                stroke={looks[si].stroke}
                strokeWidth={s.strong ? 2.5 : 1.75}
                strokeDasharray={looks[si].dash || undefined}
                strokeLinecap="round"
              />
            </svg>
            {s.label}
          </span>
        ))}
      </figcaption>
    </figure>
  )
}

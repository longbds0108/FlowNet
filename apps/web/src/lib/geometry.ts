import type { CompanyId } from '../data/settlementExample'

/** Shared coordinate system for the obligation graphs (hero and simulator). */
export const VIEW_W = 600
export const VIEW_H = 440

export type Pt = readonly [number, number]
export type Cubic = readonly [Pt, Pt, Pt, Pt]

/** An asymmetric triangle, so the ring reads as a network rather than a logo. */
export const nodePos: Record<CompanyId, Pt> = {
  A: [122, 104],
  B: [480, 160],
  C: [262, 359],
}

export const enginePos: Pt = [292, 211]

/** Debtor → creditor curves that bulge outward and together form a ring. */
export const edgeCurves: Record<'I1' | 'I2' | 'I3', Cubic> = {
  I1: [nodePos.A, [212, 23], [402, 44], nodePos.B],
  I2: [nodePos.B, [550, 260], [432, 370], nodePos.C],
  I3: [nodePos.C, [110, 356], [44, 222], nodePos.A],
}

export function cubicAt([p0, p1, p2, p3]: Cubic, t: number): Pt {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]
}

/** Direction of travel in degrees at t, for orienting arrowheads. */
export function cubicAngle([p0, p1, p2, p3]: Cubic, t: number): number {
  const u = 1 - t
  const dx = 3 * u * u * (p1[0] - p0[0]) + 6 * u * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0])
  const dy = 3 * u * u * (p1[1] - p0[1]) + 6 * u * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1])
  return (Math.atan2(dy, dx) * 180) / Math.PI
}

export const cubicPath = ([p0, p1, p2, p3]: Cubic) =>
  `M${p0[0]} ${p0[1]} C${p1[0]} ${p1[1]}, ${p2[0]} ${p2[1]}, ${p3[0]} ${p3[1]}`

/** Percent position for HTML overlays placed on top of the SVG. */
export const pct = ([x, y]: Pt) => ({ left: `${(x / VIEW_W) * 100}%`, top: `${(y / VIEW_H) * 100}%` })

/**
 * Money is always an integer number of 10^-7 units (spec §3). It travels as a
 * decimal string in JSON and becomes a bigint at the boundary. Never a float.
 */
export const DECIMALS = 7
export const UNIT = 10_000_000n
/** i128 bounds, as used by the SAC. */
export const I128_MAX = (1n << 127n) - 1n

const AMOUNT_RE = /^(\d+)(?:\.(\d{1,7}))?$/

export class AmountError extends Error {
  readonly field: string
  constructor(field: string, message: string) {
    super(message)
    this.name = 'AmountError'
    this.field = field
  }
}

/**
 * Parse a human amount such as "10.0000000" into integer units.
 * Rejects negatives, exponents, thousands separators and more than 7 decimals.
 */
export function parseAmount(input: string, field = 'amount'): bigint {
  const s = input.trim()
  const m = AMOUNT_RE.exec(s)
  if (!m) {
    if (/[eE]/.test(s)) throw new AmountError(field, `${field}: exponent notation is not allowed`)
    if (s.startsWith('-')) throw new AmountError(field, `${field}: negative amounts are not allowed`)
    if (/[,_ ]/.test(s)) throw new AmountError(field, `${field}: thousands separators are not allowed`)
    if (/\.\d{8,}$/.test(s)) throw new AmountError(field, `${field}: at most 7 decimal places`)
    throw new AmountError(field, `${field}: "${input}" is not a decimal amount`)
  }
  const whole = BigInt(m[1])
  const frac = BigInt((m[2] ?? '').padEnd(DECIMALS, '0'))
  const units = whole * UNIT + frac
  if (units > I128_MAX) throw new AmountError(field, `${field}: out of range`)
  return units
}

/** Integer units -> fixed 7-decimal string, e.g. 10000000n -> "1.0000000". */
export function formatAmount(units: bigint): string {
  const neg = units < 0n
  const abs = neg ? -units : units
  const whole = abs / UNIT
  const frac = (abs % UNIT).toString().padStart(DECIMALS, '0')
  return `${neg ? '-' : ''}${whole}.${frac}`
}

/** Display form with locale grouping and trailing zeros trimmed (keep ≥ 0 decimals). */
export function formatAmountShort(units: bigint, locale = 'en-US'): string {
  const full = formatAmount(units)
  const [w, f] = full.replace('-', '').split('.')
  const grouped = BigInt(w).toLocaleString(locale)
  const trimmed = f.replace(/0+$/, '')
  return `${units < 0n ? '-' : ''}${grouped}${trimmed ? '.' + trimmed : ''}`
}

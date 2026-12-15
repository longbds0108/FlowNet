const usd = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

/** 23000 → "23,000" */
export const fmt = (n: number) => usd.format(Math.round(n))

/** 23000 → "23,000 USDC" */
export const fmtUsdc = (n: number) => `${fmt(n)} USDC`

/** 92 → "92%" — percentages here are always shares of face value cleared. */
export const fmtPct = (n: number) => `${Math.round(n)}%`

/** Signed net position: positive means the party pays, negative means it receives. */
export function describeNet(net: number) {
  if (net > 0) return { verb: 'Pays', amount: net, tone: 'pay' as const }
  if (net < 0) return { verb: 'Receives', amount: -net, tone: 'receive' as const }
  return { verb: 'Net', amount: 0, tone: 'zero' as const }
}

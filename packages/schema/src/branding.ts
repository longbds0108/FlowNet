/**
 * Guard for the test-asset label. The Testnet asset is FUSD, a simulated test
 * asset. USDC may appear only in sentences that explain why FUSD is used, or in
 * the roadmap. Any other use in the built app is a labelling error.
 */

/** Sentences where "USDC" is allowed. Matched after curly apostrophes become straight ones. */
export const ALLOWED_USDC_PHRASES = [
  "Circle's Testnet USDC could not be obtained automatically",
  'Circle Testnet USDC could not be obtained automatically',
  'Circle Testnet USDC could not be obtained',
  'a real stablecoin such as USDC',
]

export interface StrayTerm {
  /** Zero-based character offset in the normalised text. */
  index: number
  context: string
}

/** Every occurrence of `term` that is not inside one of the allowed phrases. */
export function findStrayTerm(text: string, term: string, allowed: readonly string[] = []): StrayTerm[] {
  const norm = text.replace(/’/g, "'")
  const masked = allowed.reduce((acc, phrase) => acc.split(phrase).join('\u0000'.repeat(phrase.length)), norm)
  const out: StrayTerm[] = []
  let at = masked.indexOf(term)
  while (at !== -1) {
    out.push({ index: at, context: norm.slice(Math.max(0, at - 40), at + term.length + 40) })
    at = masked.indexOf(term, at + term.length)
  }
  return out
}

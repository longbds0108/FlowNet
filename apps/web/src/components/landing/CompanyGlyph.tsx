import type { CompanyId } from '../../data/settlementExample'

/** Small geometric identities for the three sample companies. Not real brands. */
export function CompanyGlyph({ id, size = 30, dark = false }: { id: CompanyId; size?: number; dark?: boolean }) {
  const fg = dark ? 'var(--accent-mint)' : 'var(--surface)'
  const bg = { A: 'var(--company-a)', B: 'var(--company-b)', C: 'var(--company-c)' }[id]
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" aria-hidden="true" className="company-glyph">
      <rect width="30" height="30" rx="8" style={{ fill: dark ? 'color-mix(in srgb, var(--accent-mint) 10%, transparent)' : bg }} />
      {dark && (
        <rect x="0.5" y="0.5" width="29" height="29" rx="7.5" fill="none" style={{ stroke: 'color-mix(in srgb, var(--accent-mint) 28%, transparent)' }} />
      )}
      {id === 'A' && (
        <g fill="none" style={{ stroke: fg }} strokeWidth="1.6">
          <rect x="8" y="8" width="9" height="9" rx="1.5" />
          <rect x="13" y="13" width="9" height="9" rx="1.5" style={{ fill: dark ? 'none' : fg }} fillOpacity="0.25" />
        </g>
      )}
      {id === 'B' && (
        <g fill="none" style={{ stroke: fg }} strokeWidth="1.6">
          <circle cx="15" cy="11.5" r="4" />
          <path d="M8.5 22 L15 15.5 L21.5 22 Z" strokeLinejoin="round" />
        </g>
      )}
      {id === 'C' && (
        <g style={{ stroke: fg }} strokeWidth="1.8" strokeLinecap="round">
          <path d="M9 20V15" />
          <path d="M15 20V9" />
          <path d="M21 20V12.5" />
        </g>
      )}
    </svg>
  )
}

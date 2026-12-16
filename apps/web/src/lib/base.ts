/**
 * Deployment base path. Vite sets BASE_URL from the VITE_BASE env var
 * (default "/"). GitHub Pages serves the site under /<repo>/, so every
 * internal path must be prefixed; Vercel serves from the root.
 */
const RAW = import.meta.env.BASE_URL ?? '/'

/** "" for the root, "/FlowNet" for a sub-path. Never ends with "/". */
export const BASE = RAW.replace(/\/+$/, '')

/** Prefix an app path such as "/overview" with the deployment base. */
export function withBase(path: string): string {
  if (!path.startsWith('/')) return path
  return `${BASE}${path}`
}

/** Remove the base from a browser pathname so routes compare against "/overview". */
export function stripBase(pathname: string): string {
  if (!BASE) return pathname
  if (pathname === BASE || pathname === `${BASE}/`) return '/'
  if (pathname.startsWith(`${BASE}/`)) return pathname.slice(BASE.length)
  return pathname
}

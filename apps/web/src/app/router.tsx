/** Minimal history router: no dependency, works with Vite's SPA fallback. */
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react'
import { stripBase, withBase } from '../lib/base'

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

if (typeof window !== 'undefined') window.addEventListener('popstate', emit)

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  const url = withBase(to)
  if (opts.replace) window.history.replaceState(null, '', url)
  else window.history.pushState(null, '', url)
  emit()
  if (!to.includes('#')) window.scrollTo(0, 0)
}

/** The app path without the deployment base, e.g. "/overview". */
export function usePath(): string {
  return useSyncExternalStore(
    subscribe,
    () => stripBase(window.location.pathname),
    () => '/',
  )
}

export function useSearch(): URLSearchParams {
  const s = useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => '',
  )
  return new URLSearchParams(s)
}

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }

export function Link({ to, onClick, ...rest }: LinkProps) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(to)
  }
  return <a href={withBase(to)} onClick={handle} {...rest} />
}

/** Match "/settlements/:hash" style patterns. */
export function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/').filter(Boolean)
  const s = path.split('/').filter(Boolean)
  if (p.length !== s.length) return null
  const out: Record<string, string> = {}
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) out[p[i].slice(1)] = decodeURIComponent(s[i])
    else if (p[i] !== s[i]) return null
  }
  return out
}

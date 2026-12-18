/**
 * Light / dark theme for the Testnet app only. The landing page never reads it.
 *
 * The choice is kept in localStorage. Until the user picks one, the app follows
 * the system setting. The theme is written to <html data-app-theme>, which the
 * app stylesheet scopes every colour token to; AppShell removes the attribute
 * when the app unmounts, so a client-side return to "/" keeps the landing look.
 */
import { useLayoutEffect, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

export type Theme = 'light' | 'dark'

const KEY = 'flownet-app-theme'
const listeners = new Set<() => void>()

function stored(): Theme | null {
  try {
    const v = window.localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

function system(): Theme {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

let current: Theme = typeof window === 'undefined' ? 'light' : (stored() ?? system())

function set(next: Theme, persist: boolean) {
  current = next
  if (persist) {
    try {
      window.localStorage.setItem(KEY, next)
    } catch {
      /* private mode: the choice lasts for this visit */
    }
  }
  document.documentElement.dataset.appTheme = next
  listeners.forEach((l) => l())
}

if (typeof window !== 'undefined') {
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (!stored()) set(system(), false)
  })
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => current,
    () => 'light',
  )
}

/** Puts the theme on <html> while the app is mounted, and takes it off again on unmount. */
export function useThemeAttribute() {
  useLayoutEffect(() => {
    const html = document.documentElement
    html.dataset.appTheme = current
    return () => {
      delete html.dataset.appTheme
    }
  }, [])
}

type ViewTransitionDoc = Document & {
  startViewTransition?: (cb: () => void) => { ready: Promise<void> }
}

/**
 * Switches the theme. Where the View Transition API exists, the new theme grows
 * as a circle from the point that was clicked (or the button's centre for a
 * keyboard press). Elsewhere, and with reduced motion, it switches at once.
 */
export function toggleTheme(origin?: { x: number; y: number }) {
  const next: Theme = current === 'dark' ? 'light' : 'dark'
  const doc = document as ViewTransitionDoc
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (!doc.startViewTransition || reduce) {
    set(next, true)
    return
  }
  const x = origin?.x ?? window.innerWidth - 40
  const y = origin?.y ?? 40
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
  const html = document.documentElement
  html.dataset.themeSwitch = ''
  const vt = doc.startViewTransition(() => flushSync(() => set(next, true)))
  vt.ready
    .then(() =>
      html
        .animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
          { duration: 600, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' },
        )
        .finished.finally(() => delete html.dataset.themeSwitch),
    )
    .catch(() => delete html.dataset.themeSwitch)
}

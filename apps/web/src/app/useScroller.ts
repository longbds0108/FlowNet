/**
 * A horizontal tab bar that scrolls on narrow screens: marks which edges hide
 * more tabs (the CSS fades those edges) and keeps the active tab centred.
 */
import { useEffect, useRef } from 'react'

const ACTIVE = '[aria-selected="true"], [aria-checked="true"], [aria-pressed="true"], .is-active'

export function useScroller<T extends HTMLElement>(active: unknown) {
  const ref = useRef<T>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const max = el.scrollWidth - el.clientWidth
      el.toggleAttribute('data-more-start', el.scrollLeft > 1)
      el.toggleAttribute('data-more-end', el.scrollLeft < max - 1)
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      ro.disconnect()
    }
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el || el.scrollWidth <= el.clientWidth) return
    const tab = el.querySelector<HTMLElement>(ACTIVE)
    if (!tab) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollTo({ left: tab.offsetLeft - (el.clientWidth - tab.offsetWidth) / 2, behavior: reduce ? 'auto' : 'smooth' })
  }, [active])

  return ref
}

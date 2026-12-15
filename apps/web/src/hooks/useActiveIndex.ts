import { useEffect, useRef, useState } from 'react'

/**
 * Tracks which of a list of elements currently crosses a horizontal band in the
 * middle of the viewport. Drives scroll-linked highlights without hijacking scroll.
 */
export function useActiveIndex(count: number, band = '-45% 0px -45% 0px') {
  const refs = useRef<(HTMLElement | null)[]>([])
  const [active, setActive] = useState(0)

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const idx = refs.current.indexOf(entry.target as HTMLElement)
          if (idx >= 0) setActive(idx)
        }
      },
      { rootMargin: band, threshold: 0 },
    )
    refs.current.slice(0, count).forEach((el) => el && io.observe(el))
    return () => io.disconnect()
  }, [count, band])

  const register = (i: number) => (el: HTMLElement | null) => {
    refs.current[i] = el
  }

  return { active, setActive, register }
}

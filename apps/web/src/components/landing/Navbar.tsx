import { useEffect, useId, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowUpRight, Menu, X } from 'lucide-react'
import { FlowNetLogo } from '../ui/Logo'
import { useScrolled } from '../../hooks/useScrolled'
import { links, navLinks } from '../../data/landingContent'

function GitHubGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.7 5.4-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  )
}

export function Navbar() {
  const scrolled = useScrolled(12)
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const toggleRef = useRef<HTMLButtonElement>(null)

  // Close on Escape and when the viewport grows past the mobile breakpoint.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        toggleRef.current?.focus()
      }
    }
    const mql = window.matchMedia('(min-width: 960px)')
    const onResize = () => mql.matches && setOpen(false)
    window.addEventListener('keydown', onKey)
    mql.addEventListener('change', onResize)
    return () => {
      window.removeEventListener('keydown', onKey)
      mql.removeEventListener('change', onResize)
    }
  }, [open])

  const appTitle = links.appIsLive ? undefined : 'The full app is in development. Opens the in-page simulator.'

  return (
    <header className={`nav${scrolled || open ? ' nav--scrolled' : ''}`}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <div className="nav__inner container">
        <a href="#top" className="nav__brand" aria-label="FlowNet home">
          <FlowNetLogo />
        </a>

        <nav className="nav__links" aria-label="Primary">
          <ul>
            {navLinks.map((l) => (
              <li key={l.href}>
                <a href={l.href} className="nav__link">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="nav__actions">
          {links.github && (
            <a href={links.github} className="nav__icon-link" target="_blank" rel="noopener noreferrer" aria-label="FlowNet on GitHub">
              <GitHubGlyph />
            </a>
          )}
          <a href={links.app} className="btn btn--primary btn--sm nav__cta" title={appTitle}>
            <span>Launch App</span>
            <ArrowUpRight className="btn__icon" size={17} strokeWidth={1.9} aria-hidden="true" />
          </a>
          <button
            ref={toggleRef}
            type="button"
            className="nav__toggle"
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={open ? 'Close menu' : 'Open menu'}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X size={22} strokeWidth={1.8} aria-hidden="true" /> : <Menu size={22} strokeWidth={1.8} aria-hidden="true" />}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            id={menuId}
            className="nav__sheet"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            <nav aria-label="Mobile">
              <ul className="nav__sheet-list">
                {navLinks.map((l) => (
                  <li key={l.href}>
                    <a href={l.href} onClick={() => setOpen(false)}>
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
              <div className="nav__sheet-actions">
                <a href={links.app} className="btn btn--primary btn--lg" onClick={() => setOpen(false)} title={appTitle}>
                  <span>Launch App</span>
                  <ArrowUpRight className="btn__icon" size={18} strokeWidth={1.9} aria-hidden="true" />
                </a>
                {links.github && (
                  <a href={links.github} className="btn btn--ghost btn--lg" target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
                    GitHub
                  </a>
                )}
                {!links.appIsLive && <p className="caption">The full app is in development. Launch App opens the simulator below.</p>}
              </div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  )
}

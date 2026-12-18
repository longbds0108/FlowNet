/**
 * Page search (⌘K or Ctrl K, or "/" outside a text field). It only moves between
 * pages and switches the theme: it reads no chain data and starts no transaction.
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { CornerDownLeft, Moon, Search, Sun } from 'lucide-react'

import { ALL_ITEMS, GROUPS, IS_MAC, PRIMARY } from './nav'
import { navigate } from './router'
import { toggleTheme, useTheme } from './theme'

interface Entry {
  id: string
  label: string
  hint: string
  group: string
  icon: typeof Search
  run: () => void
}

export function CommandMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <AnimatePresence>{open && <Palette key="cmd" onClose={onClose} />}</AnimatePresence>
}

function Palette({ onClose }: { onClose: () => void }) {
  const theme = useTheme()
  const [q, setQ] = useState('')
  const [index, setIndex] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const restore = useRef<HTMLElement | null>(null)

  const entries = useMemo<Entry[]>(() => {
    const groupOf = (to: string) => (PRIMARY.some((p) => p.to === to) ? 'Pages' : (GROUPS.find((g) => g.items.some((i) => i.to === to))?.label ?? 'Pages'))
    const pages = ALL_ITEMS.map((i) => ({ id: i.to, label: i.label, hint: i.hint, group: groupOf(i.to), icon: i.icon, run: () => navigate(i.to) }))
    const themeEntry: Entry = {
      id: 'theme',
      label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
      hint: 'Appearance',
      group: 'Settings',
      icon: theme === 'dark' ? Sun : Moon,
      run: () => toggleTheme(),
    }
    return [...pages, themeEntry]
  }, [theme])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return entries
    // Best match first: a label that starts with the query, then a word in the label, then the description.
    const score = (e: Entry) => {
      const l = e.label.toLowerCase()
      if (l.startsWith(s)) return 0
      if (l.split(/\s+/).some((w) => w.startsWith(s))) return 1
      if (l.includes(s)) return 2
      return `${e.hint} ${e.group}`.toLowerCase().includes(s) ? 3 : -1
    }
    return entries
      .map((e) => [score(e), e] as const)
      .filter(([k]) => k >= 0)
      .sort((a, b) => a[0] - b[0])
      .map(([, e]) => e)
  }, [entries, q])

  useEffect(() => {
    restore.current = document.activeElement as HTMLElement | null
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
      restore.current?.focus?.()
    }
  }, [])

  const choose = (e: Entry | undefined) => {
    if (!e) return
    onClose()
    // Let the dialog close first so focus does not jump back over the new page.
    window.setTimeout(e.run, 0)
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setIndex((i) => (shown.length ? (i + 1) % shown.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setIndex((i) => (shown.length ? (i - 1 + shown.length) % shown.length : 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      choose(shown[index])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'Tab') {
      // The field is the only stop in the dialog; options are chosen with the arrows.
      e.preventDefault()
    }
  }

  return (
    <motion.div
      className="cmd-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        className="cmd"
        role="dialog"
        aria-modal="true"
        aria-label="Search pages"
        initial={{ opacity: 0, scale: 0.97, y: -8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: -4 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        onAnimationStart={() => input.current?.focus()}
      >
        <div className="cmd__field">
          <Search size={18} aria-hidden="true" />
          <input
            ref={input}
            autoFocus
            className="cmd__input"
            placeholder="Search pages…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setIndex(0)
            }}
            onKeyDown={onKey}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={shown[index] ? `${listId}-${shown[index].id}` : undefined}
            aria-label="Search pages"
          />
          <kbd className="kbd">Esc</kbd>
        </div>
        <ul className="cmd__list" id={listId} role="listbox" aria-label="Pages">
          {shown.length === 0 && (
            <li className="cmd__empty" role="presentation">
              No page matches “{q}”.
            </li>
          )}
          {shown.map((e, i) => {
            const head = i === 0 || shown[i - 1].group !== e.group ? e.group : null
            const Icon = e.icon
            return (
              <li key={e.id} role="presentation">
                {head && (
                  <p className="cmd__group" aria-hidden="true">
                    {head}
                  </p>
                )}
                <div
                  id={`${listId}-${e.id}`}
                  role="option"
                  aria-selected={i === index}
                  className={`cmd__item ${i === index ? 'is-active' : ''}`}
                  onMouseMove={() => i !== index && setIndex(i)}
                  onClick={() => choose(e)}
                >
                  <span className="cmd__icon" aria-hidden="true">
                    <Icon size={16} />
                  </span>
                  <span className="cmd__text">
                    <span className="cmd__label">{e.label}</span>
                    <span className="cmd__hint">{e.hint}</span>
                  </span>
                  {i === index && <CornerDownLeft size={14} className="cmd__enter" aria-hidden="true" />}
                </div>
              </li>
            )
          })}
        </ul>
        <p className="cmd__foot" aria-hidden="true">
          <span>
            <kbd className="kbd">↑</kbd>
            <kbd className="kbd">↓</kbd> move
          </span>
          <span>
            <kbd className="kbd">↵</kbd> open
          </span>
          <span>
            <kbd className="kbd">{IS_MAC ? '⌘' : 'Ctrl'}</kbd>
            <kbd className="kbd">K</kbd> toggle
          </span>
        </p>
      </motion.div>
    </motion.div>
  )
}

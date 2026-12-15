import { lazy, Suspense, useEffect } from 'react'
import { MotionConfig } from 'motion/react'
import { Navbar } from './components/landing/Navbar'
import { Hero } from './components/landing/Hero'
import { Footer } from './components/landing/Footer'

const BelowFold = lazy(() => import('./components/landing/BelowFold'))

/** Re-applies a #hash target once lazily loaded sections exist. */
function useHashOnLoad() {
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if (!id) return
    let tries = 0
    const timer = window.setInterval(() => {
      const el = document.getElementById(id)
      if (el || ++tries > 40) {
        window.clearInterval(timer)
        el?.scrollIntoView()
      }
    }, 50)
    return () => window.clearInterval(timer)
  }, [])
}

export default function App() {
  useHashOnLoad()
  return (
    <MotionConfig reducedMotion="user">
      <Navbar />
      <main id="main" tabIndex={-1}>
        <Hero />
        <Suspense fallback={<div className="below-fold-placeholder" aria-hidden="true" />}>
          <BelowFold />
        </Suspense>
      </main>
      <Footer />
    </MotionConfig>
  )
}

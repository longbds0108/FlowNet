/**
 * Renders apps/web/public/og/flownet-og.svg to a 1200×630 PNG for og:image and
 * twitter:image. Run after editing the SVG: npm run og:render (uses the Playwright
 * Chromium that the e2e suite already needs).
 */
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const svg = fileURLToPath(new URL('../apps/web/public/og/flownet-og.svg', import.meta.url))
const out = fileURLToPath(new URL('../apps/web/public/og/flownet-og.png', import.meta.url))

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
  await page.goto(`file://${svg}`)
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width: 1200, height: 630 } })
  console.log(`wrote ${out}`)
} finally {
  await browser.close()
}

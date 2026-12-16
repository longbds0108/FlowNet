/**
 * Layout and accessibility checks for the first visit by a reviewer:
 * no page-level horizontal overflow at phone, tablet and desktop widths, and no
 * serious or critical axe violations. Set UX_SHOT_DIR to save screenshots
 * (used for docs/ux/before and docs/ux/after).
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { CANONICAL_PLAN_HASH, mockTestnet } from './support/rpc-mock'

const PAGES: [string, string][] = [
  ['landing', '/'],
  ['overview', '/overview'],
  ['invoices', '/invoices'],
  ['network', '/network'],
  ['vault', '/vault'],
  ['settlements', '/settlements'],
  ['settlement-detail', `/settlements/${CANONICAL_PLAN_HASH}`],
  ['planner', '/planner'],
  ['verify', '/verify'],
]

const WIDTHS = [375, 768, 1440]

test.setTimeout(120_000)
const SHOT_DIR = process.env.UX_SHOT_DIR
/** UX_LIVE=1 reads real Testnet (the screenshots reviewers see); otherwise the offline mock is used. */
const LIVE = process.env.UX_LIVE === '1'
const useChain = (page: Page) => (LIVE ? Promise.resolve() : mockTestnet(page).then(() => undefined))

for (const [name, path] of PAGES) {
  for (const width of WIDTHS) {
    test(`${name} at ${width}px: no horizontal overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await useChain(page)
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(LIVE ? 6000 : 400)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `page is ${overflow}px wider than the viewport`).toBeLessThanOrEqual(0)
      if (SHOT_DIR) {
        mkdirSync(SHOT_DIR, { recursive: true })
        await page.screenshot({ path: join(SHOT_DIR, `${name}-${width}.png`), fullPage: true })
      }
    })
  }

  test(`${name}: no serious or critical accessibility violations`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    // Measure final colours: reveal animations would otherwise be caught mid-fade.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await useChain(page)
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(LIVE ? 6000 : 400)
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    expect(bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s)`)).toEqual([])
  })
}

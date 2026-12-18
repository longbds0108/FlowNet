/**
 * First-open performance of /overview on the production build, with every RPC
 * answer delayed by 300 ms. Targets: numbers on screen in under 2 s, and at
 * most 10 RPC requests before they appear. The event archive is served, as on
 * the live site.
 *
 * The time is taken inside the page (performance.now(), counted from the start
 * of navigation) by a MutationObserver, so Playwright's polling interval does
 * not round it up.
 */
import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

// One at a time: a second browser running beside it would skew the timing.
test.describe.configure({ mode: 'serial' })

declare global {
  interface Window {
    __dataAt?: number
  }
}

test('/overview shows its numbers in under 2 s with at most 10 RPC requests (300 ms RPC latency)', async ({ page }) => {
  const methods: string[] = []
  const scripts = new Set<string>()
  page.on('request', (r) => r.resourceType() === 'script' && scripts.add(new URL(r.url()).pathname.split('/').pop()!))
  await mockTestnet(page, { archive: true, latencyMs: 300, onRequest: (m) => methods.push(m) })
  await page.addInitScript(() => {
    const seen = () => document.querySelector('.ds-bento[data-state="ready"]')
    new MutationObserver((_, obs) => {
      if (window.__dataAt === undefined && seen()) {
        window.__dataAt = performance.now()
        obs.disconnect()
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] })
  })
  await page.goto('/overview')
  await expect(page.locator('.ds-bento[data-state="ready"]')).toBeVisible({ timeout: 20_000 })
  const ms = Math.round((await page.evaluate(() => window.__dataAt)) ?? Infinity)
  const count = methods.length
  const byMethod = methods.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {})
  console.log(`perf /overview: data after ${ms} ms, ${count} RPC requests ${JSON.stringify(byMethod)}`)
  console.log(`perf /overview scripts: ${[...scripts].sort().join(' ')}`)
  test.info().annotations.push({ type: 'perf', description: `${ms} ms, ${count} RPC requests ${JSON.stringify(byMethod)}` })
  expect(ms).toBeLessThan(2000)
  expect(count).toBeLessThanOrEqual(10)
})

test('a second visit shows the copy saved on this device at once, labelled with its ledger, then syncs', async ({ page }) => {
  const opts = { archive: true, latencyMs: 0 }
  await mockTestnet(page, opts)
  await page.goto('/overview')
  await expect(page.locator('.ds-bento[data-state="ready"]')).toBeVisible()
  const outstanding = await page.locator('.ds-bento .stat').first().innerText()
  // Give IndexedDB a moment to commit the snapshot, then make RPC slow.
  await page.waitForTimeout(300)
  opts.latencyMs = 3_000
  await page.reload()
  const notice = page.getByText(/^Data at ledger [\d,]+, saved on this device/)
  await expect(notice).toBeVisible({ timeout: 1_500 })
  await expect(page.locator('.ds-bento[data-state="ready"]')).toBeVisible({ timeout: 1_500 })
  expect(await page.locator('.ds-bento .stat').first().innerText()).toBe(outstanding)
  await expect(notice).toBeHidden({ timeout: 10_000 })
})

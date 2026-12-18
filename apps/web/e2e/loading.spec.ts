/** First load on a slow RPC: a skeleton shaped like the page, never zeros or empty states, and a progress note after 3 s. */
import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

test('overview on a slow RPC: tiles skeleton, no numbers, then "Reading Testnet… (ledger X)", then the data', async ({ page }) => {
  await mockTestnet(page, { archive: true, latencyMs: 4_000 })
  await page.goto('/overview')
  const sk = page.locator('.sk--overview')
  await expect(sk).toBeVisible()
  await expect(sk.locator('.sk__tile')).toHaveCount(4)
  const main = page.locator('#app-main')
  await expect(main.getByText('Reading Testnet…')).toHaveCount(0)
  await expect(main).not.toContainText(/\b0 FUSD\b|Nothing here yet|No open plan/)
  await expect(main.locator('.sync-note').filter({ hasText: /^Reading Testnet… \(ledger [\d,]+\)$/ })).toBeVisible({ timeout: 4_500 })
  await expect(main).not.toContainText(/\b0 FUSD\b|Nothing here yet/)
  await expect(page.locator('.ds-bento[data-state="ready"]')).toBeVisible({ timeout: 15_000 })
  await expect(sk).toHaveCount(0)
})

test('lists and plan details have their own skeleton shapes', async ({ page }) => {
  await mockTestnet(page, { archive: true, latencyMs: 2_000 })
  await page.goto('/invoices')
  await expect(page.locator('.sk--list .sk__tabs')).toBeVisible()
  await expect(page.locator('.sk--list .sk__row')).toHaveCount(5)
  await page.goto('/settlements/ef66b6f99b772f35c3ed5bf2400954dd29dfbf66acb984746acd6fafd84d1c27')
  await expect(page.locator('.sk--detail .sk__kv').first()).toBeVisible()
})

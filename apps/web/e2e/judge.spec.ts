import { expect, test } from '@playwright/test'
import { CANONICAL_PLAN_HASH, CANONICAL_SETTLE_TX, mockTestnet } from './support/rpc-mock'

test('/judge shows the canonical hashes and the status file, with no wallet', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/judge')
  await expect(page.getByRole('heading', { name: 'For judges' })).toBeVisible()
  await expect(page.getByText(CANONICAL_PLAN_HASH)).toBeVisible()
  await expect(page.getByText(CANONICAL_SETTLE_TX)).toBeVisible()
  await expect(page.getByText('Partly done').first()).toBeVisible()
  await expect(page.getByText('TODO (human)').first()).toBeVisible()
})

test('"Verify now" runs the plan check against Testnet and reports PASS for the hash', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/judge')
  await page.getByRole('button', { name: 'Verify now: plan hash' }).click()
  const row = page.locator('tr', { hasText: 'plan.hash' })
  await expect(row).toContainText('PASS', { timeout: 20_000 })
})

test('"Verify now" on the settle transaction reports the RPC status', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/judge')
  await page.getByRole('button', { name: 'Verify now: settle transaction' }).click()
  await expect(page.locator('tr', { hasText: 'rpc.transaction' })).toContainText('PASS', { timeout: 20_000 })
})

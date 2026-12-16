import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

test('a transient RPC failure is retried and the page still shows live data', async ({ page }) => {
  const mock = await mockTestnet(page, { failFirst: 2 })
  await page.goto('/overview')
  await expect(page.getByRole('status')).toContainText(/Ledger \d+/, { timeout: 20_000 })
  expect(mock.rejected).toBe(2)
  await expect(page.getByRole('status')).not.toContainText('unreachable')
  await expect(page.getByRole('status')).not.toContainText('Reconnecting')
})

test('while RPC is down the page says so and shows dashes, never zeros', async ({ page }) => {
  await mockTestnet(page, { failAll: true })
  await page.goto('/overview')
  await expect(page.getByRole('status')).toContainText('Reconnecting…', { timeout: 20_000 })
  await expect(page.getByRole('status')).toContainText('Testnet RPC unreachable', { timeout: 40_000 })
  // Without a successful read, "Whole contract" shows dashes, not zeros.
  const whole = page.locator('dl.stats').first()
  await expect(whole).toContainText('Open invoices')
  await expect(whole).not.toContainText('0')
  await expect(whole).toContainText('—')
})

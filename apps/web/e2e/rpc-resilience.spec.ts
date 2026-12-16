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

test('while RPC is down the page says so, offers Retry, and shows no zeros', async ({ page }) => {
  await mockTestnet(page, { failAll: true })
  await page.goto('/overview')
  await expect(page.getByRole('status')).toContainText('Reconnecting…', { timeout: 20_000 })
  await expect(page.getByRole('status')).toContainText('Testnet RPC unreachable', { timeout: 40_000 })
  // Without a successful read the page shows the error with Retry, not stats or zeros.
  const alert = page.getByRole('alert').filter({ hasText: 'Testnet RPC did not answer' })
  await expect(alert).toBeVisible()
  await expect(alert.getByRole('button', { name: 'Retry' })).toBeVisible()
  await expect(page.locator('dl.stats')).toHaveCount(0)
  await expect(page.getByText('Open invoices')).toHaveCount(0)
  // An outage must not read as an empty contract either.
  await expect(page.getByText('Nothing here yet')).toHaveCount(0)
  await expect(page.getByText('No plan is waiting for approval.')).toHaveCount(0)
  await expect(page.getByText('No open plan.')).toHaveCount(0)
})

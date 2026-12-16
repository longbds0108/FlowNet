import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

// Synthetic export in the layout of the QuickBooks A/R aging preset (names and numbers are invented).
const QB_AR = [
  'Date,Transaction Type,Num,Name,Due Date,Open Balance',
  '2026-11-01,Invoice,SYN-QB-001,Synthetic Customer Beta,2026-12-01,1200.00',
  '2026-11-03,Invoice,SYN-QB-002,"Synthetic Customer, Gamma",2026-12-03,850.50',
  '2026-11-05,Invoice,SYN-QB-003,Synthetic Customer Delta,2026-12-05,0.00',
  '2026-11-09,Invoice,SYN-QB-005,Synthetic Customer Epsilon,31/12/2026,410.00',
  'Total for Synthetic Customers,,,,,2660.50',
].join('\n')

test('an accounting preset maps customer names to aliases, flags bad rows and sends nothing', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/invoices')
  await page.getByRole('button', { name: 'Import CSV' }).click()

  await page.getByLabel('File format').selectOption({ label: 'QuickBooks · A/R aging detail (unverified)' })
  await expect(page.getByText(/Column names are not yet checked against a real export/)).toBeVisible()

  await page.locator('input[type=file][aria-label="CSV file"]').setInputFiles({ name: 'qb-ar-aging.csv', mimeType: 'text/csv', buffer: Buffer.from(QB_AR) })

  // Beta and Gamma are accepted. Epsilon's date is not YYYY-MM-DD, so that row is an error. Zero and Total rows are skipped, not errors.
  await expect(page.locator('.stat', { hasText: 'Accepted' })).toContainText('2')
  await expect(page.locator('.stat', { hasText: 'Errors' })).toContainText('1')
  await expect(page.getByText(/must be a real date in YYYY-MM-DD/)).toBeVisible()
  await expect(page.getByText('Synthetic Customer Beta', { exact: true })).toBeVisible()
  await expect(page.getByText('Synthetic Customer, Gamma', { exact: true })).toBeVisible()
  await expect(page.getByText('(your wallet)', { exact: true })).toBeVisible()
  await expect(page.getByText(/sends nothing/i)).toBeVisible()
})

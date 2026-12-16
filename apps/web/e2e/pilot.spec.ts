import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

test('pilot page says no pilot has run and keeps the contact form disabled until an address is configured', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/pilot')
  await expect(page.getByText('No pilot has been run. There are 0 pilot partners and 0 interviews so far.')).toBeVisible()
  await expect(page.getByText('TODO (human): set VITE_PILOT_EMAIL at build time')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open an email draft' })).toHaveCount(0)
})

test('liquidity estimate runs on the uploaded CSV and separates cleared value from cash needed', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/pilot')
  const A = 'GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K'
  const B = 'GC4CETSOOATLQ4GB5T2IAGQTH3CWW3U2EEEDPNWCZOFOIAYWLEYUWYQW'
  const C = 'GBPT4MIYYWBOUGIJUFPN4OJZQ64RQNAYSO4ESUJHRI3R47HFNA3WKGAF'
  const csv = [
    'reference,debtor,creditor,amount,asset,due_at,partial_ok',
    `INV-1,${A},${B},10,FUSD,2027-01-31T00:00:00Z,true`,
    `INV-2,${B},${C},8,FUSD,2027-01-31T00:00:00Z,true`,
    `INV-3,${C},${A},7,FUSD,2027-01-31T00:00:00Z,true`,
  ].join('\n')
  await page.getByLabel('Invoices CSV for the estimate').setInputFiles({ name: 'mine.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(page.getByText(/mine\.csv: 3 accepted row\(s\), 0 row\(s\) with errors skipped/)).toBeVisible()
  await expect(page.locator('.stat', { hasText: 'Cleared (G)' })).toContainText('21')
  await expect(page.locator('.stat', { hasText: 'Cash not needed to move' })).toContainText('21')
  await expect(page.getByText('Estimate', { exact: true })).toBeVisible()
})

test('a non-numeric liquidity is refused on the pilot estimate', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/pilot')
  await page.getByLabel('Cash each wallet can put into the vault (FUSD)').fill('lots')
  await expect(page.getByText('Enter a number such as 0 or 2.5.')).toBeVisible()
})

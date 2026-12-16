import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

const A = 'GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K'
const B = 'GC4CETSOOATLQ4GB5T2IAGQTH3CWW3U2EEEDPNWCZOFOIAYWLEYUWYQW'
const C = 'GBPT4MIYYWBOUGIJUFPN4OJZQ64RQNAYSO4ESUJHRI3R47HFNA3WKGAF'

const HEADER = 'reference,debtor,creditor,amount,asset,due_at,partial_ok'

test('CSV preview accepts valid rows and rejects a self-debt row with its line number', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/invoices')
  await page.getByRole('button', { name: 'Import CSV' }).click()

  const csv = [
    HEADER,
    `INV-1,${A},${B},10,FUSD,2027-01-31T00:00:00Z,true`,
    `INV-2,${B},${C},8,FUSD,2027-01-31T00:00:00Z,true`,
    `INV-3,${C},${C},7,FUSD,2027-01-31T00:00:00Z,true`,
  ].join('\n')
  await page.locator('input[type=file][aria-label="CSV file"]').setInputFiles({ name: 'invoices.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })

  const accepted = page.locator('.stat', { hasText: 'Accepted' })
  await expect(accepted).toContainText('2')
  await expect(page.getByText(/line 4|row 3|debtor and creditor must be different/i).first()).toBeVisible()
  // Preview only: the page says nothing is sent until each row is signed.
  await expect(page.getByText(/sends nothing/i)).toBeVisible()
})

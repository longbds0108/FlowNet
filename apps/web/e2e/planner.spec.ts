import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

test('sample network: plans are listed in order and none can be proposed (synthetic data, not on chain)', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/planner')
  await expect(page.getByText(/Synthetic sample: 8 invented wallets/)).toBeVisible()
  await expect(page.locator('.stat', { hasText: 'Plans, in order' })).not.toContainText('0')
  const propose = page.getByRole('button', { name: 'Propose' })
  await expect(propose.first()).toBeDisabled()
  await expect(page.getByText('Only live Testnet invoices can be proposed. Sample and CSV plans are for planning only.')).toBeVisible()
})

test('changing liquidity recomputes the plans', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/planner')
  const before = await page.locator('.stat', { hasText: 'Vault cash needed (L)' }).innerText()
  await page.locator('#liquidity').fill('3')
  await expect(page.locator('.stat', { hasText: 'Vault cash needed (L)' })).not.toHaveText(before)
})

test('an invalid liquidity value is refused, not silently treated as zero', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/planner')
  await page.locator('#liquidity').fill('-1')
  await expect(page.getByText('Enter a number such as 0 or 2.5.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Plans in execution order' })).toHaveCount(0)
})

test('a CSV upload is planned in the browser and its errors are counted', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/planner')
  await page.getByRole('radio', { name: 'Upload a CSV' }).click()
  const A = 'GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K'
  const B = 'GC4CETSOOATLQ4GB5T2IAGQTH3CWW3U2EEEDPNWCZOFOIAYWLEYUWYQW'
  const C = 'GBPT4MIYYWBOUGIJUFPN4OJZQ64RQNAYSO4ESUJHRI3R47HFNA3WKGAF'
  const csv = [
    'reference,debtor,creditor,amount,asset,due_at,partial_ok',
    `INV-1,${A},${B},10,FUSD,2027-01-31T00:00:00Z,true`,
    `INV-2,${B},${C},8,FUSD,2027-01-31T00:00:00Z,true`,
    `INV-3,${C},${A},7,FUSD,2027-01-31T00:00:00Z,true`,
    `INV-4,${C},${C},7,FUSD,2027-01-31T00:00:00Z,true`,
  ].join('\n')
  await page.locator('input[type=file][aria-label="Planner CSV file"]').setInputFiles({ name: 'network.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(page.getByText(/Loaded network.csv: 3 accepted row\(s\), 1 row\(s\) with errors skipped/)).toBeVisible()
  // With no liquidity the 3-invoice ring clears 21 (netting only).
  await expect(page.locator('.stat', { hasText: 'Cleared (G)' })).toContainText('21')
  // The default applies to every wallet. 1 FUSD each clears 23 (only A's 1 is needed),
  // and 3 FUSD each clears all 25 with 3 of vault cash. Values checked with planNetwork directly.
  await page.locator('#liquidity').fill('3')
  await expect(page.locator('.stat', { hasText: 'Cleared (G)' })).toContainText('25')
  await expect(page.locator('.stat', { hasText: 'Vault cash needed (L)' })).toContainText('3')
})

test('per-wallet budgets: only A funds 1 FUSD gives the 10/8/7 result (G 23, L 1)', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/planner')
  await page.getByRole('radio', { name: 'Upload a CSV' }).click()
  const A = 'GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K'
  const B = 'GC4CETSOOATLQ4GB5T2IAGQTH3CWW3U2EEEDPNWCZOFOIAYWLEYUWYQW'
  const C = 'GBPT4MIYYWBOUGIJUFPN4OJZQ64RQNAYSO4ESUJHRI3R47HFNA3WKGAF'
  const csv = [
    'reference,debtor,creditor,amount,asset,due_at,partial_ok',
    `INV-1,${A},${B},10,FUSD,2027-01-31T00:00:00Z,true`,
    `INV-2,${B},${C},8,FUSD,2027-01-31T00:00:00Z,true`,
    `INV-3,${C},${A},7,FUSD,2027-01-31T00:00:00Z,true`,
  ].join('\n')
  await page.locator('input[type=file][aria-label="Planner CSV file"]').setInputFiles({ name: 'ring.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await page.getByText('Per-wallet liquidity (optional)').click()
  await page.getByLabel(`Liquidity for ${A}`).fill('1')
  await expect(page.locator('.stat', { hasText: 'Cleared (G)' })).toContainText('23')
  await expect(page.locator('.stat', { hasText: 'Vault cash needed (L)' })).toContainText('1')
})

test('an invalid per-wallet value is refused, not treated as zero', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/planner')
  await page.getByRole('radio', { name: 'Upload a CSV' }).click()
  const A = 'GD5HVRMUOHVKLKFA4X23KRUBI42VUC43BNYBTXB7TCU4DEQPDWXDAT6K'
  const B = 'GC4CETSOOATLQ4GB5T2IAGQTH3CWW3U2EEEDPNWCZOFOIAYWLEYUWYQW'
  const csv = ['reference,debtor,creditor,amount,asset,due_at,partial_ok', `INV-1,${A},${B},10,FUSD,2027-01-31T00:00:00Z,true`].join('\n')
  await page.locator('input[type=file][aria-label="Planner CSV file"]').setInputFiles({ name: 'one.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await page.getByText('Per-wallet liquidity (optional)').click()
  await page.getByLabel(`Liquidity for ${A}`).fill('abc')
  await expect(page.getByText('A per-wallet value must be a number such as 0 or 2.5.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Plans in execution order' })).toHaveCount(0)
})

import { expect, test } from '@playwright/test'
import { CANONICAL_PLAN_HASH, CANONICAL_SETTLE_TX, mockTestnet } from './support/rpc-mock'

const row = (page: import('@playwright/test').Page, check: string) => page.locator('tr', { hasText: check }).first()

test.describe('Verify by plan hash (canonical settlement ef66…1c27)', () => {
  test('recomputes the hash and every total from the contract state', async ({ page }) => {
    await mockTestnet(page)
    await page.goto('/verify')
    await page.locator('#v-plan').fill(CANONICAL_PLAN_HASH)
    await page.getByRole('button', { name: 'Check' }).first().click()

    await expect(row(page, 'plan.hash')).toContainText('PASS')
    await expect(row(page, 'plan.nets')).toContainText('PASS')
    await expect(row(page, 'plan.balance')).toContainText('PASS')
    await expect(row(page, 'receipt.totals')).toContainText('PASS')
    await expect(row(page, 'receipt.digest')).toContainText('PASS')
    await expect(page.locator('tr', { hasText: 'FAIL' })).toHaveCount(0)
  })

  test('a plan hash the contract does not know is reported as not found, never as a pass', async ({ page }) => {
    await mockTestnet(page)
    await page.goto('/verify')
    await page.locator('#v-plan').fill('00'.repeat(32))
    await page.getByRole('button', { name: 'Check' }).first().click()
    // Contract storage has no entry for this key (getLedgerEntries returns none),
    // as get_plan returns None on Testnet.
    await expect(row(page, 'plan.exists')).toContainText('FAIL')
    await expect(row(page, 'plan.exists')).toContainText('No plan with this hash')
    await expect(page.locator('tr', { hasText: 'PASS' })).toHaveCount(0)
  })
})

test.describe('Verify by transaction hash (settle tx ae39…d586d)', () => {
  test('finds the settle transaction on RPC and the bundle that contains it', async ({ page }) => {
    await mockTestnet(page)
    await page.goto('/verify')
    await page.locator('#v-tx').fill(CANONICAL_SETTLE_TX)
    await page.getByRole('button', { name: 'Check' }).last().click()

    await expect(row(page, 'rpc.transaction')).toContainText('PASS')
    await expect(row(page, 'rpc.transaction')).toContainText('ledger 6265178')
    await expect(page.getByText('canonical-20261215T154322Z').first()).toBeVisible()
  })

  test('an unknown transaction hash is MISSING, never PASS', async ({ page }) => {
    await mockTestnet(page)
    await page.goto('/verify')
    await page.locator('#v-tx').fill('11'.repeat(32))
    await page.getByRole('button', { name: 'Check' }).last().click()
    await expect(row(page, 'rpc.transaction')).toContainText('MISSING')
  })
})

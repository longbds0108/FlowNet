import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

// Spec §2 fixture: A owes B 10, B owes C 8, C owes A 7; A funds 1 FUSD.
test('the 10/8/7 simulation clears 23 of 25, moves 1 FUSD through the vault, and makes no network call', async ({ page }) => {
  const { unmocked } = await mockTestnet(page)
  const wallet = page.locator('.stat', { hasText: 'Cleared (G)' })

  await page.goto('/simulator')
  await page.getByRole('radio', { name: '10/8/7 simulation' }).click()

  await expect(page.getByText('Simulation. Fixture from the spec')).toBeVisible()
  await expect(wallet).toContainText('23 FUSD')
  await expect(page.locator('.stat', { hasText: 'Cash through vault (L)' })).toContainText('1 FUSD')
  await expect(page.locator('.stat', { hasText: 'Left outstanding' })).toContainText('2 FUSD')
  await expect(page.getByRole('row', { name: /I1\s+A → B/ })).toContainText('8')
  await expect(page.getByText('A pays 1 FUSD into the vault.')).toBeVisible()
  expect(unmocked).toEqual([])
})

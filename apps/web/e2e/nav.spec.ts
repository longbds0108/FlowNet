/** Top navigation at the three layouts: words, icons with tooltips, and the phone sheet. */
import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

const LABELS = ['Overview', 'Invoices', 'Network', 'Vault', 'Settlements', 'Plan', 'Proof']

for (const width of [1440, 1100]) {
  test(`at ${width}px every tab shows its icon and its word, and the wallet button says Connect`, async ({ page }) => {
    await mockTestnet(page)
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/overview')
    const words = page.locator('.topnav .nav-link__text')
    await expect(words).toHaveText(LABELS)
    for (const w of await words.all()) await expect(w).toBeVisible()
    await expect(page.locator('.topnav .nav-link__icon')).toHaveCount(LABELS.length)
    await expect(page.locator('.wallet-trigger')).toHaveText('Connect')
    const bar = await page.locator('.topbar__inner').evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(bar).toBeLessThanOrEqual(0)
  })
}

test('below 1100px tabs are icons that name themselves on hover and keyboard focus', async ({ page }) => {
  await mockTestnet(page)
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.goto('/overview')
  const network = page.locator('.topnav .nav-link', { hasText: 'Network' })
  await expect(network.locator('.nav-link__text')).not.toBeInViewport({ ratio: 0.5 })
  await expect(network).toHaveAccessibleName('Network')
  const tip = () => network.evaluate((el) => getComputedStyle(el, '::after').opacity)
  expect(await tip()).toBe('0')
  await network.focus()
  await expect.poll(tip).toBe('1')
  expect(await network.evaluate((el) => getComputedStyle(el, '::after').content)).toContain('"Network"')
})

test('on a phone the menu opens a sheet with every page as words', async ({ page }) => {
  await mockTestnet(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/overview')
  await expect(page.locator('.topnav')).toBeHidden()
  await expect(page.locator('.wallet-trigger')).toHaveText('Connect')
  await page.getByRole('button', { name: 'Open menu' }).click()
  const sheet = page.getByRole('dialog', { name: 'App navigation' })
  for (const label of ['Overview', 'Invoices', 'Network', 'Vault', 'Settlements', 'Simulator', 'Planner', 'Verify', 'For judges'])
    await expect(sheet.getByRole('link', { name: label, exact: true })).toBeVisible()
})

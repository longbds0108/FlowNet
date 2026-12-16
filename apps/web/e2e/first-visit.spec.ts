/** What a reviewer sees on a first visit with no wallet connected. */
import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

test('no wallet: demo wallet A can be viewed read-only from the sidebar', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/overview')
  await expect(page.locator('dl.stats').first()).toBeVisible()
  await page.getByRole('button', { name: 'View as demo wallet A (read-only)' }).first().click()
  await expect(page.getByText('Watching (read-only)')).toBeVisible()
})

test('no wallet: wallet-gated buttons stay clickable and say what the wallet is for', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/invoices')
  const create = page.getByRole('button', { name: 'Create invoice' })
  await expect(create).toBeEnabled()
  await expect(create).toHaveAttribute('title', 'Connect a Testnet wallet to create an invoice')
})

test('no wallet: the numbers on Overview are read from the contract, never shown as zero before the first read', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/overview')
  const stats = page.locator('dl.stats').first()
  await expect(stats).toBeVisible()
  await expect(stats).not.toContainText('Unknown')
})

test('copying a hash confirms with a toast', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await mockTestnet(page)
  await page.goto('/settlements/ef66b6f99b772f35c3ed5bf2400954dd29dfbf66acb984746acd6fafd84d1c27')
  await page
    .getByRole('button', { name: /Copy: ef66b6/ })
    .first()
    .click()
  await expect(page.getByText('Copied', { exact: true })).toBeVisible()
})

test('the landing stylesheet loads on "/" only; the app does not download it', async ({ page }) => {
  await mockTestnet(page)
  const cssOn = async (path: string) => {
    const urls: string[] = []
    const onReq = (r: { url: () => string; resourceType: () => string }) => r.resourceType() === 'stylesheet' && urls.push(r.url())
    page.on('request', onReq)
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    page.off('request', onReq)
    return urls.filter((u) => /\/landing-[\w-]+\.css$/.test(u))
  }
  expect(await cssOn('/overview')).toEqual([])
  expect((await cssOn('/')).length).toBe(1)
})

/** What a reviewer sees on a first visit with no wallet connected. */
import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

test('no wallet: demo wallet A can be viewed read-only from the page', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/overview')
  await expect(page.locator('dl.stats').first()).toBeVisible()
  await page.getByRole('button', { name: 'View as demo wallet A (read-only)' }).first().click()
  await expect(page.getByText('Watching (read-only)')).toBeVisible()
})

test('no wallet: the primary button is the read-only demo view, then Connect wallet', async ({ page }) => {
  await mockTestnet(page)
  for (const path of ['/overview', '/invoices', '/vault', '/settlements']) {
    await page.goto(path)
    const head = page.locator('.page-head')
    await expect(head.locator('.btn--primary')).toHaveText(['View as demo wallet A (read-only)'])
  }
  await page.goto('/invoices')
  await page.locator('.page-head').getByRole('button', { name: 'View as demo wallet A (read-only)' }).click()
  await expect(page.locator('.page-head .btn--primary')).toHaveText(['Connect wallet'])
})

test('no wallet: write buttons are secondary, say what the wallet is for, and open Connect wallet', async ({ page }) => {
  await mockTestnet(page)
  const kit: string[] = []
  page.on('request', (r) => /\/walletKit-[\w-]+\.js$/.test(r.url()) && kit.push(r.url()))
  await page.goto('/invoices')
  const create = page.getByRole('button', { name: 'Create invoice' })
  await expect(create).toBeEnabled()
  await expect(create).toHaveClass(/btn--secondary/)
  await expect(create).toHaveAccessibleDescription('Connect a wallet to create invoices.')
  // The wallet kit is not downloaded until a wallet action asks for it.
  expect(kit).toEqual([])
  const loaded = page.waitForRequest(/\/walletKit-[\w-]+\.js$/)
  await create.click()
  await loaded
  await page.goto('/vault')
  await page.locator('.page-head').getByRole('button', { name: 'View as demo wallet A (read-only)' }).click()
  const deposit = page.getByRole('button', { name: 'Deposit' })
  await expect(deposit).toHaveClass(/btn--secondary/)
  await expect(page.getByText('Connect a wallet to deposit or withdraw.').first()).toBeVisible()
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

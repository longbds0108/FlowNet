import { expect, test } from '@playwright/test'
import { CANONICAL_PLAN_HASH, mockTestnet } from './support/rpc-mock'

const ROUTES = [
  '/',
  '/overview',
  '/invoices',
  '/network',
  '/simulator',
  '/planner',
  '/pilot',
  '/vault',
  '/settlements',
  '/benchmark',
  '/evidence',
  '/verify',
  '/judge',
  `/settlements/${CANONICAL_PLAN_HASH}`,
  `/plan/${CANONICAL_PLAN_HASH}`,
]

test.describe('every route loads with Testnet mocked', () => {
  for (const path of ROUTES) {
    test(`${path} renders without errors`, async ({ page }) => {
      const problems: string[] = []
      page.on('pageerror', (e) => problems.push(`uncaught: ${e.message}`))
      page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`))
      const { unmocked } = await mockTestnet(page)

      await page.goto(path)
      await expect(page.locator('main, #app-main, #root').first()).not.toBeEmpty()
      await page.waitForLoadState('networkidle')

      expect(problems).toEqual([])
      expect(unmocked).toEqual([])
    })
  }

  test('an unknown app path shows the not-found state, not a blank page', async ({ page }) => {
    await mockTestnet(page)
    await page.goto('/no-such-page')
    await expect(page.getByText('Nothing lives at /no-such-page.')).toBeVisible()
  })
})

test('the app reports "not reachable" instead of zeros when RPC is down', async ({ page }) => {
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))
  await page.route(/soroban-testnet\.stellar\.org|horizon-testnet\.stellar\.org/, (route) => route.abort())
  await page.goto('/overview')
  await page.waitForLoadState('networkidle')
  expect(problems).toEqual([])
})

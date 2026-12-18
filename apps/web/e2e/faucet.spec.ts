import { expect, test, type Page } from '@playwright/test'
import { DEPLOYMENT, mockTestnet } from './support/rpc-mock'

const A = (DEPLOYMENT as unknown as { demo_wallets: Record<string, string> }).demo_wallets.A
// Made-up hash for the mocked reply; it is not a Testnet transaction.
const FAKE_TX = 'f'.repeat(64)

async function watchA(page: Page) {
  await page.addInitScript((a) => localStorage.setItem('flownet:watch', a), A)
}

test('faucet on /judge shows the transaction link after a top-up', async ({ page }) => {
  await mockTestnet(page)
  await watchA(page)
  let asked: unknown = null
  await page.route('**/api/faucet', async (route) => {
    asked = route.request().postDataJSON()
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ status: 'sent', amount: '50.0000000', tx_hash: FAKE_TX, explorer: '', message: 'Sent 50.0000000 FUSD (simulated test asset).' }),
    })
  })
  await page.goto('/judge')
  await page.getByRole('button', { name: 'Get test FUSD' }).click()
  await expect(page.getByText('Sent 50.0000000 FUSD (simulated test asset).')).toBeVisible()
  await expect(page.getByRole('link', { name: /View transaction/ })).toHaveAttribute('href', new RegExp(`/tx/${FAKE_TX}$`))
  expect(asked).toEqual({ address: A })
})

test('faucet asks for a trustline and offers the wallet-signed button', async ({ page }) => {
  await mockTestnet(page)
  await watchA(page)
  await page.route('**/api/faucet', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'needs_trustline', message: 'Add a FUSD trustline from your wallet.' }) }),
  )
  await page.goto('/judge')
  await page.getByRole('button', { name: 'Get test FUSD' }).click()
  await expect(page.getByText('Add a FUSD trustline from your wallet.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add FUSD trustline' })).toBeVisible()
})

test('faucet says it is unavailable on a static host instead of failing', async ({ page }) => {
  await mockTestnet(page)
  await watchA(page)
  await page.route('**/api/faucet', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>app</title>' }))
  await page.goto('/judge')
  await page.getByRole('button', { name: 'Get test FUSD' }).click()
  await expect(page.getByText(/The faucet is not available on this deployment/)).toBeVisible()
})

test('faucet shows the rate-limit message from the server', async ({ page }) => {
  await mockTestnet(page)
  await watchA(page)
  await page.route('**/api/faucet', (route) =>
    route.fulfill({
      status: 429,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'This address got test FUSD recently. Try again in 3500 s.' }),
    }),
  )
  await page.goto('/judge')
  await page.getByRole('button', { name: 'Get test FUSD' }).click()
  await expect(page.getByText(/Try again in 3500 s/)).toBeVisible()
})

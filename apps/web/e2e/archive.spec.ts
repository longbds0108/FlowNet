import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const config = JSON.parse(readFileSync(`${ROOT}config/testnet.json`, 'utf8')) as { start_ledger: number }
const archive = readFileSync(`${ROOT}apps/web/public/archive/events.jsonl`, 'utf8')
const events = archive
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l) as { type: string; key: string; ledger: number })
// The first invoice of the canonical run (15/12): long gone from a 7-day RPC window.
const firstInvoice = events.find((e) => e.type === 'inv_created')!.key
// An RPC that has dropped everything up to a few hours ago.
const LOST_HISTORY = config.start_ledger + 40_000

test.describe('event archive when RPC has lost the early history', () => {
  test.setTimeout(60_000)

  test('lists still include invoices from the archive, and no gap warning is shown', async ({ page }) => {
    await mockTestnet(page, { archive: true, oldestLedger: LOST_HISTORY })
    await page.goto('/invoices')
    await expect(page.getByRole('cell', { name: `${firstInvoice.slice(0, 8)}…` }).first()).toBeVisible({ timeout: 45_000 })
    await expect(page.getByText(/not in the event archive/)).toHaveCount(0)
    await expect(page.getByText(/DATA_MISMATCH/)).toHaveCount(0)
  })

  test('without the archive the same RPC shows the gap warning', async ({ page }) => {
    await mockTestnet(page, { archive: false, oldestLedger: LOST_HISTORY })
    await page.goto('/overview')
    await expect(page.getByText(/Some contract history is older than the RPC retention window/)).toBeVisible({ timeout: 30_000 })
  })

  test('an edited archive is refused (SHA-256) and the gap warning comes back', async ({ page }) => {
    await mockTestnet(page, { archive: true, oldestLedger: LOST_HISTORY })
    await page.route('**/archive/events.jsonl', (route) =>
      route.fulfill({ contentType: 'application/x-ndjson', body: archive.replace('"inv_created"', '"inv_createX"') }),
    )
    await page.goto('/overview')
    await expect(page.getByText(/The event archive was ignored because it failed its check/)).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(/SHA-256/).first()).toBeVisible()
    await expect(page.getByText(/Some contract history is older than the RPC retention window/)).toBeVisible()
  })
})

test('/verify gives ARCHIVE_VERIFIED when RPC no longer has the transactions but the archive and storage match', async ({ page }) => {
  test.setTimeout(60_000)
  await mockTestnet(page, { archive: true, oldestLedger: LOST_HISTORY, forgetTransactions: true })
  const bundle = '/evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z/'
  await page.goto(`/verify?bundle=${encodeURIComponent(bundle)}`)
  await expect(page.locator('.status', { hasText: /^ARCHIVE_VERIFIED$/ })).toBeVisible({ timeout: 45_000 })
  await expect(page.getByText(/each found in the event archive/)).toBeVisible()
  await expect(page.getByText(/archived settled event at ledger 6265178/)).toBeVisible()
})

test('/verify with no archive available says ARCHIVE_ONLY for the same bundle', async ({ page }) => {
  test.setTimeout(60_000)
  await mockTestnet(page, { archive: false, oldestLedger: LOST_HISTORY, forgetTransactions: true })
  const bundle = '/evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z/'
  await page.goto(`/verify?bundle=${encodeURIComponent(bundle)}`)
  await expect(page.locator('.status', { hasText: /^ARCHIVE_ONLY$/ })).toBeVisible({ timeout: 45_000 })
  await expect(page.locator('.status', { hasText: 'ARCHIVE_VERIFIED' })).toHaveCount(0)
})

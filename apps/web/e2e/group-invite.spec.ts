/** A shared group link opens on the contract data for that group and says what it means. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

const canonical = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../evidence/2026-12-15-p30-L6265094/canonical-20261215T154322Z/plan.json', import.meta.url)), 'utf8'),
) as { members: { address: string }[]; lines: { invoiceId: string }[] }
const wallets = canonical.members.map((m) => m.address)
const ids = canonical.lines.map((l) => l.invoiceId)

test('a group link lists the wallets and says which invoices the contract does not hold', async ({ page }) => {
  // The offline mock has no contract events, so no invoice or plan is found. The page must say so,
  // not show zeros. A live run (E2E_LIVE=1) finds the canonical plan for this group.
  await mockTestnet(page)
  await page.goto(`/group#v=1&w=${wallets.join(',')}&i=${ids.join(',')}`)
  await expect(page.getByRole('heading', { name: 'Group invite' })).toBeVisible()
  await expect(page.getByText('Wallets (3)')).toBeVisible()
  await expect(page.getByText(/invoice\(s\) in this invite are not on this contract/)).toBeVisible()
})

test('a malformed group link explains the problem and does not show an empty group', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/group#v=1&w=GNOTVALID')
  await expect(page.getByText(/Not a valid Stellar address/)).toBeVisible()
  await expect(page.getByText('Wallets (')).toHaveCount(0)
})

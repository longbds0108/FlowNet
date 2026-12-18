/** Phone layout (375 × 812): compact cards, no card inside a card, no sideways scrolling. */
import { expect, test, type Page } from '@playwright/test'
import { mockTestnet } from './support/rpc-mock'

test.use({ viewport: { width: 375, height: 812 } })

/** Scrolls the list to just under the top bar and counts the items wholly on screen. */
async function visibleItems(page: Page, list: string, item: string) {
  await page.locator(`${list} ${item}`).first().waitFor()
  await page.evaluate((l) => window.scrollBy(0, document.querySelector(l)!.getBoundingClientRect().top - 90), list)
  return page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)].filter((r) => {
        const b = r.getBoundingClientRect()
        return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight
      }).length,
    `${list} ${item}`,
  )
}

/** A card has its own border on every side, or a background, or a shadow. Rows in a list have a divider only. */
const drawnAsCard = (page: Page, sel: string) =>
  page
    .locator(sel)
    .first()
    .evaluate((el) => {
      const c = getComputedStyle(el)
      return c.borderLeftWidth !== '0px' || c.boxShadow !== 'none' || c.backgroundColor !== 'rgba(0, 0, 0, 0)'
    })

test('invoices: at least four three-line cards on screen; a tap opens the details', async ({ page }) => {
  await mockTestnet(page, { archive: true })
  await page.goto('/invoices')
  await page.getByRole('tab', { name: 'All' }).click()
  expect(await visibleItems(page, '.mlist', '.mcard')).toBeGreaterThanOrEqual(4)
  await expect(page.locator('.mlist-host .table-wrap')).toBeHidden()
  expect(await drawnAsCard(page, '.mcard')).toBe(false)
  const card = page.locator('.mcard').first()
  await expect(card.locator('.mcard__line')).toHaveCount(3)
  await expect(card).toContainText(/Demo\s[A-E]\s*→\s*Demo\s[A-E]/)
  await expect(card).toContainText(/\d+ \/ \d+ FUSD left/)
  await expect(card).toContainText(/Due /)
  await card.locator('.mcard__hit').click()
  await expect(page.getByRole('heading', { name: 'Invoice details' })).toBeInViewport()
})

test('settlements: plan rows are three lines, not cards inside the page card', async ({ page }) => {
  await mockTestnet(page, { archive: true })
  await page.goto('/settlements')
  expect(await visibleItems(page, '.plan-list', '.plan-row')).toBeGreaterThanOrEqual(4)
  expect(await drawnAsCard(page, '.plan-row')).toBe(false)
  await expect(page.locator('.plan-row').first().locator('.approvals')).toBeHidden()
  await expect(page.locator('.plan-row').first().locator('.plan-row__count')).toContainText(/\d+ lines · \d+ wallets · \d+\/\d+ approved/)
})

test('planner: plans are compact cards', async ({ page }) => {
  await mockTestnet(page)
  await page.goto('/planner')
  expect(await visibleItems(page, '.mlist', '.mcard')).toBeGreaterThanOrEqual(4)
  expect(await drawnAsCard(page, '.mcard')).toBe(false)
})

test('invoice tabs scroll sideways with snap, keep the active tab centred and fade the hidden edge', async ({ page }) => {
  await mockTestnet(page, { archive: true })
  await page.goto('/invoices')
  const bar = page.getByRole('tablist', { name: 'Invoice lists' })
  const style = await bar.evaluate((el) => {
    const c = getComputedStyle(el)
    return { snap: c.scrollSnapType, over: c.overscrollBehaviorX, scrolls: el.scrollWidth > el.clientWidth }
  })
  expect(style).toEqual({ snap: 'x mandatory', over: 'contain', scrolls: true })
  // No wallet: "All" (the last tab) is active, so the bar has scrolled and fades its start.
  await expect(bar).toHaveAttribute('data-more-start', '')
  const centred = async (name: string) =>
    bar.evaluate((el, n) => {
      const t = [...el.querySelectorAll('[role="tab"]')].find((b) => b.textContent === n)!.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      return Math.abs(t.left + t.width / 2 - (r.left + r.width / 2)) < 30 || t.right <= r.right
    }, name)
  await expect.poll(() => centred('All')).toBe(true)
  await page.getByRole('tab', { name: 'Pending' }).click()
  await expect.poll(() => centred('Pending')).toBe(true)
})

for (const path of ['/', '/overview', '/invoices', '/network', '/vault', '/settlements', '/planner', '/simulator', '/verify', '/judge']) {
  test(`${path}: no page-level horizontal overflow at 375px`, async ({ page }) => {
    await mockTestnet(page, { archive: true })
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  })
}

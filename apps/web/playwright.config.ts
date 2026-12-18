import { defineConfig, devices } from '@playwright/test'

// Offline by default: the suite mocks Testnet RPC from committed evidence
// (e2e/support/rpc-mock.ts). E2E_LIVE=1 runs the same specs against real Testnet.
const PORT = Number(process.env.E2E_PORT ?? 4173)
const live = process.env.E2E_LIVE === '1'

export default defineConfig({
  testDir: 'e2e',
  testMatch: /.*\.spec\.ts/,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    launchOptions: process.env.PW_SYSTEM_CHROME ? { executablePath: process.env.PW_SYSTEM_CHROME } : undefined,
  },
  projects: [
    { name: live ? 'testnet-live' : 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /perf\.spec\.ts/ },
    // Timing budgets run alone, after every other spec, so parallel workers do not skew them.
    ...(live ? [] : [{ name: 'perf', use: { ...devices['Desktop Chrome'] }, testMatch: /perf\.spec\.ts/, dependencies: ['chromium'], fullyParallel: false }]),
  ],
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
})

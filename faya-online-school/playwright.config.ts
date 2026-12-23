import { defineConfig, devices } from "@playwright/test"

/**
 * End-to-end smoke tests.
 * Requires: npx playwright install chromium
 * Run against a seeded dev server: npx playwright test
 */
export default defineConfig({
  testDir: "./e2e",
  // Dev-mode tolerance: Next compiles each route on first hit, so keep generous
  // budgets (60s per test, 10s expect polling) and one worker for file order.
  timeout: 60_000,
  retries: 1,
  expect: { timeout: 10_000 },
  workers: 1,
  fullyParallel: false,
  outputDir: "./e2e/artifacts",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
    trace: "on-first-retry",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: process.env.E2E_NO_WEBSERVER
    ? undefined
    : {
        command: "npm run dev",
        url: "http://localhost:3000",
        reuseExistingServer: true,
        timeout: 120_000,
      },
})

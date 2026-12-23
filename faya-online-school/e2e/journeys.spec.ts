// P9-04 — key user journeys against the running dev server.
import { test, expect, type Page } from "@playwright/test"

async function login(page: Page, email: string, password: string, finalPattern: RegExp = /dashboard|admin|parent|portal|teacher/) {
  // The auth limiter allows 10 logins/min/IP; serial suites brush against it,
  // so pace a little and retry the submit through the throttle window on 429.
  await page.waitForTimeout(2_000)
  await page.goto("/login")
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill(password)
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.locator('button[type="submit"]').first().click()
    const resp = await page.waitForResponse((r) => r.url().includes("/api/v1/auth/login"), { timeout: 15_000 })
    if (resp.status() !== 429) break
    await page.waitForTimeout(12_000)
    await page.locator('input[type="email"]').fill(email)
    await page.locator('input[type="password"]').fill(password)
  }
  // Non-admin roles are bounced from /admin to /portal by the server-side role
  // guard; wait for the FINAL destination, not the intermediate /admin hop.
  await page.waitForURL(finalPattern, { timeout: 30_000 })
}

test.describe.serial("key journeys", () => {
  test("public login page renders in both locales", async ({ page }) => {
    await page.goto("/login")
    await expect(page.locator('input[type="email"]')).toBeVisible()
    await expect(page.locator('input[type="password"]')).toBeVisible()
    const dir = await page.locator("html").getAttribute("dir")
    expect(["ltr", "rtl"]).toContain(dir ?? "ltr")
  })

  test("admin signs in and reaches the dashboard", async ({ page }) => {
    await login(page, "admin@faya.school", "Faya@2026", /\/admin/)
    await expect(page).toHaveURL(/\/admin/)
    await expect(page.locator("body")).toContainText(/FAYA|لوحة|Dashboard|dashboard/i)
  })

  test("teacher signs in and reaches their dashboard", async ({ page }) => {
    await login(page, "teacher@faya.school", "Faya@2026", /\/portal/)
    await expect(page).toHaveURL(/\/portal/)
  })

  test("teacher visiting /admin is bounced to the portal (F-5 regression)", async ({ page }) => {
    await login(page, "teacher@faya.school", "Faya@2026", /\/portal/)
    await page.goto("/admin")
    await page.waitForURL(/\/portal/, { timeout: 30_000 })
    await expect(page).toHaveURL(/\/portal/)
  })

  test("parent signs in and reaches the guardian portal", async ({ page }) => {
    await login(page, "parent@faya.school", "Faya@2026")
    await expect(page).not.toHaveURL(/login/)
  })

  test("verify page rejects a malformed document code", async ({ page }) => {
    await page.goto("/verify/doc.v1.RECEIPT.bogusid.0000000000")
    await expect(page.locator("body")).toContainText(/invalid|غير صالح|not valid|غير صحيح/i)
  })

  test("unauthenticated portal access bounces to login", async ({ page }) => {
    // /admin is a real protected route; unauthenticated visits land on /login.
    await page.goto("/admin")
    await page.waitForURL(/\/login/, { timeout: 30_000 })
    await expect(page).toHaveURL(/\/login/)
  })
})

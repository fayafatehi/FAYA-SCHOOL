import { test, expect } from "@playwright/test"

// Bilingual smoke flow: public site -> login -> dashboard -> students.

const DEMO_EMAIL = "admin@faya.school"
const DEMO_PASSWORD = "Faya@2026"

test("public site renders with login CTA", async ({ page }) => {
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
})

test("public site renders Arabic RTL", async ({ page }) => {
  await page.goto("/")
  await page.evaluate(() => {
    document.cookie = "faya_locale=ar; path=/"
  })
  await page.goto("/")
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl")
})

test("unauthenticated users are redirected to login", async ({ page }) => {
  await page.goto("/admin")
  await expect(page).toHaveURL(/\/login/)
})

test("sign in reaches the dashboard", async ({ page }) => {
  await page.goto("/login")
  await page.getByLabel(/email/i).fill(DEMO_EMAIL)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByRole("button", { name: /sign in/i }).click()
  await page.waitForURL(/\/admin/)
  await expect(page.getByRole("heading", { name: /dashboard/i })).toBeVisible()
})

test("students module lists seeded records", async ({ page }) => {
  await page.goto("/login")
  await page.getByLabel(/email/i).fill(DEMO_EMAIL)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByRole("button", { name: /sign in/i }).click()
  await page.waitForURL(/\/admin/)
  await page.goto("/admin/students")
  await expect(page.getByText("FAYA-STU-", { exact: false }).first()).toBeVisible()
})

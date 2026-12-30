import { test, expect } from "@playwright/test"

// S4d — the Roles screen at phone width (360 px), Arabic and English: the
// permissions come from the code (rbac.ts) and are read-only — checkboxes are
// disabled, there is no save button, and the hint says so.
// Run: E2E_BASE_URL=http://localhost:3000 E2E_NO_WEBSERVER=1 npx playwright test e2e/roles-readonly.spec.ts

async function signIn(page: import("@playwright/test").Page, locale: string) {
  await page.context().addCookies([{ name: "faya_locale", value: locale, url: "http://localhost:3000" }])
  await page.goto("/login")
  await page.getByLabel(/email|البريد الإلكتروني/i).fill("superadmin@faya.school")
  await page.getByLabel(/password|كلمة المرور/i).fill("Faya@2026")
  await page.getByTestId("password-login").click()
  await page.waitForURL(/\/(admin|portal)/)
}

test.describe("S4d roles screen — 360 px", () => {
  for (const locale of ["en", "ar"]) {
    test(`read-only permission list in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 })
      await signIn(page, locale)
      await page.goto("/admin/roles")
      // Wait for the role cards, then open the first one.
      const openBtn = page.getByRole("button", { name: /permissions for|صلاحيات/i }).first()
      await openBtn.waitFor({ state: "visible" })
      await openBtn.click()
      const hint = page.getByText(/server reads permissions|يقرأ الخادم الصلاحيات/i).first()
      await expect(hint).toBeVisible()
      // Every checkbox is disabled and no save button exists.
      const boxes = page.getByRole("checkbox")
      const count = await boxes.count()
      expect(count).toBeGreaterThan(10)
      for (let i = 0; i < count; i++) await expect(boxes.nth(i)).toBeDisabled()
      await expect(page.getByRole("button", { name: /^save$/i })).toHaveCount(0)
      // Only the close button remains.
      await expect(page.getByRole("button", { name: /close|إغلاق/i }).first()).toBeVisible()
    })
  }
})

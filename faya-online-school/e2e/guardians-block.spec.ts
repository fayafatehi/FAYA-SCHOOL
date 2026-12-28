import { test, expect } from "@playwright/test"

// S2e — the guardians panel at phone width (360 px), Arabic and English:
// the custody note, the "Block access" switch for guardians:manage, the
// "Access blocked" badge and the reason line after blocking, then unblock.
// Run against the running demo server:
//   E2E_BASE_URL=http://localhost:3000 E2E_NO_WEBSERVER=1 npx playwright test e2e/guardians-block.spec.ts
// The spec normalizes the demo link (unblocks it if a previous run left it
// blocked) so it can run repeatedly.
// (Teachers are bounced from /admin by the layout — the guardians:read
// surface is covered by tests/blocked-guardian.test.ts at the API level.)

const OMAR_ID = "cmy7nw3uh00hsm612s56wsmws"

async function signIn(page: import("@playwright/test").Page, email: string, locale: string) {
  // The UI language rides on the faya_locale cookie (see e2e/visual.spec.ts).
  await page.context().addCookies([{ name: "faya_locale", value: locale, url: "http://localhost:3000" }])
  await page.goto("/login")
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill("Faya@2026")
  await page.getByTestId("password-login").click()
  await page.waitForURL(/\/(admin|portal)/)
}

test.describe("S2e guardians panel — 360 px", () => {
  for (const locale of ["en", "ar"]) {
    test(`admin (guardians:manage): switch, badge and reason in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 })
      await signIn(page, "admin@faya.school", locale)
      await page.goto(`/admin/students/${OMAR_ID}`)

      // The custody note is unique to the panel — wait for it.
      const note = page.getByText(/custody is only a note|الحضانة مجرد ملاحظة/i)
      await expect(note.first()).toBeVisible()

      const switchEl = page.getByRole("switch").first()
      await expect(switchEl).toBeVisible()

      // Normalize: a previous run may have left the link blocked.
      if (await switchEl.getAttribute("aria-checked") === "true") {
        page.once("dialog", (d) => d.accept())
        await switchEl.click()
        await expect(switchEl).not.toBeChecked()
      }

      // Block: the required-reason dialog opens (RTL input in Arabic).
      await switchEl.click()
      const reasonBox = page.getByLabel(/reason|السبب/i).first()
      await reasonBox.fill(locale === "ar" ? "سبب تجريبي للعرض" : "Demo reason for the screen check")
      const dir = await reasonBox.evaluate((el) => getComputedStyle(el).direction)
      expect(dir).toBe(locale === "ar" ? "rtl" : "ltr")
      await page.getByRole("button", { name: /block access|منع الوصول/i }).click()

      // The badge appears with the reason text next to the guardian row.
      await expect(switchEl).toBeChecked()
      await expect(page.getByText(/access blocked|الوصول ممنوع/i).first()).toBeVisible()
      await expect(page.getByText(/Demo reason for the screen check|سبب تجريبي للعرض/i).first()).toBeVisible()

      // Unblock again so the demo data returns to normal.
      page.once("dialog", (d) => d.accept())
      await switchEl.click()
      await expect(switchEl).not.toBeChecked()
      await expect(page.getByText(/access blocked|الوصول ممنوع/i)).toHaveCount(0)
    })
  }
})

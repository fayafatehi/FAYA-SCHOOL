import { test, expect } from "@playwright/test"

// S3 — the health card on the student page at phone width (360 px),
// Arabic and English: only the health officer sees the card at all; the
// fields load from the health route; editing works in the right direction.
// Run: E2E_BASE_URL=http://localhost:3000 E2E_NO_WEBSERVER=1 npx playwright test e2e/health-card.spec.ts

const OMAR_ID = "cmy7nw3uh00hsm612s56wsmws"

async function signIn(page: import("@playwright/test").Page, email: string, locale: string) {
  await page.context().addCookies([{ name: "faya_locale", value: locale, url: "http://localhost:3000" }])
  await page.goto("/login")
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill("Faya@2026")
  await page.getByTestId("password-login").click()
  await page.waitForURL(/\/(admin|portal)/)
}

test.describe("S3 health card — 360 px", () => {
  for (const locale of ["en", "ar"]) {
    test(`health officer sees and edits the card in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 })
      await signIn(page, "nurse@faya.school", locale)
      await page.goto(`/admin/students/${OMAR_ID}`)

      const title = page.getByText(/health card|البطاقة الصحية/i).first()
      await expect(title).toBeVisible()
      // The blood type loaded from the health route.
      await expect(page.getByText(/^AB\+$|^O-$/).first()).toBeVisible()

      // Edit (health:manage) and save.
      await page.getByRole("button", { name: /edit health card|تعديل البطاقة الصحية/i }).click()
      const blood = page.getByLabel(/blood type|فصيلة الدم/i).first()
      await blood.fill("AB+")
      const note = page.getByLabel(/medical|الطبية|طبية/i).first()
      await note.fill(locale === "ar" ? "ملاحظة تجريبية للعرض" : "Demo note for the screen check")
      const dir = await note.evaluate((el) => getComputedStyle(el).direction)
      expect(dir).toBe(locale === "ar" ? "rtl" : "ltr")
      await page.getByRole("button", { name: /^save|حفظ$/i }).first().click()
      await expect(page.getByText(/Demo note for the screen check|ملاحظة تجريبية للعرض/i).first()).toBeVisible()
    })
  }

  test("a school administrator sees no health card at all (no health:read)", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await signIn(page, "admin@faya.school", "en")
    await page.goto(`/admin/students/${OMAR_ID}`)
    await expect(page.getByText(/custody is only a note/i).first()).toBeVisible()
    await expect(page.getByText(/health card/i)).toHaveCount(0)
    const html = await page.content()
    expect(html).not.toMatch(/AB\+/)
  })
})

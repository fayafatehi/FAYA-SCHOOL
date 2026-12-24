import { test, expect, type Page } from "@playwright/test"

// The public website: eight pages, no sign-in, English and Arabic.

const PAGES = ["/", "/about", "/learning", "/classes", "/safety", "/admissions", "/questions", "/contact"]

async function setArabic(page: Page) {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: process.env.E2E_BASE_URL ?? "http://localhost:3000" }])
}

for (const path of PAGES) {
  test(`${path} opens in English and Arabic without a sign-in`, async ({ page }) => {
    await page.goto(path)
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr")
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    await expect(page.getByText("Draft website.", { exact: false })).toBeVisible()
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/)

    await setArabic(page)
    await page.goto(path)
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl")
    await expect(page.getByText("نسخة أولية من الموقع", { exact: false })).toBeVisible()
  })
}

test("the language button switches the page", async ({ page }) => {
  await page.goto("/about")
  await page.getByRole("button", { name: "العربية" }).click()
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl")
  await expect(page.getByRole("heading", { level: 1, name: "عن فايا" })).toBeVisible()
})

test("admissions leads to the real application form and status check", async ({ page }) => {
  await page.goto("/admissions")
  await page.getByRole("link", { name: "Open the application form" }).click()
  await expect(page).toHaveURL(/\/apply$/)
  await expect(page.locator("#fullName")).toBeVisible()
  await expect(page.locator("#status")).toBeVisible()
})

test("public pages fit a phone without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  for (const arabic of [false, true]) {
    if (arabic) await setArabic(page)
    for (const path of PAGES) {
      await page.goto(path)
      const width = await page.evaluate(() => document.documentElement.scrollWidth)
      expect(width, path).toBeLessThanOrEqual(362)
    }
  }
})

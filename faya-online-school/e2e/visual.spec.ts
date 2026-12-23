import { test, expect } from "@playwright/test"
import { statSync } from "node:fs"
import path from "node:path"

// P9-05 — RTL/LTR visual checks on /login through the real language switcher.
//
// Selector source: src/components/app/language-switcher.tsx — the trigger is a
// Button with aria-label="Language" (shows the current locale code), the menu
// items are "English" and "العربية" (with a ✓ suffix on the active one, so
// name matching uses a regex). Switching writes the faya_locale cookie and
// calls router.refresh(), which re-renders the server layout where
// <html lang dir> is set (src/lib/i18n/shared.ts dir() → "rtl" for ar).
//
// Screenshots: FIRST-RUN BASELINE CAPTURE, not toHaveScreenshot() comparison
// (no baselines are committed yet). Files land in e2e/artifacts/ and are
// asserted to be real captures (> 10KB) instead.

const ARTIFACTS_DIR = path.join(__dirname, "artifacts")
const AR_TITLE = "مدرسة فاية الإلكترونية" // t.common.appName (ar)
const EN_TITLE = "FAYA Online School"

test("switching to Arabic flips the document to rtl and renders Arabic text", async ({ page }) => {
  await page.goto("/login")
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr")

  await page.getByRole("button", { name: "Language" }).click()
  await page.getByRole("menuitem", { name: /العربية/ }).click()

  await expect(page.locator("html")).toHaveAttribute("dir", "rtl")
  await expect(page.locator("html")).toHaveAttribute("lang", "ar")
  await expect(page.getByRole("heading", { level: 1, name: AR_TITLE })).toBeVisible()
  // Arabic word appears on the page (title itself contains "مدرسة").
  await expect(page.getByText("مدرسة", { exact: false }).first()).toBeVisible()

  const shot = path.join(ARTIFACTS_DIR, "login-ar.png")
  await page.screenshot({ path: shot, fullPage: true })
  const size = statSync(shot).size
  expect(size, "login-ar.png should be a real capture (> 10KB)").toBeGreaterThan(10 * 1024)
})

test("switching back to English restores the document to ltr", async ({ page }) => {
  // Start from Arabic (server-rendered dir="rtl" via the faya_locale cookie),
  // then exercise the switcher path EN: العربية → English.
  await page.goto("/login")
  await page.evaluate(() => {
    document.cookie = "faya_locale=ar; path=/; max-age=31536000; samesite=lax"
  })
  await page.goto("/login")
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl")

  await page.getByRole("button", { name: "Language" }).click()
  await page.getByRole("menuitem", { name: /English/ }).click()

  await expect(page.locator("html")).toHaveAttribute("dir", "ltr")
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
  await expect(page.getByRole("heading", { level: 1, name: EN_TITLE })).toBeVisible()

  const shot = path.join(ARTIFACTS_DIR, "login-en.png")
  await page.screenshot({ path: shot, fullPage: true })
  const size = statSync(shot).size
  expect(size, "login-en.png should be a real capture (> 10KB)").toBeGreaterThan(10 * 1024)
})

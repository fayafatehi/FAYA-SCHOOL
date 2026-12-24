import { test, expect } from "@playwright/test"

// Fix task 1 — fee generation bills ONLY the missing fees and reports who
// was skipped and why. Real-DB loop: generate twice for the same grade and
// year — the second run must create nothing and list every billed student
// under the skip report ("All fees already billed"). Idempotent: once every
// student is fully covered, both runs report skips and create nothing.

const DEMO_PASSWORD = "Faya@2026"

test("fee generation bills missing fees only and reports skips", async ({ page }) => {
  test.setTimeout(90_000)

  // Admin sign-in straight to finance (content-based wait — the login URL's
  // query string would make waitForURL resolve instantly).
  await page.goto("/login?next=/admin/finance")
  await page.getByLabel(/email/i).fill("admin@faya.school")
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.getByRole("tab", { name: /fee structures|هياكل الرسوم/i }).waitFor({ state: "visible", timeout: 30_000 })

  // The generate button mounts inside the structures tab (the default tab is
  // invoices), so switch first. The year/grade defaults must point at a grade
  // with active structures (seed: Grades 1-4, tuition + transport, 2026-2027).
  await page.getByRole("tab", { name: /fee structures|هياكل الرسوم/i }).click()
  await page.getByTestId("generate-invoices").waitFor({ state: "visible" })
  await expect(page.locator("table tbody tr").first()).toBeVisible({ timeout: 15_000 })

  const generate = async () => {
    await page.getByTestId("generate-invoices").click()
    await page.getByRole("button", { name: /confirm|تأكيد/i }).click()
  }
  const closeSkipReport = async () => {
    await page.getByTestId("skip-report").waitFor({ state: "visible", timeout: 15_000 })
    // Scope to the skip dialog's own footer: the toast's "Close toast" and
    // the dialog X also match a bare /close/ query.
    await page
      .locator("[data-slot='dialog-content']")
      .filter({ has: page.getByTestId("skip-report") })
      .locator("[data-slot='dialog-footer'] button")
      .click()
    await expect(page.getByTestId("skip-report")).toHaveCount(0)
  }

  // First run: bills every still-missing fee (0 invoices if the seed already
  // covers everyone — both outcomes keep the test idempotent).
  await generate()
  const toast = page.locator("[data-sonner-toast]").first()
  await expect(toast).toContainText(/generated|تم إنشاء الفواتير/, { timeout: 30_000 })
  if (await page.getByTestId("skip-report").isVisible().catch(() => false)) {
    await closeSkipReport()
  }

  // Second run: nothing left to bill — created must be 0 and the skip
  // report must list the fully-billed students with the reason badge.
  await generate()
  await expect(page.locator("[data-sonner-toast]").first()).toContainText(/: 0/, { timeout: 30_000 })
  await expect(page.getByTestId("skip-report")).toBeVisible({ timeout: 15_000 })
  const rows = page.getByTestId("skip-report").locator(":scope > div")
  expect(await rows.count()).toBeGreaterThanOrEqual(1)
  await expect(rows.first()).toContainText(/All fees already billed|جميع الرسوم مُصدرة مسبقاً/)
})

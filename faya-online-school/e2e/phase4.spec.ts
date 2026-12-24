import { test, expect, type Page } from "@playwright/test"

// Phase 4 E2E: public admissions (application form + status lookup), QR
// check-in guards, and the admin timetable screen.
//
// Conventions follow e2e/smoke.spec.ts:
//  - demo credentials are seeded by prisma/seed.ts (every demo user shares the
//    same password; the check-in test uses the seeded student account because
//    only STUDENT sessions reach the check-in UI).
//  - locale switching is done through the faya_locale cookie, which drives the
//    server-rendered <html dir> and dictionary.
//
// Notes from the source (do not assert on network internals):
//  - /apply has no <h1>: the card title is a styled <div>, so rendering is
//    asserted via the admission form itself.
//  - /check-in shows a login-required card to anonymous visitors, a "no token"
//    card to signed-in students, and the explicit "invalid code" error once a
//    bad token is supplied.

const DEMO_ADMIN_EMAIL = "admin@faya.school"
// Seeded demo student (prisma/seed.ts) — same demo password as the admin.
const DEMO_STUDENT_EMAIL = "student@faya.school"
const DEMO_PASSWORD = "Faya@2026"

/** Sign in through the UI exactly like smoke.spec.ts; lands on /admin. */
async function signIn(page: Page, email: string) {
  await page.goto("/login")
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(/\/admin/)
}

/** The public application form (disambiguated from the tracking form). */
function applicationForm(page: Page) {
  return page.locator("form").filter({ hasText: /applicant full name/i })
}

test("public apply page renders", async ({ page }) => {
  await page.goto("/apply")
  const form = applicationForm(page)
  await expect(page.getByText("Admission application", { exact: true })).toBeVisible()
  await expect(form).toBeVisible()
  await expect(form.getByLabel(/applicant full name/i)).toBeVisible()
  await expect(form.getByRole("button", { name: /submit application/i })).toBeVisible()

  // Arabic-first admission form: the faya_locale cookie flips the page to RTL.
  await page.evaluate(() => {
    document.cookie = "faya_locale=ar; path=/"
  })
  await page.goto("/apply")
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl")
  await expect(page.getByText("طلب قبول", { exact: true })).toBeVisible()
  await expect(page.locator("form").filter({ hasText: "اسم الطالب الكامل" })).toBeVisible()
  await expect(page.getByRole("button", { name: "إرسال الطلب" })).toBeVisible()
})

test("apply form submits and shows confirmation", async ({ page }) => {
  await page.goto("/apply")
  const form = applicationForm(page)
  await form.getByLabel(/applicant full name/i).fill("Layla Hassan")
  // Gender is a Radix select with no label[for] association — first combobox
  // on the application form (the grade select is the second one).
  await form.getByRole("combobox").first().click()
  await page.getByRole("option", { name: /female/i }).click()
  await form.getByLabel(/date of birth/i).fill("2015-06-15")
  await form.getByLabel(/parent name/i).fill("Khalid Hassan")
  await form.getByLabel(/parent phone/i).fill("+971501234567")
  await form.getByRole("button", { name: /submit application/i }).click()

  // Success state replaces the form with a confirmation card.
  await expect(page.getByRole("heading", { name: /application received/i })).toBeVisible()
  await expect(page.getByText(/thank you\. your application number is/i)).toBeVisible()
  await expect(page.getByText(/FAYA-ADM-/i)).toBeVisible()
})

test("check-in page validates missing token", async ({ page }) => {
  // Anonymous visitor without a token: explicit login-required card, no crash.
  await page.goto("/check-in")
  await expect(page.getByRole("heading", { name: /class check-in/i })).toBeVisible()
  await expect(page.getByRole("link", { name: /sign in/i })).toBeVisible()

  // Signed-in student without a token: the no-token card with the portal link.
  await signIn(page, DEMO_STUDENT_EMAIL)
  await page.goto("/check-in")
  await expect(page.getByRole("heading", { name: /class check-in/i })).toBeVisible()
  await expect(page.getByRole("link", { name: /go to my portal/i })).toBeVisible()

  // A token that fails validation produces the explicit error text.
  await page.goto("/check-in?token=INVALID-PROBE-TOKEN")
  await expect(page.getByText(/invalid or expired code/i)).toBeVisible()
  await expect(page.getByRole("button", { name: /scan again/i })).toBeVisible()
  await expect(page.getByRole("heading", { name: /class check-in/i })).toBeVisible()
})

test("admin timetable page renders for authenticated admin", async ({ page }) => {
  await signIn(page, DEMO_ADMIN_EMAIL)
  await page.goto("/admin/timetable")
  // 20s: in dev mode this page SSR-compiles on first hit (~1s+); production
  // builds are unaffected. Prevents first-attempt timeouts in full-suite runs.
  // exact: the page also carries the "Suggest a timetable" card heading.
  await expect(page.getByRole("heading", { name: "Timetable", exact: true })).toBeVisible({ timeout: 20000 })
  // Slots grid once loaded, or the explicit empty state when none exist yet.
  await expect(
    page
      .getByText(/no slots yet for this selection/i)
      .or(page.locator("div.grid.gap-3"))
      .first()
  ).toBeVisible()
})

test("admissions lookup rejects unknown reference", async ({ page }) => {
  await page.goto("/apply")
  const trackForm = page.locator("form").filter({ hasText: /application #/i })
  await trackForm.getByLabel(/application #/i).fill("FAYA-APP-NOPE")
  await trackForm.getByLabel(/parent phone/i).fill("+971501234567")
  await trackForm.getByRole("button", { name: /check status/i }).click()

  // Inline not-found feedback (API answers 404 NOT_FOUND for unknown numbers).
  await expect(page.getByText(/no application matches this number and phone/i)).toBeVisible()
  await expect(page.getByText("FAYA-APP-NOPE")).toHaveCount(0)
})

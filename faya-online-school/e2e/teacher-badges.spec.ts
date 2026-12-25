import { test, expect } from "@playwright/test"

// C4 — badges: the teacher portal gains a badges card (give + take back for
// the students of their own classes), a hand-given badge NEEDS a reason, and
// the admin achievements screen keeps working with the required reason.
// English and Arabic, pressing the Award and Revoke buttons.

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

async function pick(page: import("@playwright/test").Page, trigger: import("@playwright/test").Locator, optionName: RegExp) {
  await trigger.click()
  await page.getByRole("option", { name: optionName }).first().click()
}

test("teacher awards and takes back a badge for their own student (English)", async ({ page }) => {
  await signIn(page, "teacher@faya.school", "/portal")
  const card = page.getByTestId("teacher-badges-card")
  await expect(card).toBeVisible()

  // Pick the first class, then its first student, then a manual badge.
  await pick(page, card.getByRole("combobox").nth(0), /.+/)
  await pick(page, card.getByRole("combobox").nth(1), /FAYA-STU-/)
  await pick(page, card.getByRole("combobox").nth(2), /Principal's award/)

  // The reason is required: the Award button stays disabled without one.
  await expect(card.getByTestId("teacher-badge-award")).toBeDisabled()
  await card.getByTestId("teacher-badge-reason").fill("Outstanding class project")
  await card.getByTestId("teacher-badge-award").click()

  // The shelf shows the badge with its reason; taking it back removes it.
  const shelf = card.getByTestId("teacher-badge-shelf")
  await expect(shelf.getByText("Principal's award")).toBeVisible({ timeout: 15_000 })
  await card.getByTestId("teacher-badge-revoke").click()
  await expect(shelf.getByText("Principal's award")).toHaveCount(0, { timeout: 15_000 })
})

test("معلم: منح وسام وسحبه لطالب من صفه (العربية)", async ({ page }) => {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await signIn(page, "teacher@faya.school", "/portal")
  const card = page.getByTestId("teacher-badges-card")
  await expect(card).toBeVisible()

  await pick(page, card.getByRole("combobox").nth(0), /.+/)
  await pick(page, card.getByRole("combobox").nth(1), /FAYA-STU-/)
  await pick(page, card.getByRole("combobox").nth(2), /جائزة المدير/)

  await expect(card.getByTestId("teacher-badge-award")).toBeDisabled()
  await card.getByTestId("teacher-badge-reason").fill("مشروع صف مميز")
  await card.getByTestId("teacher-badge-award").click()

  const shelfAr = card.getByTestId("teacher-badge-shelf")
  await expect(shelfAr.getByText("جائزة المدير")).toBeVisible({ timeout: 15_000 })
  await card.getByTestId("teacher-badge-revoke").click()
  await expect(shelfAr.getByText("جائزة المدير")).toHaveCount(0, { timeout: 15_000 })
})

test("admin award dialog requires a reason, in English and Arabic", async ({ page }) => {
  // English
  await signIn(page, "admin@faya.school", "/admin/achievements")
  await page.getByTestId("badge-award").click()
  const awardBox = page.getByTestId("badge-award-confirm")
  await expect(awardBox).toBeVisible({ timeout: 20_000 })
  await expect(awardBox).toBeDisabled()
  // Arabic
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await page.reload()
  await page.getByTestId("badge-award").click()
  const awardBoxAr = page.getByTestId("badge-award-confirm")
  await expect(awardBoxAr).toBeVisible({ timeout: 20_000 })
  await expect(awardBoxAr).toBeDisabled()
})

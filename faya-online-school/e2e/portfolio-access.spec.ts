import { test, expect } from "@playwright/test"

// C5 — the portfolio surfaces, in English and Arabic:
//  - the STUDENT adds their own work (title + note) from the portal card and
//    sees it in their portfolio,
//  - the TEACHER of the class comments on a portfolio item from the new
//    teacher portal card.

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

test("student adds their own work from the portal (English)", async ({ page }) => {
  await signIn(page, "student@faya.school", "/portal")
  const form = page.getByTestId("student-add-work")
  await expect(form).toBeVisible({ timeout: 20_000 })
  const title = `My science poster ${Date.now()}`
  await page.getByTestId("student-work-title").fill(title)
  await page.getByTestId("student-work-note").fill("A poster about the water cycle")
  await page.getByTestId("student-work-add").click()
  // The new work appears in the portfolio list.
  await expect(page.getByTestId("portfolio-list").getByText(title)).toBeVisible({ timeout: 15_000 })
})

test("طالب: يضيف عمله من البوابة (العربية)", async ({ page }) => {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await signIn(page, "student@faya.school", "/portal")
  const form = page.getByTestId("student-add-work")
  await expect(form).toBeVisible({ timeout: 20_000 })
  await expect(form.getByText("إضافة عمل")).toBeVisible()
  const title = `ملف عملي ${Date.now()}`
  await page.getByTestId("student-work-title").fill(title)
  await page.getByTestId("student-work-note").fill("عمل عن دورة الماء")
  await page.getByTestId("student-work-add").click()
  await expect(page.getByTestId("portfolio-list").getByText(title)).toBeVisible({ timeout: 15_000 })
})

test("teacher comments on a portfolio item from their portal (English)", async ({ page }) => {
  await signIn(page, "teacher@faya.school", "/portal")
  const card = page.getByTestId("teacher-portfolio-card")
  await expect(card).toBeVisible({ timeout: 20_000 })
  // Pick the first class and its first student.
  await card.getByRole("combobox").nth(0).click()
  await page.getByRole("option").first().click()
  await card.getByRole("combobox").nth(1).click()
  await page.getByRole("option").nth(1).click() // first real student (after the — placeholder)
  // Add one item as the teacher, then comment on it.
  await page.getByTestId("teacher-portfolio-title").fill(`Teacher note ${Date.now()}`)
  await page.getByTestId("teacher-portfolio-add").click()
  const items = page.getByTestId("teacher-portfolio-items")
  await expect(items.getByRole("button", { name: "Comment" }).first()).toBeVisible({ timeout: 15_000 })
  const firstComment = items.getByTestId(/teacher-portfolio-comment-/).first()
  await firstComment.fill("Very tidy work, well done")
  await items.getByRole("button", { name: "Comment" }).first().click()
  await expect(items.getByText("Very tidy work, well done").first()).toBeVisible({ timeout: 15_000 })
})

test("معلم: يعلق على ملف إنجاز طالبه (العربية)", async ({ page }) => {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await signIn(page, "teacher@faya.school", "/portal")
  const card = page.getByTestId("teacher-portfolio-card")
  await expect(card).toBeVisible({ timeout: 20_000 })
  await card.getByRole("combobox").nth(0).click()
  await page.getByRole("option").first().click()
  await card.getByRole("combobox").nth(1).click()
  await page.getByRole("option").nth(1).click()
  await page.getByTestId("teacher-portfolio-title").fill(`ملاحظة المعلم ${Date.now()}`)
  await page.getByTestId("teacher-portfolio-add").click()
  const items = page.getByTestId("teacher-portfolio-items")
  await expect(items.getByRole("button", { name: "تعليق" }).first()).toBeVisible({ timeout: 15_000 })
  const firstComment = items.getByTestId(/teacher-portfolio-comment-/).first()
  await firstComment.fill("عمل مرتب، أحسنت")
  await items.getByRole("button", { name: "تعليق" }).first().click()
  await expect(items.getByText("عمل مرتب، أحسنت").first()).toBeVisible({ timeout: 15_000 })
})

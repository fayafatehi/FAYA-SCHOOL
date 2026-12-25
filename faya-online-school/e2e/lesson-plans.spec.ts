import { test, expect } from "@playwright/test"

// C8 — lesson plans on the teacher portal. The teacher picks a class-subject,
// loads the draft (timetable slot + course lessons), fills goals and steps and
// saves; the plan appears in the saved list and can be opened again. EN + AR.

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

async function createPlan(page: import("@playwright/test").Page, goals: string, steps: string) {
  const card = page.getByTestId("teacher-lesson-plans")
  // One plan exists per class-subject-day: save for TOMORROW and clear any row
  // a previous attempt (or run) already saved for that day.
  const date = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  await card.getByTestId("lesson-plans-date").fill(date)
  const stale = card.getByTestId("lesson-plans-list").locator("li", { hasText: date })
  if (await stale.count()) {
    await stale.first().getByRole("button").last().click()
    await expect(stale.first()).toHaveCount(0)
  }
  await card.getByTestId("lesson-plans-class").click()
  await page.getByRole("option").first().click()
  await card.getByTestId("lesson-plans-draft").click()
  // The draft box appears with either the timetable slot or the no-slot note,
  // and the course lessons the plan builds on when the class has a course.
  await expect(card.getByTestId("lesson-plans-draft-info")).toBeVisible()
  await card.getByTestId("lesson-plans-goals").fill(goals)
  await card.getByTestId("lesson-plans-steps").fill(steps)
  await card.getByTestId("lesson-plans-save").click()
  await expect(card.getByText(/Plan saved|تم حفظ التحضير/)).toBeVisible()
  const stamp = goals.slice(0, 24)
  await expect(card.getByTestId("lesson-plans-list").getByText(stamp)).toBeVisible()
}

test("a teacher drafts and saves a lesson plan (English)", async ({ page }) => {
  await signIn(page, "teacher@faya.school", "/portal")
  const stamp = `C8 plan ${Date.now()} — revise place value with base-ten blocks`
  await createPlan(page, stamp, "1. Warm-up 2. Guided practice 3. Exit ticket")
  // The saved plan opens again for editing.
  const card = page.getByTestId("teacher-lesson-plans")
  await card.getByTestId("lesson-plans-list").getByRole("button").first().click()
  await expect(card.getByTestId("lesson-plans-goals")).toHaveValue(new RegExp(stamp.slice(0, 16)))
})

test("المعلم يحضّر الدرس من الجدول ودروس المساق (العربية)", async ({ page }) => {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await signIn(page, "teacher@faya.school", "/portal")
  const card = page.getByTestId("teacher-lesson-plans")
  await expect(page.getByText("تحضير الدروس").first()).toBeVisible()
  const stamp = `خطة C8 ${Date.now()} — مراجعة القيمة المنزلية`
  await createPlan(page, stamp, "١. التمهيد ٢. التدريب الموجّه ٣. تذكرة الخروج")
  await expect(card.getByTestId("lesson-plans-list").getByText(stamp.slice(0, 20))).toBeVisible()
})

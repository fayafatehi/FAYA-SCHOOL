import { test, expect } from "@playwright/test"

// C1 — the timetable suggestion Save flow on the admin screen, in English and
// Arabic:
//  - suggest returns room: null and the save posts the slots back exactly as
//    they came — save must succeed (it used to answer 422, so the Save button
//    never worked),
//  - when some lessons could not be placed, saving asks staff to confirm how
//    many will be missing before the timetable is replaced.
//
// The lessons-per-week boxes are filled with 5 on purpose: 6 subjects × 5 is
// far more than the default 3 periods × 5 days, so the suggestion always has
// unplaced lessons and the confirmation always appears.

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  // The login form is bilingual: /login renders in the faya_locale language.
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

async function suggestForFirstClass(page: import("@playwright/test").Page, className: RegExp) {
  const card = page.getByTestId("timetable-suggest")
  await expect(card).toBeVisible()
  await card.getByRole("button", { name: className }).first().click()
  // The lessons-per-week boxes appear once a class is chosen; force unplaced
  // lessons by asking for 5 lessons for every subject.
  const lessonsInputs = card.locator('input[type="number"]')
  await expect(lessonsInputs.first()).toBeVisible()
  const count = await lessonsInputs.count()
  expect(count).toBeGreaterThan(0)
  for (let i = 0; i < count; i++) {
    await lessonsInputs.nth(i).fill("5")
  }
  await card.getByRole("button", { name: /Suggest|اقترح/, exact: true }).click()
  await expect(page.getByTestId("timetable-suggestion")).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId("timetable-unplaced")).toBeVisible()
  return card
}

test("admin saves a suggestion in English, confirming the missing lessons", async ({ page }) => {
  await signIn(page, "admin@faya.school", "/admin/timetable")
  await expect(page.getByRole("heading", { name: "Timetable", exact: true })).toBeVisible({ timeout: 20_000 })

  const card = await suggestForFirstClass(page, /Grade 1 - A/)

  // Save asks staff how many lessons will be missing.
  await card.getByRole("button", { name: "Save suggestion" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText("Some lessons could not be placed")).toBeVisible()
  await expect(dialog.getByText(/without \d+ lesson/)).toBeVisible()

  // Confirming replaces the timetable — this used to answer 422 (room: null
  // refused) and never saved at all.
  await dialog.getByRole("button", { name: "Save suggestion" }).click()
  await expect(page.getByText(/Timetable saved/)).toBeVisible({ timeout: 20_000 })
})

test("admin saves a suggestion in Arabic, confirming the missing lessons", async ({ page }) => {
  // faya_locale cookie drives the server-rendered dictionary and <html dir>
  // (same approach as enrol-guardian-choice.spec.ts / parent-two-children.spec.ts).
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await signIn(page, "admin@faya.school", "/admin/timetable")
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl")
  await expect(page.getByRole("heading", { name: "الجدول الأسبوعي" })).toBeVisible({ timeout: 20_000 })

  const card = await suggestForFirstClass(page, /الصف 1 - أ/)

  await card.getByRole("button", { name: "حفظ المقترح" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText("بعض الحصص لم يُعثر لها على مكان")).toBeVisible()
  await expect(dialog.getByText(/بدون \d+ حصة/)).toBeVisible()

  await dialog.getByRole("button", { name: "حفظ المقترح" }).click()
  await expect(page.getByText(/تم حفظ الجدول/)).toBeVisible({ timeout: 20_000 })
})

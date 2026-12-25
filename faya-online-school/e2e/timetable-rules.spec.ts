import { test, expect } from "@playwright/test"

// C2 — timetable rules on the admin screen, in English and Arabic:
//  - each subject has a room box prefilled from its present lessons, and the
//    room survives saving (saving used to erase every room),
//  - 0 lessons a week means 0, an empty box means the default,
//  - "Add a time" adds the NEXT free time (not 11:00 again),
//  - overlapping or repeated lesson times are refused on the spot.
//
// Grade 3 - A is used so the C1 spec's saves of Grade 1 - A cannot interfere.

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

async function openSuggestFor(page: import("@playwright/test").Page, className: RegExp) {
  const card = page.getByTestId("timetable-suggest")
  await expect(card).toBeVisible()
  await card.getByRole("button", { name: className }).first().click()
  await expect(card.locator('input[type="number"]').first()).toBeVisible({ timeout: 20_000 })
  return card
}

// Saves, confirming the missing-lessons dialog when the suggestion could not
// place everything.
async function saveSuggestion(page: import("@playwright/test").Page, card: ReturnType<Page["getByTestId"]>, saveName: RegExp) {
  await card.getByRole("button", { name: saveName }).click()
  const dialog = page.getByRole("dialog")
  try {
    await dialog.waitFor({ state: "visible", timeout: 4000 })
    await dialog.getByRole("button", { name: saveName }).click()
  } catch {
    // Everything placed — no confirmation needed.
  }
}

type Page = import("@playwright/test").Page

test("timetable rooms survive, 0 means 0, next free time, overlap refused (English)", async ({ page }) => {
  await signIn(page, "admin@faya.school", "/admin/timetable")
  await expect(page.getByRole("heading", { name: "Timetable", exact: true })).toBeVisible({ timeout: 20_000 })
  const card = await openSuggestFor(page, /Grade 3 - A/)

  // Room boxes are prefilled from the subject's present lessons.
  const roomBoxes = card.getByLabel(/^Room: /)
  await expect(roomBoxes.nth(3)).toHaveValue(/R-3A|LAB-9/, { timeout: 15_000 })

  // "Add a time" adds the next free time after 09:50-10:35, not 11:00 again.
  await card.getByRole("button", { name: "Add a time" }).click()
  await expect(page.getByLabel("Lesson times 4 — Start")).toHaveValue("10:45")

  // Overlapping lesson times are refused before any request.
  await page.getByLabel("Lesson times 2 — Start").fill("08:00")
  await card.getByRole("button", { name: "Suggest", exact: true }).click()
  await expect(page.getByText(/overlap or repeat/i)).toBeVisible()
  await expect(page.getByTestId("timetable-suggestion")).toHaveCount(0)

  // Restore the time; Arabic 0 lessons, Mathematics 3, Mathematics room LAB-9.
  await page.getByLabel("Lesson times 2 — Start").fill("08:55")
  const lessons = card.locator('input[type="number"]')
  await lessons.nth(0).fill("0")
  await lessons.nth(3).fill("3")
  await card.getByLabel("Room: Mathematics").fill("LAB-9")
  await card.getByRole("button", { name: "Suggest", exact: true }).click()
  const suggestion = page.getByTestId("timetable-suggestion")
  await expect(suggestion).toBeVisible({ timeout: 20_000 })

  // 0 lessons a week means 0 — no Arabic slot in the suggestion — while
  // Mathematics keeps its lessons.
  await expect(suggestion.getByTestId("suggested-slot").filter({ hasText: "Arabic" })).toHaveCount(0)
  expect(await suggestion.getByTestId("suggested-slot").filter({ hasText: "Mathematics" }).count()).toBeGreaterThanOrEqual(1)

  await saveSuggestion(page, card, /Save suggestion/)
  await expect(page.getByText(/Timetable saved/)).toBeVisible({ timeout: 20_000 })

  // The room survived the save: reloading and reopening the suggest card
  // prefills Mathematics' room box with LAB-9.
  await page.reload()
  const card2 = await openSuggestFor(page, /Grade 3 - A/)
  await expect(card2.getByLabel("Room: Mathematics")).toHaveValue("LAB-9", { timeout: 15_000 })
})

test("الجداول: القاعات تبقى، صفر يعني صفر، الوقت التالي، ورفض التداخل (العربية)", async ({ page }) => {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await signIn(page, "admin@faya.school", "/admin/timetable")
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl")
  await expect(page.getByRole("heading", { name: "الجدول الأسبوعي" })).toBeVisible({ timeout: 20_000 })
  const card = await openSuggestFor(page, /الصف 3 - أ/)

  const roomBoxes = card.getByLabel(/^القاعة: /)
  await expect(roomBoxes.nth(3)).toHaveValue(/R-3A|LAB-9/, { timeout: 15_000 })

  await card.getByRole("button", { name: "إضافة وقت" }).click()
  await expect(page.getByLabel("أوقات الحصص 4 — البداية")).toHaveValue("10:45")

  await page.getByLabel("أوقات الحصص 2 — البداية").fill("08:00")
  await card.getByRole("button", { name: "اقترح", exact: true }).click()
  await expect(page.getByText(/تتداخل أو تتكرر/)).toBeVisible()
  await expect(page.getByTestId("timetable-suggestion")).toHaveCount(0)

  await page.getByLabel("أوقات الحصص 2 — البداية").fill("08:55")
  const lessons = card.locator('input[type="number"]')
  await lessons.nth(0).fill("0")
  await card.getByLabel("القاعة: الرياضيات").fill("R-AR-9")
  await card.getByRole("button", { name: "اقترح", exact: true }).click()
  const suggestion = page.getByTestId("timetable-suggestion")
  await expect(suggestion).toBeVisible({ timeout: 20_000 })

  await expect(suggestion.getByTestId("suggested-slot").filter({ hasText: "اللغة العربية" })).toHaveCount(0)
  expect(await suggestion.getByTestId("suggested-slot").filter({ hasText: "الرياضيات" }).count()).toBeGreaterThanOrEqual(1)

  await saveSuggestion(page, card, /حفظ المقترح/)
  await expect(page.getByText(/تم حفظ الجدول/)).toBeVisible({ timeout: 20_000 })

  await page.reload()
  const card2 = await openSuggestFor(page, /الصف 3 - أ/)
  await expect(card2.getByLabel("القاعة: الرياضيات")).toHaveValue("R-AR-9", { timeout: 15_000 })
})

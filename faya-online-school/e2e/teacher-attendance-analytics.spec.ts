import { test, expect } from "@playwright/test"

// C3 — attendance analytics screens in English and Arabic:
//  - the TEACHER portal gains the analytics card (teachers cannot open
//    /admin): its main button "Show" loads the analytics for the teacher's
//    own classes,
//  - the admin analytics tab on /admin/attendance still loads the same way.
//
// The seeded teacher teaches classes; the demo school's attendance is
// whatever the seed left — the card must render with data or an honest
// "no data", never an error.

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

test("teacher portal shows attendance analytics for their own classes (English)", async ({ page }) => {
  await signIn(page, "teacher@faya.school", "/portal")
  const card = page.getByTestId("teacher-attendance-analytics")
  await expect(card).toBeVisible()
  await expect(card.getByText("Attendance analytics")).toBeVisible()
  // The main button loads the analytics.
  await card.getByTestId("teacher-attendance-load").click()
  await expect(card.getByText(/Sessions counted/i)).toBeVisible({ timeout: 20_000 })
  // The class table rendered (data or the honest no-data cells).
  await expect(card.locator("table")).toBeVisible()
})

test("معلم: تحليلات الحضور في بوابة المعلم (العربية)", async ({ page }) => {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await signIn(page, "teacher@faya.school", "/portal")
  const card = page.getByTestId("teacher-attendance-analytics")
  await expect(card).toBeVisible()
  await expect(card.getByText("تحليلات الحضور والغياب")).toBeVisible()
  await card.getByTestId("teacher-attendance-load").click()
  await expect(card.getByText(/الحصص المحسوبة/)).toBeVisible({ timeout: 20_000 })
  await expect(card.locator("table")).toBeVisible()
})

test("admin analytics tab still loads in English and Arabic", async ({ page }) => {
  // English
  await signIn(page, "admin@faya.school", "/admin/attendance")
  await page.getByRole("tab", { name: /Analytics/i }).click()
  const panel = page.getByTestId("attendance-analytics")
  await expect(panel).toBeVisible()
  await panel.getByRole("button", { name: "Show" }).click()
  await expect(panel.getByText(/Sessions counted/i)).toBeVisible({ timeout: 20_000 })
  // Arabic
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await page.reload()
  await page.getByRole("tab", { name: /التحليلات|تحليل/ }).click()
  const panelAr = page.getByTestId("attendance-analytics")
  await expect(panelAr).toBeVisible()
  await panelAr.getByRole("button", { name: "عرض" }).click()
  await expect(panelAr.getByText(/الحصص المحسوبة/)).toBeVisible({ timeout: 20_000 })
})

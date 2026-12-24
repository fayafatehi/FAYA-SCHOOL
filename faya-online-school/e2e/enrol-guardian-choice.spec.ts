import { test, expect, type APIRequestContext, type Page } from "@playwright/test"
import { PrismaClient } from "@prisma/client"

// R1 + R8.6 — the enrolment box when a guardian with the same phone already
// exists. Staff see the application's parent details, the matching guardian
// (name, relationship, children, login), what "same person" would leave
// unsaved, must choose the relationship for a new guardian (nothing chosen at
// first), and nobody is linked automatically. The same journey runs in
// English and in Arabic.
//
// Fixture (prisma, one application per test): an admission application whose
// parent phone equals the demo parent guardian's phone, so the box shows
// exactly one match. The staff API moves it NEW → UNDER_REVIEW → APPROVED.
// Everything created here is removed again (inline + safety net in afterAll).

const DEMO_PASSWORD = "Faya@2026"
const db = new PrismaClient()

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL((url) => url.pathname.startsWith(next), { timeout: 45_000 })
}

async function adminApi(request: APIRequestContext) {
  const login = await request.post("/api/v1/auth/login", {
    data: { email: "admin@faya.school", password: DEMO_PASSWORD },
  })
  expect(login.ok()).toBeTruthy()
}

/** Remove every row this spec may have created (idempotent). */
async function cleanup() {
  const students = await db.student.findMany({ where: { fullName: { startsWith: "E2E Enrol Child" } }, select: { id: true } })
  for (const s of students) {
    await db.studentGuardian.deleteMany({ where: { studentId: s.id } })
    await db.enrollment.deleteMany({ where: { studentId: s.id } })
    await db.student.delete({ where: { id: s.id } })
  }
  await db.guardian.deleteMany({ where: { fullName: { startsWith: "E2E Same-Phone Parent" } } })
  await db.admissionApplication.deleteMany({ where: { applicationNo: { startsWith: "E2E-" } } })
}

test.afterAll(async () => {
  await cleanup()
  await db.$disconnect()
})

/** The enrolment journey, once per locale, with its own application. */
async function enrolJourney(page: Page, request: APIRequestContext, ar: boolean) {
  const run = `E2E-${Date.now()}-${ar ? "ar" : "en"}`
  const childName = `E2E Enrol Child ${Date.now()}-${ar ? "ar" : "en"}`
  const childNameAr = `طالب التسجيل ${Date.now()}`
  const parentName = `E2E Same-Phone Parent ${Date.now()}-${ar ? "ar" : "en"}`
  const parentEmail = `e2e-same-phone-${run}@example.com`

  const school = await db.school.findFirstOrThrow()
  const demoGuardian = await db.guardian.findFirstOrThrow({
    where: { user: { email: "parent@faya.school" } },
    select: { id: true, phone: true, fullName: true, fullNameAr: true },
  })
  const app = await db.admissionApplication.create({
    data: {
      schoolId: school.id,
      applicationNo: run,
      fullName: childName,
      fullNameAr: childNameAr,
      gender: "MALE",
      dateOfBirth: new Date("2019-03-01"),
      parentName,
      parentPhone: demoGuardian.phone,
      parentEmail,
      status: "NEW",
    },
  })

  try {
    await adminApi(request)

    // Move the application to APPROVED through the real lifecycle.
    for (const status of ["UNDER_REVIEW", "APPROVED"]) {
      const patch = await request.patch(`/api/v1/admissions/${app.id}`, { data: { status } })
      expect(patch.ok()).toBeTruthy()
    }

    const t = (en: string, arabic: string) => (ar ? arabic : en)

    await signIn(page, "admin@faya.school", "/admin/admissions")
    // The application row: Enroll opens the box.
    const row = page.locator("tr", { hasText: run })
    await expect(row).toBeVisible({ timeout: 30_000 })
    await row.getByRole("button", { name: t("Enroll", "تسجيل الطالب") }).click()
    const dialog = page.getByRole("dialog")

    // The application's parent is shown: name, phone, email.
    const parentBox = dialog.getByTestId("application-parent")
    await expect(parentBox).toContainText(parentName)
    await expect(parentBox).toContainText(parentEmail)

    // Exactly one match: the demo parent guardian, shown with relationship
    // and children. (The radio lives inside a <label>; a bare text locator
    // would also hit the "a guardian with this phone already exists" hint.)
    const sameLabel = dialog.locator("label", { hasText: t("Same person", "الشخص نفسه") })
    await expect(sameLabel).toBeVisible()
    await expect(dialog.getByText(ar ? (demoGuardian.fullNameAr ?? "Khalid Mohammed") : demoGuardian.fullName)).toBeVisible()
    // Picking "same person" says what will not be saved (the application email).
    await sameLabel.click()
    await expect(dialog.getByTestId("guardian-not-saved")).toContainText(parentEmail)

    // New guardian: the relationship is required, nothing chosen at first,
    // and Enrol stays disabled until staff pick one.
    await dialog.locator("label", { hasText: t("New guardian", "ولي أمر جديد") }).click()
    const relationship = dialog.getByTestId("guardian-relationship")
    await expect(relationship).toContainText(t("Choose the relationship", "اختر صلة القرابة"))
    const enrolButton = dialog.getByRole("button", { name: t("Enroll", "تسجيل الطالب") })
    await expect(enrolButton).toBeDisabled()
    await relationship.click()
    await page.getByRole("option", { name: t("Mother", "الأم") }).click()
    await expect(enrolButton).toBeEnabled()

    // Class (first combobox in the form) — Grade 1 - A.
    const classSelect = dialog.getByRole("combobox").first()
    await classSelect.click()
    await page.getByRole("option", { name: t("Grade 1 - A", "الصف 1 - أ") }).click()

    await enrolButton.click()
    await expect(dialog).toHaveCount(0, { timeout: 45_000 })

    // Nobody was linked automatically: the student has exactly one guardian —
    // the NEW one (relationship MOTHER, the application's phone) — and never
    // the demo parent's guardian.
    const student = await db.student.findFirstOrThrow({ where: { fullName: childName }, select: { id: true } })
    const links = await db.studentGuardian.findMany({ where: { studentId: student.id }, include: { guardian: true } })
    expect(links).toHaveLength(1)
    expect(links[0].guardianId).not.toBe(demoGuardian.id)
    expect(links[0].guardian.relationship).toBe("MOTHER")
    expect(links[0].guardian.phone).toBe(demoGuardian.phone)
    expect(links[0].guardian.email).toBe(parentEmail)
  } finally {
    // Remove this test's rows immediately so the next locale starts clean.
    await db.studentGuardian.deleteMany({ where: { guardian: { fullName: { startsWith: "E2E Same-Phone Parent" } } } })
    const students = await db.student.findMany({ where: { fullName: childName }, select: { id: true } })
    for (const s of students) {
      await db.enrollment.deleteMany({ where: { studentId: s.id } })
      await db.student.delete({ where: { id: s.id } })
    }
    await db.guardian.deleteMany({ where: { fullName: { startsWith: "E2E Same-Phone Parent" } } })
    await db.admissionApplication.deleteMany({ where: { id: app.id } })
  }
}

test("enrolment box offers the same-phone guardian choice (English)", async ({ page, request }) => {
  await enrolJourney(page, request, false)
})

test("enrolment box offers the same-phone guardian choice (Arabic)", async ({ page, request }) => {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await enrolJourney(page, request, true)
})

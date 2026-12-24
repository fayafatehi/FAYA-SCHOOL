import { test, expect, type APIRequestContext, type Page } from "@playwright/test"
import { PrismaClient } from "@prisma/client"

// Task 7 — the Manual review list in promotion. A student with no attendance
// records is never promoted or held back automatically: the preview lists
// them under "Manual review", staff decide each one, and the choice is
// applied on commit. The same journey runs in English and in Arabic (the
// faya_locale cookie drives the server-rendered locale).
//
// Fixture: the seed has ONE academic year and attendance records for every
// active student, so this spec builds an isolated promotion scenario — a
// target year with one class, an empty source class in the active year, and
// a student with no attendance, enrolled through the students API. The
// database URL comes from the environment (the demo dev database the dev
// server also runs on). Everything is removed again in afterAll.

const DEMO_PASSWORD = "Faya@2026"
const db = new PrismaClient()

const RUN = Date.now()
const YEAR_NAME = `FAYA-E2E Promo ${RUN}`
const CHILD_EN = `E2E Promo Child ${RUN}`
const CHILD_AR = `طالب الترحيل ${RUN}`
const SOURCE_CLASS_EN = "Grade 1 - E2E"
const SOURCE_CLASS_AR = "الصف 1 - E2E"
const TARGET_CLASS_EN = "Grade 2 - E2E"

let sourceClassId = ""
let targetClassId = ""
let targetYearId = ""
let activeYearId = ""
let studentId = ""
const createdStudentIds: string[] = []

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

test.beforeAll(async () => {
  // Grade levels 1 and 2 for the source and target classes.
  const [level1, level2] = await Promise.all([
    db.gradeLevel.findFirstOrThrow({ where: { level: 1 } }),
    db.gradeLevel.findFirstOrThrow({ where: { level: 2 } }),
  ])
  const activeYear = await db.academicYear.findFirstOrThrow({ where: { isActive: true } })
  activeYearId = activeYear.id
  const school = await db.school.findFirstOrThrow()

  const targetYear = await db.academicYear.create({
    data: {
      schoolId: school.id,
      name: YEAR_NAME,
      nameAr: YEAR_NAME,
      startDate: new Date(activeYear.endDate.getTime() + 86_400_000),
      endDate: new Date(activeYear.endDate.getTime() + 365 * 86_400_000),
      isActive: false,
    },
  })
  targetYearId = targetYear.id
  const targetClass = await db.classRoom.create({
    data: {
      schoolId: school.id,
      academicYearId: targetYearId,
      gradeLevelId: level2.id,
      name: TARGET_CLASS_EN,
      nameAr: "الصف 2 - E2E",
      section: "E2E",
      capacity: 30,
    },
  })
  targetClassId = targetClass.id
  const sourceClass = await db.classRoom.create({
    data: {
      schoolId: school.id,
      academicYearId: activeYear.id,
      gradeLevelId: level1.id,
      name: SOURCE_CLASS_EN,
      nameAr: SOURCE_CLASS_AR,
      section: "E2E",
      capacity: 30,
    },
  })
  sourceClassId = sourceClass.id
})

test.afterAll(async () => {
  // Remove the fixture in reverse dependency order, and restore anyone the
  // run may have promoted into the fixture classes (the staff mapping is
  // supposed to leave their classes unmapped — this undo keeps the demo
  // data intact even if that ever changes).
  const stray = await db.enrollment.findMany({
    where: { classRoomId: { in: [sourceClassId, targetClassId].filter(Boolean) } },
    select: { studentId: true },
  })
  for (const row of stray) {
    const src = await db.enrollment.findFirst({ where: { studentId: row.studentId, academicYearId: activeYearId } })
    if (src && src.status !== "ACTIVE") {
      await db.enrollment.update({ where: { id: src.id }, data: { status: "ACTIVE" } })
    }
    if (src) {
      await db.student.update({ where: { id: row.studentId }, data: { currentClassRoomId: src.classRoomId } })
    }
    await db.enrollment.deleteMany({ where: { studentId: row.studentId, academicYearId: targetYearId } })
  }
  const byId = await db.student.findMany({
    where: { OR: [{ id: { in: createdStudentIds } }, { fullName: { startsWith: "E2E Promo Child" } }, { fullName: { startsWith: "طالب الترحيل" } }] },
    select: { id: true },
  })
  for (const s of byId) {
    await db.enrollment.deleteMany({ where: { studentId: s.id } })
    await db.student.delete({ where: { id: s.id } })
  }
  await db.classRoom.deleteMany({ where: { id: { in: [sourceClassId, targetClassId].filter(Boolean) } } })
  if (targetYearId) await db.academicYear.deleteMany({ where: { id: targetYearId } })
  await db.$disconnect()
})

/** The promotion dialog journey, once per locale. */
async function promotionJourney(page: Page, request: APIRequestContext, ar: boolean) {
  await adminApi(request)

  // Fresh student with no attendance, enrolled in the isolated source class.
  const created = await request.post("/api/v1/students", {
    data: {
      fullName: ar ? `${CHILD_AR}` : CHILD_EN,
      fullNameAr: CHILD_AR,
      gender: "MALE",
      dateOfBirth: "2019-01-01",
      classRoomId: sourceClassId,
    },
  })
  expect(created.status()).toBe(201)
  studentId = (await created.json()).data.id
  createdStudentIds.push(studentId)

  await signIn(page, "admin@faya.school", "/admin/students")
  await page.getByRole("button", { name: ar ? "ترحيل الطلاب" : "Promote students" }).click()
  const dialog = page.getByRole("dialog")

  // Pick the fixture year as the target. The source year is the active one
  // (preselected); the target combobox is the second one in the dialog.
  const comboboxes = dialog.getByRole("combobox")
  await comboboxes.nth(1).click()
  await page.getByRole("option", { name: YEAR_NAME }).click()

  // Suggestions map both level-1 classes to the level-2 target class. Keep
  // only the isolated source class mapped, so the commit can touch nobody
  // else: set Grade 1 - A to None.
  const grade1Row = dialog.locator("div.flex.items-center.gap-2", { hasText: ar ? "الصف 1 - أ" : "Grade 1 - A" })
  await grade1Row.getByRole("combobox").click()
  await page.getByRole("option", { name: ar ? "بدون" : "None" }).click()

  await dialog.getByRole("button", { name: ar ? "معاينة" : "Preview" }).click()

  // The Manual review list holds exactly the no-attendance student.
  const review = dialog.getByTestId("manual-review")
  await expect(review).toBeVisible({ timeout: 30_000 })
  await expect(review.getByText(ar ? "مراجعة يدوية" : "Manual review")).toBeVisible()
  await expect(review.getByText(ar ? CHILD_AR : CHILD_EN)).toBeVisible()
  // The fixture student is the only one with no attendance records.
  await expect(review.getByRole("listitem")).toHaveCount(1)

  // Decide: promote this one, then commit. Guard: nobody else is mapped, so
  // no other student carries a Promote badge — the commit may only touch the
  // fixture student.
  await review.getByRole("combobox").click()
  await page.getByRole("option", { name: ar ? "ترحيل" : "Promote", exact: true }).click()
  await expect(dialog.locator("[data-slot='badge']").filter({ hasText: ar ? "ترحيل" : "Promote" })).toHaveCount(0)
  await dialog.getByRole("button", { name: ar ? "تنفيذ الترحيل" : "Apply promotion" }).click()
  await expect(dialog).toHaveCount(0, { timeout: 30_000 })

  // The promoted student is now enrolled in the target-year class.
  const enrollments = await request.get(`/api/v1/students/${studentId}`).then((r) => r.json())
  const rows = enrollments.data.enrollments ?? []
  expect(rows.some((e: { classRoomId: string }) => e.classRoomId === targetClassId), "student promoted into the fixture target class").toBe(true)
}

test("manual review list: staff decide a student with no attendance (English)", async ({ page, request }) => {
  await promotionJourney(page, request, false)
})

test("manual review list: staff decide a student with no attendance (Arabic)", async ({ page, request }) => {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await promotionJourney(page, request, true)
})

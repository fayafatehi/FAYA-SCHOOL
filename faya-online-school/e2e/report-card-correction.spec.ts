import { test, expect, type APIRequestContext, type Page } from "@playwright/test"
import { PrismaClient } from "@prisma/client"

// R2 / R8 — a correction to a published report card. The published card is
// locked; staff issue a new version with a required reason, see the old and
// the recalculated values side by side before confirming, keep the comment,
// and the card then shows the new version number with its date. The same
// journey runs in English and in Arabic.
//
// Fixture: publishing is permanent (published cards stay published), so each
// run builds its own student in the seed class with grade records (Grade 7 -
// A, Term 1) via the students and grades APIs, generates its card, and
// removes everything again afterwards. The database URL comes from the
// environment (the demo dev database the dev server also runs on).

const DEMO_PASSWORD = "Faya@2026"
const db = new PrismaClient()

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL((url) => url.pathname.startsWith(next), { timeout: 45_000 })
}

async function academicApi(request: APIRequestContext) {
  const login = await request.post("/api/v1/auth/login", {
    data: { email: "academic@faya.school", password: DEMO_PASSWORD },
  })
  expect(login.ok()).toBeTruthy()
}

/** Remove every row this spec may have created (idempotent). */
async function cleanup() {
  const students = await db.student.findMany({ where: { fullName: { startsWith: "E2E Card Child" } }, select: { id: true } })
  for (const s of students) {
    const cards = await db.reportCard.findMany({ where: { studentId: s.id }, select: { id: true } })
    for (const c of cards) await db.reportCardVersion.deleteMany({ where: { cardId: c.id } })
    await db.reportCard.deleteMany({ where: { studentId: s.id } })
    await db.gradeRecord.deleteMany({ where: { studentId: s.id } })
    await db.enrollment.deleteMany({ where: { studentId: s.id } })
    await db.student.delete({ where: { id: s.id } })
  }
}

test.afterAll(async () => {
  await cleanup()
  await db.$disconnect()
})

/** The correction journey, once per locale, with its own student. */
async function correctionJourney(page: Page, request: APIRequestContext, ar: boolean) {
  const run = `${Date.now()}-${ar ? "ar" : "en"}`
  const childName = `E2E Card Child ${run}`
  const childNameAr = `طالب البطاقة ${Date.now()}`

  try {
    await academicApi(request)
    const t = (en: string, arabic: string) => (ar ? arabic : en)

    // Term 1 + Grade 7 - A (the seed class with grade records) + one subject.
    const classes = (await request.get("/api/v1/classes").then((r) => r.json())).data
    const classList = Array.isArray(classes) ? classes : classes?.items ?? []
    const gradeClass = classList.find((c: { name: string }) => c.name === "Grade 7 - A")
    expect(gradeClass, "seed class Grade 7 - A").toBeTruthy()
    const terms = (await request.get("/api/v1/terms").then((r) => r.json())).data
    const termList = Array.isArray(terms) ? terms : terms?.items ?? []
    const term = termList.find((x: { name: string }) => x.name.startsWith("Term 1")) ?? termList[0]
    expect(gradeClass.classSubjects?.length ?? 0).toBeGreaterThan(0)
    const classSubjectId = gradeClass.classSubjects[0].id as string

    // The run's own student (students:create is admin-only), then the
    // academic manager (grades:manage) for the grade and the card work.
    const adminLogin = await request.post("/api/v1/auth/login", {
      data: { email: "admin@faya.school", password: DEMO_PASSWORD },
    })
    expect(adminLogin.ok()).toBeTruthy()
    const created = await request.post("/api/v1/students", {
      data: { fullName: childName, fullNameAr: childNameAr, gender: "MALE", dateOfBirth: "2012-01-01", classRoomId: gradeClass.id },
    })
    expect(created.status()).toBe(201)
    const studentId = (await created.json()).data.id

    await academicApi(request)
    const graded = await request.post("/api/v1/grades", {
      data: {
        termId: term.id,
        classSubjectId,
        type: "QUIZ",
        items: [{ studentId, score: 88 }],
      },
    })
    expect(graded.ok()).toBeTruthy()

    // Generate the cards (idempotent), then run the correction in the UI.
    const gen = await request.post("/api/v1/report-cards/generate", {
      data: { termId: term.id, classRoomId: gradeClass.id },
    })
    expect(gen.ok()).toBeTruthy()

    await signIn(page, "academic@faya.school", "/admin/lms")
    await page.getByRole("tab", { name: t("Report cards", "شهادات الدرجات") }).click()
    const panel = page.getByTestId("lms-report-cards")

    // Select Term 1 (the tab defaults to the NEWEST term), the class and the
    // student.
    await panel.getByRole("combobox").nth(0).click()
    await page.getByRole("option", { name: t("Term 1", "الدور الأول") }).click()
    await panel.getByRole("combobox").nth(1).click()
    await page.getByRole("option", { name: t("Grade 7 - A", "الصف 7 - أ") }).click()
    await panel.getByRole("combobox").nth(2).click()
    await page.getByRole("option", { name: childName }).click()

    // Unpublished: the Publish action. Publishing records version 1 and locks.
    await panel.getByRole("button", { name: t("Publish", "نشر") }).click()
    await expect(panel.getByTestId("card-locked")).toBeVisible({ timeout: 30_000 })
    await expect(panel.getByTestId("card-version")).toContainText(t("Version 1", "النسخة 1"))

    // The correction: old vs new preview, required reason, kept comment.
    await panel.getByTestId("new-version").click()
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByTestId("version-preview")).toBeVisible({ timeout: 30_000 })
    const issue = dialog.getByTestId("issue-version")
    await expect(issue).toBeDisabled()
    await dialog.locator("#rc-version-reason").fill(t("Correction after e2e check", "تصحيح بعد تحقق الاختبار"))
    await expect(issue).toBeEnabled()
    await issue.click()
    await expect(dialog).toHaveCount(0, { timeout: 30_000 })

    // The card now shows the new version number with its date, and the
    // history holds both versions with their reasons.
    await expect(panel.getByTestId("card-version")).toContainText(t("Version 2", "النسخة 2"), { timeout: 30_000 })
    const history = panel.getByTestId("card-versions")
    await expect(history).toContainText(t("Correction after e2e check", "تصحيح بعد تحقق الاختبار"))
    await expect(history).toContainText("v1")
    await expect(history).toContainText("v2")
  } finally {
    await cleanup()
  }
}

test("a published card is corrected with a new version (English)", async ({ page, request }) => {
  await correctionJourney(page, request, false)
})

test("a published card is corrected with a new version (Arabic)", async ({ page, request }) => {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await correctionJourney(page, request, true)
})

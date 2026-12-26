import { test, expect, type APIRequestContext, type Page } from "@playwright/test"

// M5 — changing only the text of a homework submission must keep the
// handed-in file, on the website, in English AND in Arabic. Fixture: the same
// idempotent "P9 Integration Assignment" the homework-file spec creates.
// The server stores uploads under generated names (sub-*.txt) and keeps only
// the pointer, so "the file is still there" means: the same stored file name
// before and after the text-only change.

const DEMO_PASSWORD = "Faya@2026"
const FILE_TEXT = "My homework answer for the file keep test."
const ASSIGNMENT_TITLE = "P9 Integration Assignment"
const FILE_NAME = "keep-me.txt"
const TITLE_PATTERN = /P9 Integration Assignment|واجب تكامل FAYA/

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
}

/** Create the fixture assignment as teacher@faya.school (own class+subject). */
async function ensureFixtureAssignment(page: Page, request: APIRequestContext) {
  await page.waitForURL((url) => url.pathname === "/portal", { timeout: 45_000 })
  const summary = await page.evaluate(async () => {
    const r = await fetch("/api/v1/portal/summary")
    return r.json()
  })
  const classRoomId: string | undefined = summary?.data?.classRoom?.id
  expect(classRoomId, "student has an active class").toBeTruthy()

  const adminLogin = await request.post("/api/v1/auth/login", {
    data: { email: "admin@faya.school", password: DEMO_PASSWORD },
  })
  expect(adminLogin.ok()).toBeTruthy()
  const staffBody = await request.get("/api/v1/staff?teachers=1").then((r) => r.json())
  const staffItems = staffBody?.data?.items ?? []
  const teacher = staffItems.find((e: { email: string | null }) => e.email === "teacher@faya.school")
  expect(teacher, "seeded teacher employee profile").toBeTruthy()

  const classesBody = await request.get("/api/v1/classes").then((r) => r.json())
  const classes = Array.isArray(classesBody?.data) ? classesBody.data : classesBody?.data?.items ?? []
  const cls = classes.find((c: { id: string }) => c.id === classRoomId)
  expect(cls, "student's class found in the classes list").toBeTruthy()
  const cs = (cls.classSubjects ?? []).find((c: { teacher?: { id: string } }) => c.teacher?.id === teacher.id)
  expect(cs, "teacher teaches a subject in the student's class").toBeTruthy()

  const teacherLogin = await request.post("/api/v1/auth/login", {
    data: { email: "teacher@faya.school", password: DEMO_PASSWORD },
  })
  expect(teacherLogin.ok()).toBeTruthy()
  const existing = await request.get(`/api/v1/assignments?classRoomId=${classRoomId}`).then((r) => r.json())
  const items = existing?.data?.items ?? []
  if (!items.some((a: { title: string }) => a.title === ASSIGNMENT_TITLE)) {
    const due = new Date()
    due.setDate(due.getDate() + 7)
    const created = await request.post("/api/v1/assignments", {
      data: {
        classRoomId: classRoomId,
        subjectId: cs.subjectId,
        title: ASSIGNMENT_TITLE,
        titleAr: "واجب تكامل FAYA",
        description: "Upload a text file with your answers.",
        dueDate: due.toISOString(),
      },
    })
    expect(created.status(), "fixture assignment created").toBe(201)
  }
}

/** The stored file name of the student's own submission for the fixture. */
async function storedFileName(page: Page): Promise<string | null> {
  return page.evaluate((title) => {
    const src = `/api/v1/assignments`
    return fetch(src)
      .then((r) => r.json())
      .then((body) => {
        const items = body?.data?.items ?? []
        const mine = items.find((a: { title: string }) => a.title === title)
        const url: string | null | undefined = mine?.mySubmission?.fileUrl
        if (!url) return null
        return url.split(/[\\/]/).pop() ?? null
      })
  }, ASSIGNMENT_TITLE)
}

async function submitWithFile(page: Page) {
  await page.getByRole("tab", { name: /Homework|الواجبات/ }).click()
  // Re-submitting a graded submission asks for confirmation — accept it.
  page.on("dialog", (d) => d.accept())
  const hwCard = page.locator("[data-slot='card']", { hasText: TITLE_PATTERN }).first()
  await hwCard.waitFor({ state: "visible", timeout: 30_000 })
  await hwCard.getByRole("button", { name: /submit my work|update submission|أرسل عملي|تحديث التسليم/i }).click()
  await page.getByLabel(/attach a file|إرفاق ملف/i).setInputFiles({
    name: FILE_NAME,
    mimeType: "text/plain",
    buffer: Buffer.from(FILE_TEXT, "utf8"),
  })
  await page.locator("#hw-content").fill("First version, text and file.")
  await page.locator("[data-slot='dialog-content'] button[type='submit']").click()
  await expect(page.locator("[data-slot='dialog-content']")).toHaveCount(0, { timeout: 30_000 })
  return hwCard
}

async function reopenDialog(page: Page, hwCard: ReturnType<Page["locator"]>) {
  await hwCard.getByRole("button", { name: /submit my work|update submission|أرسل عملي|تحديث التسليم/i }).click()
  await expect(page.getByTestId("current-homework-file")).toContainText(/Attached file|الملف المرفق/)
}

async function changeTextAndSubmit(page: Page, text: string) {
  await page.locator("#hw-content").fill(text)
  await page.locator("[data-slot='dialog-content'] button[type='submit']").click()
  await expect(page.locator("[data-slot='dialog-content']")).toHaveCount(0, { timeout: 30_000 })
}

test("EN: changing only the text keeps the handed-in file", async ({ page, request }) => {
  test.setTimeout(180_000)
  await signIn(page, "student@faya.school", "/portal")
  await ensureFixtureAssignment(page, request)
  const hwCard = await submitWithFile(page)

  const nameBefore = await storedFileName(page)
  expect(nameBefore, "a file was handed in").toBeTruthy()

  // Reopen the dialog: the current file chip shows the stored file.
  await reopenDialog(page, hwCard)

  // Change ONLY the text and submit.
  await changeTextAndSubmit(page, "Second version, same file.")

  // The SAME stored file is still attached: chip in the dialog, line on the card.
  const nameAfter = await storedFileName(page)
  expect(nameAfter).toBe(nameBefore)
  await reopenDialog(page, hwCard)
  await expect(page.getByTestId("current-homework-file")).toContainText(nameAfter!)
  await page.keyboard.press("Escape")
  await expect(hwCard).toContainText(nameAfter!)
})

test("AR: تحديث النص فقط يحتفظ بالملف المرفق", async ({ page, request }) => {
  test.setTimeout(180_000)
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await signIn(page, "student@faya.school", "/portal")
  await ensureFixtureAssignment(page, request)
  const hwCard = await submitWithFile(page)

  const nameBefore = await storedFileName(page)
  expect(nameBefore, "a file was handed in").toBeTruthy()

  await reopenDialog(page, hwCard)
  await expect(page.getByTestId("current-homework-file")).toContainText("الملف المرفق")

  await changeTextAndSubmit(page, "النسخة الثانية، نفس الملف.")

  const nameAfter = await storedFileName(page)
  expect(nameAfter).toBe(nameBefore)
  await reopenDialog(page, hwCard)
  await expect(page.getByTestId("current-homework-file")).toContainText(nameAfter!)
  await page.keyboard.press("Escape")
  await expect(hwCard).toContainText(nameAfter!)
})

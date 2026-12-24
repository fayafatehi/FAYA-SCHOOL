import { test, expect, type APIRequestContext, type Page } from "@playwright/test"

// Fix task 4 — teachers can open the files students upload with their
// homework, through a protected download. Full loop: the student submits a
// text file to the assignment taught by teacher@faya.school in the student's
// class ("P9 Integration Assignment"), then the teacher opens the grading
// dialog, follows the "Open file" link and sees the student's text.
// Protection: the same URL from a STUDENT session is rejected (403).
//
// Fixture: the demo seed only creates "worksheet" assignments, so the spec
// creates its own assignment through the API as the teacher (idempotent —
// kept when a previous run already made it).

const DEMO_PASSWORD = "Faya@2026"
const FILE_TEXT = "My homework answer for the file download test."
const ASSIGNMENT_TITLE = "P9 Integration Assignment"

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
}

/** Create the fixture assignment as teacher@faya.school (own class+subject). */
async function ensureFixtureAssignment(page: Page, request: APIRequestContext) {
  // 1. The student's own class, read with the student's page session. Wait
  //    for the portal pathname (a URL regex would match ?next=/portal while
  //    still on the login page).
  await page.waitForURL((url) => url.pathname === "/portal", { timeout: 45_000 })
  const summary = await page.evaluate(async () => {
    const r = await fetch("/api/v1/portal/summary")
    return r.json()
  })
  const classRoomId: string | undefined = summary?.data?.classRoom?.id
  expect(classRoomId, "student has an active class").toBeTruthy()

  // 2. Admin session (isolated request fixture): the teacher's employee id.
  const adminLogin = await request.post("/api/v1/auth/login", {
    data: { email: "admin@faya.school", password: DEMO_PASSWORD },
  })
  expect(adminLogin.ok()).toBeTruthy()
  const staffBody = await request.get("/api/v1/staff?teachers=1").then((r) => r.json())
  const staffItems = staffBody?.data?.items ?? []
  const teacher = staffItems.find((e: { email: string | null }) => e.email === "teacher@faya.school")
  expect(teacher, "seeded teacher employee profile").toBeTruthy()

  // 3. The subject the teacher teaches in the student's class.
  const classesBody = await request.get("/api/v1/classes").then((r) => r.json())
  const classes = Array.isArray(classesBody?.data) ? classesBody.data : classesBody?.data?.items ?? []
  const cls = classes.find((c: { id: string }) => c.id === classRoomId)
  expect(cls, "student's class found in the classes list").toBeTruthy()
  const cs = (cls.classSubjects ?? []).find((c: { teacher?: { id: string } }) => c.teacher?.id === teacher.id)
  expect(cs, "teacher teaches a subject in the student's class").toBeTruthy()

  // 4. Teacher session: create once, reuse on re-runs.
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

test("teacher opens a student's uploaded homework file; student is denied", async ({ page, browser, request }) => {
  test.setTimeout(180_000)

  // 1. Student submits homework with a file attachment to the Arabic assignment.
  await signIn(page, "student@faya.school", "/portal")
  await ensureFixtureAssignment(page, request)
  await page.getByRole("tab", { name: /^Homework$|الواجبات/ }).click()
  // Re-submitting a graded submission asks for confirmation — accept it.
  page.on("dialog", (d) => d.accept())
  const hwCard = page.locator("[data-slot='card']", { hasText: "P9 Integration Assignment" }).first()
  await hwCard.waitFor({ state: "visible", timeout: 30_000 })
  await hwCard.getByRole("button", { name: /submit my work|update submission|أرسل عملي|تحديث التسليم/i }).click()
  await page.getByLabel(/attach a file|أرفق ملفاً/i).setInputFiles({
    name: "my-homework.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(FILE_TEXT, "utf8"),
  })
  // Scope the dialog's own submit button (the card button shares the label).
  await page.locator("[data-slot='dialog-content'] button[type='submit']").click()
  await expect(page.locator("[data-slot='dialog-content']")).toHaveCount(0, { timeout: 30_000 })

  // 2. The teacher opens the file through the protected route.
  const teacher = await browser.newContext()
  const tp = await teacher.newPage()
  await signIn(tp, "teacher@faya.school", "/portal")
  await tp.getByRole("tab", { name: /^Assignments$|الواجبات/ }).first().click()
  // Each assignment renders as a bordered item div (not a Card).
  const hwAssignment = tp.locator("div.rounded-lg.border", { hasText: "P9 Integration Assignment" }).first()
  await hwAssignment.waitFor({ state: "visible", timeout: 30_000 })
  await hwAssignment.getByRole("button", { name: /grade submission|تصحيح التسليم/i }).click()
  const fileLink = tp.getByTestId("open-homework-file").first()
  await fileLink.waitFor({ state: "visible", timeout: 30_000 })

  // Follow the protected route with the teacher's session cookie.
  const fileUrl = await fileLink.evaluate((el: HTMLAnchorElement) => el.href)
  const served = await tp.evaluate(async (url) => {
    const r = await fetch(url)
    return { status: r.status, contentType: r.headers.get("content-type") ?? "", text: await r.text() }
  }, fileUrl)
  expect(served.status).toBe(200)
  expect(served.contentType).toContain("text/plain")
  expect(served.text).toContain(FILE_TEXT)
  await teacher.close()

  // 3. A student session hitting the same protected URL is denied (fresh
  //    context: the first student page is still signed in).
  const studentCtx = await browser.newContext()
  const sp = await studentCtx.newPage()
  await signIn(sp, "student@faya.school", "/portal")
  // Content wait: the sign-in POST must land before the fetch (a URL-based
  // wait would match the ?next= query string instantly).
  await sp.getByRole("tab", { name: /Homework|الواجبات/ }).waitFor({ state: "visible", timeout: 30_000 })
  const status = await sp.evaluate(async (url) => (await fetch(url)).status, fileUrl)
  expect(status).toBe(403)
  await studentCtx.close()
})

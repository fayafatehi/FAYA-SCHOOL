import { test, expect, type APIRequestContext } from "@playwright/test"

// A student opens, answers and submits an online exam. Uses the published
// "Online Quiz" that the demo data gives the demo student's class.

const STUDENT_EMAIL = "student@faya.school"
const DEMO_PASSWORD = "Faya@2026"

/**
 * The suite can be run more than once against the same demo database, and each
 * run consumes an attempt of the seeded quiz. Make sure attempts remain before
 * the student starts (idempotent). The academic manager does the PATCH because
 * SCHOOL_ADMIN does not hold exams:manage.
 */
async function ensureExamAttempts(request: APIRequestContext) {
  const admin = await request.post("/api/v1/auth/login", {
    data: { email: "academic@faya.school", password: DEMO_PASSWORD },
  })
  expect(admin.ok()).toBeTruthy()
  const body = await request.get("/api/v1/exams").then((r) => r.json())
  const items = body?.data?.items ?? []
  const quiz = items.find((e: { title: string }) => /Online Quiz/.test(e.title))
  expect(quiz, "seeded Online Quiz exam").toBeTruthy()
  expect(quiz.status, "seeded Online Quiz is published").toBe("PUBLISHED")
  if (quiz.maxAttempts < 50) {
    const patch = await request.patch(`/api/v1/exams/${quiz.id}`, { data: { maxAttempts: 50 } })
    expect(patch.ok()).toBeTruthy()
  }
}

test("student opens, answers and submits an exam", async ({ page, request }) => {
  const crashes: string[] = []
  page.on("pageerror", (error) => crashes.push(error.message))

  await ensureExamAttempts(request)

  await page.goto("/login?next=/portal")
  await page.getByLabel(/email/i).fill(STUDENT_EMAIL)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL((url) => url.pathname === "/portal")

  // Open: the list is replaced by the exam without an error screen.
  await page.getByRole("tab", { name: "Exams" }).click()
  const list = page.getByTestId("student-exams")
  await list.getByRole("listitem").filter({ hasText: "Online Quiz" }).getByRole("button").click()
  const start = page.getByTestId("exam-start")
  const runner = page.getByTestId("exam-runner")
  await expect(start.or(runner)).toBeVisible()
  if (await start.isVisible()) await start.getByRole("button", { name: "Start exam" }).click()
  await expect(runner).toBeVisible()

  // Answer every question: the first option, or a short text.
  const questions = runner.getByRole("listitem")
  const count = await questions.count()
  expect(count).toBeGreaterThan(0)
  for (let i = 0; i < count; i++) {
    const question = questions.nth(i)
    const options = question.getByRole("radio")
    if (await options.count()) await options.first().check()
    else await question.getByRole("textbox").fill("50")
  }
  await expect(runner.getByText(`${count}/${count}`)).toBeVisible()

  // Save, then submit.
  const saved = page.waitForResponse((res) => res.url().includes("/attempt") && res.request().method() === "PATCH")
  await runner.getByRole("button", { name: "Save", exact: true }).click()
  expect((await saved).ok()).toBe(true)
  await runner.getByRole("button", { name: "Submit", exact: false }).click()
  await expect(page.getByTestId("exam-outcome")).toBeVisible()

  // Back to the list: the same component renders with no exam open again.
  await page.getByTestId("exam-outcome").getByRole("button").click()
  await expect(list).toBeVisible()
  expect(crashes).toEqual([])
})

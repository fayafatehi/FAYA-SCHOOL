import { test, expect, type APIRequestContext } from "@playwright/test"

// A student who loses the connection is told, keeps their answers through a
// reload, and hands them in once the connection is back.

const STUDENT_EMAIL = "student@faya.school"
const DEMO_PASSWORD = "Faya@2026"

/**
 * Each run of this spec consumes an attempt of the seeded quiz. Make sure
 * attempts remain before the student starts (idempotent). The academic
 * manager does the PATCH because SCHOOL_ADMIN does not hold exams:manage.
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

test("answers survive a lost connection", async ({ page, context, request }) => {
  await ensureExamAttempts(request)

  await page.goto("/login?next=/portal")
  await page.getByLabel(/email/i).fill(STUDENT_EMAIL)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL((url) => url.pathname === "/portal")

  const open = async () => {
    await page.getByRole("tab", { name: "Exams" }).click()
    await page.getByTestId("student-exams").getByRole("listitem").filter({ hasText: "Online Quiz" }).getByRole("button").click()
    const start = page.getByTestId("exam-start")
    const runner = page.getByTestId("exam-runner")
    await expect(start.or(runner)).toBeVisible()
    if (await start.isVisible()) await start.getByRole("button", { name: "Start exam" }).click()
    await expect(runner).toBeVisible()
    return runner
  }

  let runner = await open()
  await context.setOffline(true)
  const first = runner.getByRole("listitem").first()
  const radios = first.getByRole("radio")
  const isChoice = (await radios.count()) > 0
  if (isChoice) await radios.first().check()
  else await first.getByRole("textbox").fill("typed offline")
  await runner.getByRole("button", { name: "Save", exact: true }).click()
  await expect(page.getByTestId("exam-not-saved")).toBeVisible()

  await context.setOffline(false)
  await page.reload()
  runner = await open()
  const again = runner.getByRole("listitem").first()
  if (isChoice) await expect(again.getByRole("radio").first()).toBeChecked()
  else await expect(again.getByRole("textbox")).toHaveValue("typed offline")

  const sent = page.waitForRequest((req) => req.url().endsWith("/attempt/submit"))
  await runner.getByRole("button", { name: "Submit" }).click()
  expect(Object.keys((await sent).postDataJSON().answers).length).toBeGreaterThan(0)
  await expect(page.getByTestId("exam-outcome")).toBeVisible()
})

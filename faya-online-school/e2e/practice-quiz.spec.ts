import { test, expect } from "@playwright/test"

// FUT-05 batch 1 — adaptive practice quiz in the student portal:
// generate → answer → submit → server-side grading with the score revealed.
// Sign-in follows e2e/smoke.spec.ts (UI sign-in).

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email|البريد الإلكتروني/i).fill(email)
  await page.getByLabel(/password|كلمة المرور/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

// Practice uses only questions a teacher has turned on and no exam uses. The
// demo data has some; an older database may not, so make sure there is one.
// C6: a question the student already answered this week is not due again, so
// always add a brand-new question — a fresh id has never been attempted and
// is always due, whatever older runs left behind.
test.beforeAll(async ({ playwright, baseURL }) => {
  const admin = await playwright.request.newContext({ baseURL })
  const login = await admin.post("/api/v1/auth/login", { data: { email: "superadmin@faya.school", password: DEMO_PASSWORD } })
  expect(login.ok()).toBe(true)
  type Row = { id: string; practiceAllowed: boolean; usedInExam: boolean; subject: { id: string } | null }
  const rows: Row[] = (await (await admin.get("/api/v1/question-bank/practice")).json()).data.items
  const created = await admin.post("/api/v1/question-bank", {
    data: {
      type: "MCQ",
      text: `C6 e2e ${Date.now()}: what is 6 + 7?`,
      textAr: `اختبار C6: كم ناتج 6 + 7؟`,
      options: ["12", "13"],
      correctAnswer: "1",
      subjectId: rows.find((r) => r.subject)?.subject?.id,
    },
  })
  const questionId = (await created.json()).data.id
  expect((await admin.patch("/api/v1/question-bank/practice", { data: { questionId, practiceAllowed: true } })).ok()).toBe(true)
  await admin.dispose()
})

test("a teacher sees which questions students may practise", async ({ page }) => {
  await signIn(page, "teacher@faya.school", "/portal")
  await page.getByRole("tab", { name: "Practice questions" }).click()
  await expect(page.getByTestId("teacher-practice").or(page.getByText("No multiple-choice questions yet"))).toBeVisible()
})

test("student can generate and check a practice quiz", async ({ page }) => {
  await signIn(page, "student@faya.school", "/portal")
  const card = page.getByTestId("practice-quiz-card")
  await card.getByTestId("practice-quiz-generate").click()

  const radios = card.locator('input[type="radio"]')
  await expect(radios.first()).toBeVisible()

  // Answer every question (first option) and check the answers server-side.
  const count = await radios.count()
  const names = new Set<string>()
  for (let i = 0; i < count; i++) {
    const name = await radios.nth(i).getAttribute("name")
    if (name) names.add(name)
  }
  for (const name of names) await card.locator(`input[name="${name}"]`).first().check()

  await card.getByTestId("practice-quiz-submit").click()
  await expect(card.getByTestId("practice-quiz-result")).toContainText(/\d+ \/ \d+/)
})

// C6 — answer every due question in the pool through the API, so nothing is
// due any more; the portal quiz then shows the bilingual empty state.
async function exhaustPracticePool(
  playwright: { request: { newContext(options?: { baseURL?: string }): Promise<import("@playwright/test").APIRequestContext> } },
  baseURL: string
) {
  const student = await playwright.request.newContext({ baseURL })
  const login = await student.post("/api/v1/auth/login", { data: { email: "student@faya.school", password: DEMO_PASSWORD } })
  expect(login.ok()).toBe(true)
  for (let round = 0; round < 25; round++) {
    const quiz = await (await student.get("/api/v1/assistant/practice-quiz")).json()
    const questions: { id: string }[] = quiz.data.questions
    if (!quiz.data.quizToken || questions.length === 0) break
    const answers = Object.fromEntries(questions.map((q) => [q.id, "0"]))
    const submit = await student.post("/api/v1/assistant/practice-quiz/submit", { data: { quizToken: quiz.data.quizToken, answers } })
    expect(submit.ok()).toBe(true)
  }
  await student.dispose()
}

test("a question answered today does not come back before its repeat day (English)", async ({ page, baseURL, playwright }) => {
  await exhaustPracticePool(playwright, baseURL ?? "http://localhost:3000")
  await signIn(page, "student@faya.school", "/portal")
  const card = page.getByTestId("practice-quiz-card")
  await card.getByTestId("practice-quiz-generate").click()
  await expect(card.getByText("Nothing to practise right now")).toBeVisible()
  await expect(card.getByText(/Questions come back on their repeat day/)).toBeVisible()
})

test("السؤال الذي أجاب عنه الطالب اليوم لا يعود قبل يوم تكراره (العربية)", async ({ page, baseURL, playwright }) => {
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: "http://localhost:3000" }])
  await exhaustPracticePool(playwright, baseURL ?? "http://localhost:3000")
  await signIn(page, "student@faya.school", "/portal")
  const card = page.getByTestId("practice-quiz-card")
  await card.getByTestId("practice-quiz-generate").click()
  await expect(card.getByText("لا شيء للمراجعة الآن")).toBeVisible()
  await expect(card.getByText(/تعود الأسئلة في يوم تكرارها/)).toBeVisible()
})

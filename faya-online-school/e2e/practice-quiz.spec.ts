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

// D2 — a quiz is handed in ONCE. The quiz shown on the page is handed in
// through the API first (the exact data the screen sends); when the page then
// presses "Check answers", the real API answers 409 QUIZ_ALREADY_SUBMITTED and
// the screen says so bilingually and offers the button for a new quiz.
async function plantFreshPracticeQuestions(
  baseURL: string,
  playwright: { request: { newContext(options?: { baseURL?: string }): Promise<import("@playwright/test").APIRequestContext> } }
): Promise<void> {
  const admin = await playwright.request.newContext({ baseURL })
  const login = await admin.post("/api/v1/auth/login", { data: { email: "superadmin@faya.school", password: DEMO_PASSWORD } })
  expect(login.ok()).toBe(true)
  const rows: { subject: { id: string } | null }[] = (await (await admin.get("/api/v1/question-bank/practice")).json()).data.items
  for (let i = 0; i < 2; i++) {
    const created = await admin.post("/api/v1/question-bank", {
      data: {
        type: "MCQ",
        text: `D2 e2e ${Date.now()}-${i}: what is 9 + 9?`,
        textAr: `اختبار D2-${i}: كم ناتج 9 + 9؟`,
        options: ["18", "19"],
        correctAnswer: "0",
        subjectId: rows.find((r) => r.subject)?.subject?.id,
      },
    })
    const questionId = (await created.json()).data.id
    expect((await admin.patch("/api/v1/question-bank/practice", { data: { questionId, practiceAllowed: true } })).ok()).toBe(true)
  }
  await admin.dispose()
}

test("a quiz is handed in once — the second hand-in says so and offers a new quiz (English)", async ({ page, baseURL, playwright }) => {
  const base = baseURL ?? "http://localhost:3000"
  await plantFreshPracticeQuestions(base, playwright)

  // Capture the quiz the page is shown (the real response passes through).
  type Quiz = { quizToken: string; questions: { id: string }[] }
  let shown: Quiz | null = null
  await page.route("**/api/v1/assistant/practice-quiz", async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    if (json?.data?.quizToken) shown = json.data as Quiz
    await route.fulfill({ response })
  })

  await signIn(page, "student@faya.school", "/portal")
  const card = page.getByTestId("practice-quiz-card")
  await card.getByTestId("practice-quiz-generate").click()
  await expect(card.locator('input[type="radio"]').first()).toBeVisible()
  expect(shown).not.toBeNull()

  // Hand the SAME quiz in through the API first — one hand-in is spent.
  const student = await playwright.request.newContext({ baseURL: base })
  const login = await student.post("/api/v1/auth/login", { data: { email: "student@faya.school", password: DEMO_PASSWORD } })
  expect(login.ok()).toBe(true)
  const quiz = shown as unknown as Quiz
  const first = await student.post("/api/v1/assistant/practice-quiz/submit", {
    data: { quizToken: quiz.quizToken, answers: Object.fromEntries(quiz.questions.map((q) => [q.id, "0"])) },
  })
  expect(first.ok()).toBe(true)
  await student.dispose()

  // The page presses Check answers: a real second hand-in answers 409.
  const radios = card.locator('input[type="radio"]')
  const count = await radios.count()
  const names = new Set<string>()
  for (let i = 0; i < count; i++) {
    const name = await radios.nth(i).getAttribute("name")
    if (name) names.add(name)
  }
  for (const name of names) await card.locator(`input[name="${name}"]`).first().check()
  await card.getByTestId("practice-quiz-submit").click()

  const already = card.getByTestId("practice-quiz-already")
  await expect(already).toBeVisible()
  await expect(already).toContainText("already handed in")

  // The button for a new quiz: pressing it leaves the already-handed-in view.
  await card.getByTestId("practice-quiz-new").click()
  await expect(card.getByTestId("practice-quiz-already")).toHaveCount(0)
  // The last generate() is still in flight — do not let its route callback
  // outlive the test.
  await page.unrouteAll({ behavior: "ignoreErrors" })
})

test("الاختبار يُسلَّم مرة واحدة — التسليم الثاني يوضّح ذلك ويعرض زر اختبار جديد (العربية)", async ({ page, baseURL, playwright }) => {
  const base = baseURL ?? "http://localhost:3000"
  await page.context().addCookies([{ name: "faya_locale", value: "ar", url: base }])
  await plantFreshPracticeQuestions(base, playwright)

  type Quiz = { quizToken: string; questions: { id: string }[] }
  let shown: Quiz | null = null
  await page.route("**/api/v1/assistant/practice-quiz", async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    if (json?.data?.quizToken) shown = json.data as Quiz
    await route.fulfill({ response })
  })

  await signIn(page, "student@faya.school", "/portal")
  const card = page.getByTestId("practice-quiz-card")
  await card.getByTestId("practice-quiz-generate").click()
  await expect(card.locator('input[type="radio"]').first()).toBeVisible()
  expect(shown).not.toBeNull()

  const student = await playwright.request.newContext({ baseURL: base })
  const login = await student.post("/api/v1/auth/login", { data: { email: "student@faya.school", password: DEMO_PASSWORD } })
  expect(login.ok()).toBe(true)
  const quiz = shown as unknown as Quiz
  const first = await student.post("/api/v1/assistant/practice-quiz/submit", {
    data: { quizToken: quiz.quizToken, answers: Object.fromEntries(quiz.questions.map((q) => [q.id, "0"])) },
  })
  expect(first.ok()).toBe(true)
  await student.dispose()

  const radios = card.locator('input[type="radio"]')
  const count = await radios.count()
  const names = new Set<string>()
  for (let i = 0; i < count; i++) {
    const name = await radios.nth(i).getAttribute("name")
    if (name) names.add(name)
  }
  for (const name of names) await card.locator(`input[name="${name}"]`).first().check()
  await card.getByTestId("practice-quiz-submit").click()

  const already = card.getByTestId("practice-quiz-already")
  await expect(already).toBeVisible()
  await expect(already).toContainText("تم تسليم هذا الاختبار بالفعل")

  await card.getByTestId("practice-quiz-new").click()
  await expect(card.getByTestId("practice-quiz-already")).toHaveCount(0)
  await page.unrouteAll({ behavior: "ignoreErrors" })
})

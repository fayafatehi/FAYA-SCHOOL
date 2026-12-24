import { test, expect } from "@playwright/test"

// FUT-05 batch 1 — adaptive practice quiz in the student portal:
// generate → answer → submit → server-side grading with the score revealed.
// Sign-in follows e2e/smoke.spec.ts (UI sign-in).

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

// Practice uses only questions a teacher has turned on and no exam uses. The
// demo data has some; an older database may not, so make sure there is one.
test.beforeAll(async ({ playwright, baseURL }) => {
  const admin = await playwright.request.newContext({ baseURL })
  const login = await admin.post("/api/v1/auth/login", { data: { email: "superadmin@faya.school", password: DEMO_PASSWORD } })
  expect(login.ok()).toBe(true)
  type Row = { id: string; practiceAllowed: boolean; usedInExam: boolean; subject: { id: string } | null }
  const rows: Row[] = (await (await admin.get("/api/v1/question-bank/practice")).json()).data.items
  if (!rows.some((r) => r.practiceAllowed && !r.usedInExam)) {
    const created = await admin.post("/api/v1/question-bank", {
      data: { type: "MCQ", text: "What is 6 + 7?", textAr: "ما ناتج 6 + 7؟", options: ["12", "13"], correctAnswer: "1", subjectId: rows.find((r) => r.subject)?.subject?.id },
    })
    const questionId = (await created.json()).data.id
    expect((await admin.patch("/api/v1/question-bank/practice", { data: { questionId, practiceAllowed: true } })).ok()).toBe(true)
  }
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

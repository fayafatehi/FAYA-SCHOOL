import { test, expect } from "@playwright/test"

// FUT-05 batch 1 — adaptive practice quiz in the student portal:
// generate → answer → submit → server-side grading with the score revealed.
// Sign-in follows e2e/smoke.spec.ts (UI sign-in).

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByRole("button", { name: /sign in/i }).click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

test("student can generate and check a practice quiz", async ({ page }) => {
  await signIn(page, "student@faya.school", "/portal")
  const card = page.getByTestId("practice-quiz-card")
  await card.getByTestId("practice-quiz-generate").click()

  // The seeded bank has usable MCQs, so at least one question renders.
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

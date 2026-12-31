import { test, expect } from "@playwright/test"

// FUT-04 batch 3 — conversational study assistant in the student portal:
// the card reads chatEnabled from the coach payload, a question goes to
// POST /api/v1/assistant/study-chat, and the guardrailed reply renders in
// the conversation. A real provider call — needs one configured (the
// sandbox SDK or the school's LLM gateway).
//
// Sign-in follows e2e/smoke.spec.ts (UI sign-in).

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

test("student portal answers a study question", async ({ page }) => {
  test.setTimeout(120_000)
  await signIn(page, "student@faya.school", "/portal")

  const card = page.getByTestId("study-chat-card")
  await expect(card).toBeVisible()

  await page.getByTestId("study-chat-input").fill("What subject should I revise first, and how long should I spend?")
  await page.getByTestId("study-chat-send").click()

  // The reply comes from a real model call; give it the full remaining budget.
  const reply = page.getByTestId("study-chat-reply").first()
  await expect(reply).toBeVisible({ timeout: 45_000 })
  await expect(reply).not.toBeEmpty()
})

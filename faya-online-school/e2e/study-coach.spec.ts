import { test, expect } from "@playwright/test"

// FUT-04 batch 1 — rule-based study coach surfaces:
//  - student portal: the card renders under the welcome block with a headline
//    and suggested next steps (the rule engine always yields a card, even for
//    a LOW-risk student — encouragement instead of an empty state)
//  - parent portal: one block per linked child
//
// Sign-in follows e2e/smoke.spec.ts (UI sign-in).

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByRole("button", { name: /sign in/i }).click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

test("student portal shows the study coach plan", async ({ page }) => {
  await signIn(page, "student@faya.school", "/portal")
  const card = page.getByTestId("study-coach-card")
  await expect(card).toBeVisible()
  // Every card carries a headline (LOW students get encouragement; non-LOW
  // get signal-driven actions — the seeded student is LOW, so assert the
  // headline paragraph rather than an action list).
  await expect(card.locator("p").first()).toBeVisible()
})

test("parent portal shows the study coach per child", async ({ page }) => {
  await signIn(page, "parent@faya.school", "/portal")
  const card = page.getByTestId("study-coach-card")
  await expect(card).toBeVisible()
})

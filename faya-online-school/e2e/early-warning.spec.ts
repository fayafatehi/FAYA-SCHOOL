import { test, expect } from "@playwright/test"

// FUT-06 batch 2 — early difficulty warning surfaces:
//  - admin dashboard panel (server-rendered EarlyWarningPanel, visible only
//    when at least one student is at non-LOW risk; the seeded school has 3
//    MEDIUM students so it renders)
//  - teacher portal card (EarlyWarningCard; renders an "all clear"
//    empty state when every student in scope is LOW)
//
// Sign-in follows e2e/smoke.spec.ts (UI sign-in; POST /api/v1/auth/login is
// rate-limited to 10/min/IP which the battery's serial workers stay under).

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

test("admin dashboard shows the early difficulty warning panel", async ({ page }) => {
  await signIn(page, "admin@faya.school", "/admin")
  const panel = page.getByTestId("early-warning-panel")
  await expect(panel).toBeVisible()
  await expect(panel.getByText("Early difficulty warning")).toBeVisible()
  // Seeded school: at least one medium/high row with a level badge.
  await expect(panel.getByText(/high risk|medium risk/).first()).toBeVisible()
})

test("parent portal never shows a risk level or score", async ({ page }) => {
  await signIn(page, "parent@faya.school", "/portal")
  await expect(page.getByTestId("study-coach-card")).toBeVisible()
  await expect(page.getByTestId("early-warning-card")).toHaveCount(0)
  await expect(page.getByText(/high risk|medium risk|low risk/i)).toHaveCount(0)
  expect((await page.request.get("/api/v1/analytics/early-warning")).status()).toBe(403)
})

test("teacher portal overview shows the early warning card", async ({ page }) => {
  await signIn(page, "teacher@faya.school", "/portal")
  const card = page.getByTestId("early-warning-card")
  await expect(card.or(page.getByText("All clear"))).toBeVisible()
})

test("admin can trigger the HIGH-risk alert fan-out from the panel", async ({ page }) => {
  await signIn(page, "admin@faya.school", "/admin")
  const panel = page.getByTestId("early-warning-panel")
  await expect(panel).toBeVisible()
  await panel.getByTestId("early-warning-notify").click()
  // Seeded school has no HIGH students, so the idempotent endpoint answers
  // "no new alerts"; either way the outcome message must appear.
  const result = panel.getByTestId("early-warning-notify-result")
  await expect(result).toBeVisible()
  await expect(result).toHaveText(/No new alerts|Alerts sent to/)
})

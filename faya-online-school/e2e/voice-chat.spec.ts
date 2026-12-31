import { test, expect } from "@playwright/test"

// FUT-07 batch 1 — the microphone in the AI study assistant:
// the mic button renders when a speech provider is configured (true in the
// dev sandbox), and in headless Chromium getUserMedia is refused, so the
// card must show its bilingual mic-unavailable line and keep the text input
// usable — the deterministic error path. A real microphone recording is a
// device test (mobile/TESTING.md).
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

test("the mic button renders and a refusal keeps the text chat usable", async ({ page }) => {
  await signIn(page, "student@faya.school", "/portal")

  const card = page.getByTestId("study-chat-card")
  await expect(card).toBeVisible()
  await expect(page.getByTestId("study-chat-mic")).toBeVisible()

  // Headless Chromium has no microphone: the card degrades to the bilingual
  // notice instead of breaking, and the text path stays open.
  await page.getByTestId("study-chat-mic").click()
  await expect(page.getByTestId("study-chat-error")).toBeVisible()

  await page.getByTestId("study-chat-input").fill("What should I revise today?")
  await page.getByTestId("study-chat-send").click()
  await expect(page.getByTestId("study-chat-reply").first()).toBeVisible({ timeout: 45_000 })
})

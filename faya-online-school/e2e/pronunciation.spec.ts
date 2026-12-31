import { test, expect } from "@playwright/test"

// FUT-07 batch 2 — the Arabic pronunciation coach:
//  - the card renders in the student portal with the practice bank grouped
//    by difficulty and the grade's recommendation
//  - picking a line shows the target and the mic; in headless Chromium
//    getUserMedia is refused, so the card degrades to the bilingual notice
//    — the deterministic error path. A real microphone reading is a device
//    test (mobile/TESTING.md).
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

test("the coach renders the bank and a mic refusal degrades to the notice", async ({ page }) => {
  await signIn(page, "student@faya.school", "/portal")

  const card = page.getByTestId("pronunciation-card")
  await expect(card).toBeVisible()
  // The three difficulty groups are all there.
  await expect(page.getByTestId("pronunciation-difficulty-letters")).toBeVisible()
  await expect(page.getByTestId("pronunciation-difficulty-words")).toBeVisible()
  await expect(page.getByTestId("pronunciation-difficulty-sentences")).toBeVisible()

  // Pick a sentence and see the target with the mic.
  await page.getByTestId("pronunciation-difficulty-sentences").click()
  await page.getByTestId("pronunciation-line-sentences-1").click()
  const practice = page.getByTestId("pronunciation-practice")
  await expect(practice).toBeVisible()
  await expect(practice).toContainText("أَنَا أَذْهَبُ إِلَى المَدْرَسَةِ كُلَّ صَبَاحٍ")

  // Headless Chromium has no microphone: the notice appears, the card stays.
  await page.getByTestId("pronunciation-record").click()
  await expect(practice).toContainText(/microphone|الميكروفون/)

  // Switching lines still works after the refusal.
  await page.getByTestId("pronunciation-difficulty-words").click()
  await page.getByTestId("pronunciation-line-words-1").click()
  await expect(page.getByTestId("pronunciation-practice")).toContainText("كِتَاب")
})

import { test, expect } from "@playwright/test"

// FUT-10 batch 2 — handover signatures:
//  - the admin transport page shows the signatures panel with the seeded
//    Route 1 records (this morning's pickup, yesterday's drop-off)
//  - the parent portal shows their child's signed handovers with the image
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

test("the admin signatures panel shows the seeded handovers", async ({ page }) => {
  await signIn(page, "admin@faya.school", "/admin/transport")
  const panel = page.getByTestId("handover-panel")
  await expect(panel).toBeVisible()
  // Two seeded records for the Route 1 student, both signed by the guardian.
  // (The driver-console spec may have added records signed by "E2E Guardian"
  // — filtering on the seeded guardian's name keeps this count exact.)
  const items = page.getByTestId("handover-item").filter({ hasText: "Khalid Mohammed" })
  await expect(items).toHaveCount(2)
  const first = items.first()
  await expect(first).toContainText("Khalid Mohammed")
  await expect(first).toContainText("Route 1 - Hadda")
  await expect(first.getByTestId("handover-signature-img")).toBeVisible()
})

test("the parent portal shows their child's signed handovers", async ({ page }) => {
  await signIn(page, "parent@faya.school", "/portal")
  const list = page.getByTestId("handover-list")
  await expect(list).toBeVisible()
  await expect(list).toContainText("Khalid Mohammed")
  await expect(list).toContainText("Hadda center")
  await expect(page.getByTestId("handover-signature-img").first()).toBeVisible()
})

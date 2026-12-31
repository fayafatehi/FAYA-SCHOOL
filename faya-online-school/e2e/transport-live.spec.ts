import { test, expect } from "@playwright/test"

// FUT-10 batch 1 — live bus positions:
//  - the admin transport page shows the fleet panel with the seeded Route 1
//    bus LIVE (the seed posts fresh pings)
//  - the parent portal shows their child's bus with the stop name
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

test("the admin fleet panel shows the seeded bus live", async ({ page }) => {
  await signIn(page, "admin@faya.school", "/admin/transport")
  const panel = page.getByTestId("transport-live-panel")
  await expect(panel).toBeVisible()
  // Two vehicles: Route 1 carries a device (seeded pings → LIVE); Route 2
  // has none yet and honestly shows "No signal".
  const vehicle = page.getByTestId("transport-live-vehicle").filter({ hasText: "SA-24-1188" })
  await expect(vehicle).toBeVisible()
  await expect(vehicle).toContainText("Route 1 - Hadda")
  await expect(vehicle.getByTestId("transport-live-live")).toBeVisible()
})

test("the parent portal shows their child's bus", async ({ page }) => {
  await signIn(page, "parent@faya.school", "/portal")
  const card = page.getByTestId("transport-live-list")
  await expect(card).toBeVisible()
  await expect(card).toContainText("SA-24-1188")
  await expect(card).toContainText("Hadda center")
})

import { test, expect } from "@playwright/test"

// FUT-10 batch 3 — the driver console (/driver):
//  - the connect screen refuses a wrong key and accepts the vehicle's
//    device key (the seeded demo key)
//  - the connected console lists the route's students and recent handovers
//  - a pickup is recorded end to end: the guardian signs the pad, the save
//    posts through /sign, and the record appears in the recent list
//
// The demo key is seeded on the Route 1 vehicle (SA-24-1188). Signatures
// created here are signed by "E2E Guardian" — the transport-signatures spec
// filters on the seeded guardian's name, so the two do not collide.

const DEMO_PASSWORD = "Faya@2026"
const DEMO_KEY = "demo-bus-key-route1-0123456789abcdef"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

async function drawOnPad(page: import("@playwright/test").Page) {
  const canvas = page.getByTestId("signature-pad-canvas")
  const box = await canvas.boundingBox()
  if (!box) throw new Error("signature pad not visible")
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  await page.mouse.move(cx - box.width / 3, cy)
  await page.mouse.down()
  for (let i = 0; i <= 12; i++) {
    await page.mouse.move(cx - box.width / 3 + (i * box.width * 2) / 3 / 12, cy + Math.sin(i) * 12)
  }
  await page.mouse.up()
}

test("the connect screen refuses a wrong key and connects with the right one", async ({ page }) => {
  await page.goto("/driver")
  await expect(page.getByTestId("driver-connect")).toBeVisible()

  await page.getByTestId("driver-key-input").fill("not-the-real-key-at-all-0123456789")
  await page.getByTestId("driver-connect-btn").click()
  await expect(page.getByTestId("driver-error")).toBeVisible()

  await page.getByTestId("driver-key-input").fill(DEMO_KEY)
  await page.getByTestId("driver-connect-btn").click()
  await expect(page.getByTestId("driver-console")).toBeVisible()
  await expect(page.getByTestId("driver-console")).toContainText("SA-24-1188")
  await expect(page.getByTestId("driver-console")).toContainText("Route 1 - Hadda")
  // Omar rides Route 1 in the seed; the withdrawn/nobody else does not exist.
  const student = page.getByTestId("driver-student").filter({ hasText: "Omar Ali" })
  await expect(student).toBeVisible()
  // The key survives a reload — it stays on the device.
  await page.reload()
  await expect(page.getByTestId("driver-console")).toBeVisible()
  // Unlink clears it and returns to the connect screen.
  await page.getByTestId("driver-disconnect").click()
  await expect(page.getByTestId("driver-connect")).toBeVisible()
})

test("a pickup is signed and recorded end to end", async ({ page }) => {
  await page.goto("/driver")
  await page.getByTestId("driver-key-input").fill(DEMO_KEY)
  await page.getByTestId("driver-connect-btn").click()
  await expect(page.getByTestId("driver-console")).toBeVisible()

  const student = page.getByTestId("driver-student").filter({ hasText: "Omar Ali" })
  await student.getByTestId("driver-pickup").click()
  const save = page.getByTestId("driver-sign-save")
  // Nothing to save before the guardian signs.
  await expect(save).toBeDisabled()

  await page.getByTestId("guardian-name-input").fill("E2E Guardian")
  await drawOnPad(page)
  await expect(save).toBeEnabled()
  await save.click()

  // The record lands in the recent list, signed by the guardian.
  const recent = page.getByTestId("driver-handovers")
  await expect(recent).toContainText("Omar Ali")
  await expect(recent).toContainText("E2E Guardian")

  // And the school sees it too, in the admin signatures panel.
  await signIn(page, "admin@faya.school", "/admin/transport")
  await expect(page.getByTestId("handover-panel")).toBeVisible()
})

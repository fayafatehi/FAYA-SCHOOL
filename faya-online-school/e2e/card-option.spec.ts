import { test, expect, type Page } from "@playwright/test"

// Review fix R7 — the card option is hidden until REAL gateway charge code
// exists (CARD_GATEWAY_IMPLEMENTED in src/lib/finance-extras.ts). The seed
// ships a MANUAL config (bank details only), so the family pay dialog must
// not offer Card, and the intents API must reject card intents with 422.
// Even a fully configured HTTP gateway (provider + URL + key) is not enough
// any more: gateway settings alone never enable card payments.

const DEMO_PASSWORD = "Faya@2026"
const SEED_GATEWAY = {
  provider: "MANUAL",
  bankName: "Bank of Yemen and Gulf",
  accountNo: "1234567-88",
  iban: "YE41BOYF1234567-88",
  instructions: "Transfer to the school account and submit the transfer reference here.",
}

async function openMethodOptions(page: Page) {
  await page.goto("/login?next=/portal/pay")
  await page.getByLabel(/email/i).fill("student@faya.school")
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  // A row with remaining due opens the intent dialog (label: op.payNow).
  await page.getByRole("button", { name: /pay now|ادفع الآن/i }).first().waitFor({ state: "visible", timeout: 30_000 })
  await page.getByRole("button", { name: /pay now|ادفع الآن/i }).first().click()
  await page.getByLabel(/method|الطريقة|طريقة الدفع/i).waitFor({ state: "visible", timeout: 15_000 })
  await page.getByLabel(/method|الطريقة|طريقة الدفع/i).click()
}

test("card option hidden without a real gateway; API rejects card intents", async ({ page }) => {
  test.setTimeout(120_000)

  await openMethodOptions(page)
  // Options are bank transfer + cash/manual — no card.
  await expect(page.getByRole("option", { name: /bank transfer|تحويل بنكي/i })).toBeVisible()
  await expect(page.getByRole("option", { name: /card \(gateway\)|بطاقة \(بوابة\)/i })).toHaveCount(0)
  await page.keyboard.press("Escape")

  // Server-side gate: the card gate runs right after schema parsing, so even
  // a bogus invoice id gets the gateway rejection, while a manual intent
  // with the same bogus id passes the gate and fails later with NOT_FOUND.
  const card = await page.evaluate(async () => {
    const r = await fetch("/api/v1/online-payments/intents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invoiceId: "bogus-id", amount: 1, method: "CARD" }),
    })
    return { status: r.status, body: await r.json() }
  })
  expect(card.status).toBe(422)
  expect(card.body.error.message).toMatch(/gateway is connected/i)

  const manual = await page.evaluate(async () => {
    const r = await fetch("/api/v1/online-payments/intents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invoiceId: "bogus-id", amount: 1, method: "MANUAL" }),
    })
    return { status: r.status }
  })
  expect(manual.status).toBe(404)
})

test("a configured gateway still shows no card option (config restored)", async ({ page, request }) => {
  test.setTimeout(120_000)
  try {
    // Admin configures a full HTTP gateway via the API — on the ISOLATED
    // request fixture, so the page context stays logged out for the student
    // sign-in. R7: settings alone must NOT enable card payments.
    const admin = await request.post("/api/v1/auth/login", {
      data: { email: "admin@faya.school", password: DEMO_PASSWORD },
    })
    expect(admin.ok()).toBeTruthy()
    const put = await request.put("/api/v1/online-payments/gateway", {
      data: { provider: "HTTP", gatewayUrl: "https://pay.example.com/v1", apiKey: "e2e-test-key" },
    })
    expect(put.ok()).toBeTruthy()

    await openMethodOptions(page)
    // Bank transfer still offered; card stays hidden — the charge code switch
    // is off, so gateway settings alone are not a connected gateway.
    await expect(page.getByRole("option", { name: /bank transfer|تحويل بنكي/i })).toBeVisible()
    await expect(page.getByRole("option", { name: /card \(gateway\)|بطاقة \(بوابة\)/i })).toHaveCount(0)
    await page.keyboard.press("Escape")

    // The intents API keeps rejecting card intents with the same message.
    const card = await page.evaluate(async () => {
      const r = await fetch("/api/v1/online-payments/intents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId: "bogus-id", amount: 1, method: "CARD" }),
      })
      return { status: r.status, body: await r.json() }
    })
    expect(card.status).toBe(422)
    expect(card.body.error.message).toMatch(/gateway is connected/i)
  } finally {
    // Restore the seed's MANUAL config so other tests/runs see no gateway.
    const admin = await request.post("/api/v1/auth/login", {
      data: { email: "admin@faya.school", password: DEMO_PASSWORD },
    })
    if (admin.ok()) {
      await request.put("/api/v1/online-payments/gateway", { data: SEED_GATEWAY })
    }
  }
})

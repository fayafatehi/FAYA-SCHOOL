import { test, expect, type APIRequestContext } from "@playwright/test"

// P9-04 journey 3 — public document verification (/verify/<code>, P8-08).
//
// Flow (per tracker): sign in AS ADMIN over the API, look up a seeded payment
// id through GET /api/v1/finance (invoices list nests payments[]), fetch the
// printable receipt payload GET /api/v1/print/receipt/<paymentId> which
// returns docCode ("doc.v1.RECEIPT.<id>.<hmac>", src/lib/verify.ts), then open
// /verify/<docCode> in a COOKIE-FREE browser page — the page is public, so no
// session cookie is ever attached (the API session lives on a separate
// request context). The authentic state renders the success badge
// d.verifyOk = "This document is authentic"; the bogus code renders
// d.verifyBad = "This verification code is not valid".
//
// Selector source: src/components/app/verify-client.tsx (verdict badges,
// data-testid="verify-page").

const ADMIN_EMAIL = "admin@faya.school"
const DEMO_PASSWORD = "Faya@2026"
const VERIFY_OK = "This document is authentic"
const VERIFY_BAD = "This verification code is not valid"

let api: APIRequestContext

test.beforeAll(async ({ playwright }) => {
  api = await playwright.request.newContext({ baseURL: "http://localhost:3000" })
})

test.afterAll(async () => {
  await api.dispose()
})

test("a valid receipt doc code shows the authentic verdict on the public page", async ({ page }) => {
  // 1. API login as admin (faya_session cookie lands on the request context only).
  const login = await api.post("/api/v1/auth/login", {
    data: { email: ADMIN_EMAIL, password: DEMO_PASSWORD },
  })
  expect(login.ok(), "API login as admin should succeed").toBeTruthy()

  // 2. Find a seeded payment id via the finance invoices list. Page through
  //    (wide pageSize): newer unpaid invoices from other runs can push the
  //    seeded paid ones off the first page.
  const finance = await api.get("/api/v1/finance?pageSize=100")
  expect(finance.ok(), "GET /api/v1/finance as admin should succeed").toBeTruthy()
  const financeBody = await finance.json()
  const invoices: Array<{ payments?: Array<{ id?: string }> }> = financeBody?.data?.items ?? []
  const paymentId = invoices
    .flatMap((inv) => inv.payments ?? [])
    .map((pm) => pm.id)
    .find((id) => typeof id === "string" && id.length > 0)
  expect(paymentId, "seeded data should contain at least one payment").toBeTruthy()

  // 3. Receipt document payload carries the signed verification code.
  const receipt = await api.get(`/api/v1/print/receipt/${paymentId}`)
  expect(receipt.ok(), "GET /api/v1/print/receipt/<paymentId> as admin should succeed").toBeTruthy()
  const receiptBody = await receipt.json()
  const code: string = receiptBody?.data?.docCode ?? ""
  expect(code).toMatch(/^doc\.v1\.RECEIPT\./)

  // 4. Public verify page in a cookie-free browser context shows the green verdict.
  await page.goto(`/verify/${encodeURIComponent(code)}`)
  await expect(page).toHaveURL(/\/verify\//) // PUBLIC: no redirect to /login
  await expect(page.getByTestId("verify-page")).toBeVisible()
  await expect(page.getByText(VERIFY_OK)).toBeVisible()
})

test("a bogus doc code shows the not-valid verdict", async ({ page }) => {
  await page.goto("/verify/doc.v1.RECEIPT.bogus.AAAA")
  await expect(page).toHaveURL(/\/verify\//)
  await expect(page.getByTestId("verify-page")).toBeVisible()
  await expect(page.getByText(VERIFY_BAD)).toBeVisible()
})

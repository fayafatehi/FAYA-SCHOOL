import { test, expect } from "@playwright/test"

// FUT-03 batch 1 — passkey surfaces. Real WebAuthn ceremonies need a
// platform authenticator, so e2e covers the UI surfaces and the API guard
// behavior is covered by live checks + unit tests:
//  - login page: the "Sign in with passkey" button renders (chromium
//    supports WebAuthn, so the capability check passes)
//  - /portal/security: the passkey manager renders with the empty state

const DEMO_PASSWORD = "Faya@2026"

async function signIn(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${next}`)
  await page.getByLabel(/email/i).fill(email)
  await page.getByLabel(/password/i).fill(DEMO_PASSWORD)
  await page.getByTestId("password-login").click()
  await page.waitForURL(new RegExp(next.replace("/", "\\/")))
}

test("login page offers passkey sign-in", async ({ page }) => {
  await page.goto("/login")
  await expect(page.getByTestId("passkey-login")).toBeVisible()
})

test("security page manages passkeys for a signed-in user", async ({ page }) => {
  await signIn(page, "student@faya.school", "/portal/security")
  await expect(page.getByTestId("passkey-register")).toBeVisible()
  // No passkey registered in the seed DB → empty state with its hint.
  await expect(page.getByText(/No passkeys yet|لا توجد مفاتيح مرور بعد/)).toBeVisible()
})

// FUT-03 batch 2: admin family reaches the same manager from the admin header.
test("admin header links to the passkey manager", async ({ page }) => {
  await signIn(page, "superadmin@faya.school", "/admin")
  const link = page.getByTestId("admin-passkey-link")
  await expect(link).toBeVisible({ timeout: 15_000 })
  await link.click()
  await expect(page.getByTestId("passkey-register")).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(/No passkeys yet|لا توجد مفاتيح مرور بعد/)).toBeVisible()
})

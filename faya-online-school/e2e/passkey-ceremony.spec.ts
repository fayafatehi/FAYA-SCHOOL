import { test, expect, type CDPSession } from "@playwright/test"

// FUT-03 batch 2 — the FULL passkey loop against Chromium's virtual
// authenticator: real cryptography, real ceremony endpoints, no mocks.
//   password sign-in → register a passkey → log out → sign in with the
//   passkey (username-less discoverable credential) → remove it.
// Removing at the end restores the seed DB for the other specs (they expect
// an empty passkey list) and exercises DELETE coverage in the same loop.

let cdp: CDPSession

async function enableVirtualAuthenticator(page: import("@playwright/test").Page) {
  cdp = await page.context().newCDPSession(page)
  await cdp.send("WebAuthn.enable")
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
}

/** Remove every passkey the student already has — a failed earlier run must never poison later runs (spec cleans up after itself at the end too). */
async function removeAllPasskeys(page: import("@playwright/test").Page) {
  await page.goto("/portal/security")
  // Wait for the initial fetch to land: the manager renders nothing until
  // `rows` resolves, so counting before that races the request and no-ops.
  await expect(
    page.getByTestId("passkey-list").or(page.getByText(/No passkeys yet|لا توجد مفاتيح مرور بعد/)).first()
  ).toBeVisible({ timeout: 15_000 })
  const remove = page.getByTestId("passkey-remove")
  for (;;) {
    const n = await remove.count()
    if (!n) return
    await remove.first().click()
    await expect(remove).toHaveCount(n - 1, { timeout: 15_000 })
  }
}

test("passkey full loop: register → logout → passkey sign-in → remove", async ({ page }) => {
  test.setTimeout(120_000)

  // 1. Password sign-in, straight to the security page.
  await page.goto("/login?next=/portal/security")
  await page.getByLabel(/email/i).fill("student@faya.school")
  await page.getByLabel(/password/i).fill("Faya@2026")
  await page.getByTestId("password-login").click()
  // NOT waitForURL: /login?next=/portal/security already matches /portal\/security/,
  // so it would resolve instantly and race the login POST. The register button
  // exists only on the rendered security page.
  await page.getByTestId("passkey-register").waitFor({ state: "visible", timeout: 20_000 })

  // Attach the virtual authenticator after login. It persists across
  // same-target navigations, so it is still active for the passkey
  // sign-in ceremony later in the test.
  await enableVirtualAuthenticator(page)

  // Clean any residue from earlier failed runs, then start from empty.
  await removeAllPasskeys(page)
  await expect(page.getByTestId("passkey-register")).toBeVisible()

  // 2. Register a passkey — the virtual authenticator auto-approves.
  await page.getByTestId("passkey-register").click()
  await expect(page.getByTestId("passkey-list")).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId("passkey-list")).toContainText(/this device/i)

  // 3. Log out (session cookie is the only auth state) and sign in again
  //    with the passkey — no email typed, discoverable credential.
  await page.context().clearCookies()
  await page.goto("/login?next=/portal")
  await page.getByTestId("passkey-login").click()
  // Same instant-match trap as above — wait for the portal's content instead.
  const securityLink = page.getByRole("link", { name: /passkeys|مفاتيح المرور/i })
  await expect(securityLink).toBeVisible({ timeout: 30_000 })
  await securityLink.click()
  await expect(page.getByTestId("passkey-remove")).toBeVisible({ timeout: 15_000 })
  await page.getByTestId("passkey-remove").click()
  await expect(page.getByText(/No passkeys yet|لا توجد مفاتيح مرور بعد/)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId("passkey-list")).toHaveCount(0)
})
